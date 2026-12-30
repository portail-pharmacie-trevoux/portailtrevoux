import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeStockObservations,recordStockCheck,stockAlertMessage,validStockEan} from '../scripts/scalingo-stock-alerts.mjs';
import {defaultStockAutomation,stockAutomationKey,validateStockAutomation} from '../scripts/scalingo-stock-automation.mjs';

const ean='1234567890128',addedAt='2026-12-30T12:00:00.000Z';
const item={label:'Produit fictif',addedAt};
const time=minute=>new Date(Date.parse(addedAt)+minute*60000);
const observation=(status,minute,extra={})=>({ean,status,checkedAt:time(minute).toISOString(),verified:true,...extra});
const merge=(existing,observations,minute)=>mergeStockObservations(existing,ean,observations,{now:time(minute)});
const suppliers=result=>result.newlyAvailable.map(x=>x.supplier);

test('only verified, exact EAN availability is an alert, including the first successful check of a watched product',()=>{
 assert(validStockEan(ean));
 assert(!validStockEan('1234567890129'));
 const result=merge(item,{ocp:observation('available',10),cerp:observation('available',10,{ean:'1234567890129'})},10);
 assert.deepEqual(suppliers(result),['ocp']);
 assert.equal(result.item.stockObservations.cerp.status,'error');
 const unverified=merge(item,{ocp:observation('available',10,{verified:false})},10);
 assert.deepEqual(suppliers(unverified),[]);
 assert.equal(unverified.item.stockObservations.ocp.status,'error');
});

test('same availability does not repeat; timeout does not reset; confirmed unavailable then available emits again',()=>{
 let next=merge(item,{ocp:observation('available',10),cerp:observation('unavailable',10)},10);
 assert.deepEqual(suppliers(next),['ocp']);
 next=merge(next.item,{ocp:observation('available',20),cerp:observation('available',20)},20);
 assert.deepEqual(suppliers(next),['cerp']);
 next=merge(next.item,{ocp:observation('error',30),cerp:observation('available',30)},30);
 assert.deepEqual(suppliers(next),[]);
 assert.equal(next.item.stockObservations.ocp.lastConfirmedStatus,'available');
 next=merge(next.item,{ocp:observation('available',40)},40);
 assert.deepEqual(suppliers(next),[]);
 next=merge(next.item,{ocp:observation('unavailable',50)},50);
 assert.deepEqual(suppliers(next),[]);
 next=merge(next.item,{ocp:observation('available',60)},60);
 assert.deepEqual(suppliers(next),['ocp']);
});

test('stale, duplicate, future and pre-watch results are ignored',()=>{
 const next=merge(item,{ocp:observation('unavailable',10)},10);
 for(const check of [observation('available',9),observation('available',10),observation('available',-1),observation('available',40)])assert(!merge(next.item,{ocp:check},11).changed);
 assert(!merge(item,{ocp:observation('available',5)},30).changed);
});

test('both suppliers group into one priority message with EAN and Paris check time; bounded message',()=>{
 const result=merge(item,{ocp:observation('available',10),cerp:observation('available',10)},10);
 const message=stockAlertMessage(ean,'Fictif '+('a'.repeat(220)),result.newlyAvailable);
 assert.equal(message.priority,'important');
 assert(message.title.length<=120);
 assert(message.text.length<=500);
 assert.match(message.text,/OCP/);assert.match(message.text,/CERP Astera/);
 assert.match(message.text,/13:10/);
 assert.match(message.text,new RegExp(ean));
});

function fakeDb(){
 const state={value:JSON.stringify(item),automation:defaultStockAutomation(),runtime:addedAt,messages:[],recipients:[],failRecipients:false,users:[
  {id:1,active:true,role:'admin',eligible:true,rights:[]},
  {id:2,active:true,role:'employee',eligible:true,rights:[]},
  {id:3,active:true,role:'employee',eligible:true,rights:['STOCKS EN TENSION']},
  {id:4,active:false,role:'employee',eligible:true},
  {id:5,active:true,role:'employee',eligible:false}]};
 let queue=Promise.resolve();
 const db={async connect(){
  let unlock,snapshot;
  return {async query(sql,params=[]){
   if(sql==='BEGIN'){
    const previous=queue;queue=new Promise(resolve=>{unlock=resolve;});await previous;
    snapshot={value:state.value,messages:structuredClone(state.messages),recipients:structuredClone(state.recipients)};
    return {rows:[]};
   }
   if(sql==='COMMIT'){unlock();return {rows:[]};}
   if(sql==='ROLLBACK'){Object.assign(state,snapshot);unlock();return {rows:[]};}
   if(sql.startsWith('SELECT value FROM settings')&&params[0]===stockAutomationKey)return {rows:[{value:JSON.stringify(state.automation)}]};
   if(sql.startsWith('SELECT value FROM settings')&&params[0]==='scalingo_automations_started_at')return {rows:[{value:state.runtime}]};
   if(sql.startsWith('SELECT value FROM settings')){assert.match(sql,/FOR UPDATE/);assert.equal(params[0],'stock-watch:ean:'+ean);return {rows:state.value===null?[]:[{value:state.value}]};}
   if(sql.startsWith('SELECT id,email,role,active,directory_key'))return {rows:state.users};
   if(sql.startsWith('INSERT INTO team_messages(')){const id=state.messages.length+1;state.messages.push({id,title:params[0],text:params[1],priority:params[2],canArchive:params[3]});return {rows:[{id}]};}
   if(sql.startsWith('INSERT INTO team_message_recipients(')){
    if(state.failRecipients)throw new Error('recipient insertion failed');
    state.recipients.push(...params[1].map(user_id=>({message_id:params[0],user_id})));return {rows:params[1].map(user_id=>({user_id}))};
   }
   if(sql.startsWith('UPDATE settings SET value=')){state.value=params[1];return {rows:[]};}
   throw Error('Unexpected SQL '+sql);
  },release(){}};
 }};
 return {db,state};
}
const check=(db,observations,minute,extra={})=>recordStockCheck(db,{ean,expectedAddedAt:addedAt,observations,allowRecipient:user=>user.eligible===true,now:time(minute),...extra});

test('two workers deliver one grouped alert to all eligible active accounts, even without stock tile rights',async()=>{
 const {db,state}=fakeDb();
 const observations={ocp:observation('available',10),cerp:observation('available',10)};
 const results=await Promise.all([check(db,observations,10),check(db,observations,10)]);
 assert.equal(results.filter(x=>x.alertSent).length,1);
 assert.equal(state.messages.length,1);
 assert.deepEqual(state.recipients.map(x=>x.user_id),[1,2,3]);
 assert.equal(state.messages[0].priority,'important');
 assert.match(state.messages[0].text,/OCP.*CERP Astera/);
 assert.equal((await check(db,{ocp:observation('available',20)},20)).alertSent,false);
 assert.equal(state.messages.length,1);
});

test('recipient failure rolls back both event state and message; next verified check retries',async()=>{
 const {db,state}=fakeDb();
 state.failRecipients=true;
 await assert.rejects(check(db,{ocp:observation('available',10)},10),/insertion failed/);
 assert.equal(state.messages.length,0);assert.equal(state.value,JSON.stringify(item));
 state.failRecipients=false;
 assert((await check(db,{ocp:observation('available',20)},20)).alertSent);
 assert.equal(state.messages.length,1);
});

test('removed or re-added medicine cannot receive a late alert; no implicit recipient policy',async()=>{
 const {db,state}=fakeDb();
 state.value=null;
 assert.equal((await check(db,{ocp:observation('available',10)},10)).reason,'watch_removed_or_replaced');
 state.value=JSON.stringify({...item,addedAt:time(5).toISOString()});
 assert.equal((await check(db,{ocp:observation('available',10)},10)).reason,'watch_removed_or_replaced');
 assert.equal(state.messages.length,0);
 await assert.rejects(check(db,{},10,{allowRecipient:undefined}),/recipient policy/);
});

test('empty eligible group does not consume an availability alert',async()=>{
 const {db,state}=fakeDb();
 await assert.rejects(check(db,{ocp:observation('available',10)},10,{allowRecipient:()=>false}),/No eligible live recipients/);
 assert.equal(state.value,JSON.stringify(item));assert.equal(state.messages.length,0);
 assert((await check(db,{ocp:observation('available',20)},20)).alertSent);
});

test('event settings suppress alerts when paused; custom text/priority/archive and no catch-up on resume',async()=>{
 const {db,state}=fakeDb();
 state.automation={...state.automation,enabled:false};
 assert.equal((await check(db,{ocp:observation('available',10)},10)).alertSent,false);
 state.automation={...state.automation,enabled:true,config:{...state.automation.config,text:'Réapprovisionnement {ean} chez {grossistes}',priority:'normal',canArchive:false}};
 assert.equal((await check(db,{ocp:observation('available',20)},20)).alertSent,false);
 await check(db,{ocp:observation('unavailable',30)},30);
 assert((await check(db,{ocp:observation('available',40)},40)).alertSent);
 assert.equal(state.messages.length,1);assert.match(state.messages[0].text,/Réapprovisionnement/);assert.equal(state.messages[0].priority,'normal');assert.equal(state.messages[0].canArchive,false);
 state.runtime='';
 await check(db,{ocp:observation('unavailable',50)},50);
 assert.equal((await check(db,{ocp:observation('available',60)},60)).alertSent,false);
 assert.equal(state.messages.length,1);
});
test('event settings cannot be converted into a timed or broadcast-empty message',()=>{
 const job=defaultStockAutomation();
 assert.equal(validateStockAutomation(job).config.frequency,'event');
 assert.throws(()=>validateStockAutomation({...job,config:{...job.config,frequency:'daily'}}));
 assert.throws(()=>validateStockAutomation({...job,config:{...job.config,text:'Bonjour'}}));
 assert.throws(()=>validateStockAutomation({...job,config:{...job.config,text:'{ean} {grossistes} {secret}'}}));
});
