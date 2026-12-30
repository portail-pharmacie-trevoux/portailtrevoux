import test from 'node:test';
import assert from 'node:assert/strict';
import {createProductionJobController,setAutomationRuntime,readAutomationRuntime} from '../scripts/scalingo-production-jobs.mjs';
import {automationPayloads,runMessageAutomations} from '../message-automation-engine.mjs';
import {automationDefaults} from '../message-automation-defaults.mjs';
import {archiveExpiredNews} from '../news.mjs';

test('Scalingo: activate at deployment, nine catalog entries, remove orders, persisted pause, single lock, no retroactive replay',async()=>{
 const settings=new Map(),catalog=new Set(['builtin-challenges','custom-existing']),calls=[],executions=[],archives=[];
 let busy=false;
 const query=async(sql,args=[])=>{
  calls.push([sql,args]);
  if(sql.includes('pg_try_advisory_lock'))return {rows:[{acquired:!busy}]};
  if(sql.startsWith('SELECT key,value'))return {rows:[]};
  if(sql.startsWith('SELECT value FROM settings'))return {rows:settings.has(args[0])?[{value:settings.get(args[0])}]:[]};
  if(sql.startsWith('INSERT INTO message_automations')){catalog.add(args[0]);return {rows:[]};}
  if(sql.startsWith('INSERT INTO settings(key,value) VALUES($1,$2)')){if(!settings.has(args[0])||sql.includes('DO UPDATE'))settings.set(args[0],args[1]);return {rows:[]};}
  return {rows:[]};
 };
 const db={query,connect:async()=>({query,release(){}})},runtime={db,secret:'fixture',enabled:true,approvalReference:'fixture approved',isPaused:async()=>false,execute:async(...a)=>executions.push(a),archive:async()=>archives.push(true)};
 const first=new Date('2026-12-30T09:14:00Z'),worker=createProductionJobController(runtime);
 assert.equal((await worker.tick(first)).ran,true);
 assert.equal(catalog.size,10);assert(catalog.has('builtin-market-watch'));assert(!catalog.has('builtin-orders'));
 assert(calls.some(([sql,args])=>sql.includes('FALSE) ON CONFLICT')&&args[0]==='builtin-market-watch'));
 assert(calls.some(([sql])=>sql.includes("WHERE kind='orders' AND enabled=TRUE")));
 assert.equal(executions[0][3].excludeOrders,true);assert.equal(executions[0][3].notBefore,first.toISOString());
 assert.equal(executions[0][3].usePromotionAssignments,true);assert.equal(archives.length,1);
 assert.equal((await readAutomationRuntime(db)).enabled,true);
 busy=true;assert.equal((await worker.tick()).reason,'busy');assert.equal(executions.length,1);busy=false;
 await setAutomationRuntime(db,false,new Date('2026-12-30T10:00:00Z'));assert.equal((await worker.tick()).reason,'paused');
 const restarted=createProductionJobController(runtime);assert.equal((await restarted.tick()).reason,'paused');assert.equal(executions.length,1);
 const resumed=new Date('2027-01-01T06:00:00Z');await setAutomationRuntime(db,true,resumed);
 await restarted.tick(new Date('2027-01-01T07:05:00Z'));assert.equal(executions[1][3].notBefore,resumed.toISOString());assert.equal(archives.length,2);
 assert(calls.some(([sql])=>sql.startsWith('SELECT pg_advisory_unlock')));
 assert(!calls.some(([sql])=>sql.includes('order_planning')));
});
test('Scalingo: retired orders cannot run and old automation occurrences never replay',async()=>{
 const order={...automationDefaults().find(j=>j.kind==='orders'),id:'orders',enabled:true,activation_at:'2026-01-01T00:00:00Z'};
 const other={...automationDefaults().find(j=>j.kind==='challenges'),id:'challenges',enabled:true,activation_at:'2026-01-01T00:00:00Z'};
 const jobs=[order,other];let queries=[];
 const query=async(sql,args=[])=>{queries.push(sql);if(sql.startsWith('SELECT id FROM message_automations'))return {rows:jobs.map(({id})=>({id}))};if(sql.startsWith('SELECT * FROM message_automations'))return {rows:jobs.filter(j=>j.id===args[0])};if(['BEGIN','COMMIT','ROLLBACK'].includes(sql))return{rows:[]};throw Error('Unexpected '+sql);};
 const db={query,connect:async()=>({query,release(){}})};
 await runMessageAutomations(db,'fixture',new Date('2026-12-30T10:00:00Z'),{excludeOrders:true,notBefore:'2026-12-30T09:00:00Z'});
 assert(!queries.some(q=>q.includes('INSERT INTO team_messages')||q.includes('order_planning')));
});
test('Scalingo: archive expired recipient copies without deleting or falsely marking read',async()=>{
 const statements=[];await archiveExpiredNews({query:async sql=>{statements.push(sql);return {rowCount:5};}});
 assert.equal(statements.length,1);assert.match(statements[0],/UPDATE team_message_recipients r SET archived=TRUE/);assert.match(statements[0],/15 days/);assert.match(statements[0],/expires_on/);assert.doesNotMatch(statements[0],/DELETE|seen\s*=/i);
});
test('Scalingo: merchandising reminders use actual promotion assignments and only current directory recipients',async()=>{
 const job=automationDefaults().find(j=>j.kind==='merch-free');
 const db={query:async(sql,args)=>{
  if(sql.startsWith('SELECT id,name,job'))return {rows:[{id:1,active:true},{id:2,active:true}]};
  if(sql.startsWith('SELECT id,service'))return {rows:[]};
  if(sql.startsWith('SELECT id,name,months'))return {rows:[{id:1,name:'TG1',months:{}},{id:2,name:'TG2',months:{'2027-01':'legacy'}}]};
  if(sql.startsWith('SELECT zone_id FROM merchandising_promotions')){assert.deepEqual(args,['2027-01']);return {rows:[{zone_id:1}]};}
  throw Error(sql);
 }};
 const payloads=await automationPayloads(db,job,'2026-12-25','fixture',new Date('2026-12-25T10:00:00Z'),{allowRecipient:p=>p.id===1,usePromotionAssignments:true});
 assert.equal(payloads.length,1);assert.deepEqual(payloads[0].recipients,[1]);assert.doesNotMatch(payloads[0].text,/\bTG1\b/);assert.match(payloads[0].text,/\bTG2\b/);
});
test('Scalingo: global admin control is forbidden to employees and requires CSRF',async t=>{
 const express=(await import('express')).default;
 const {registerMessageAutomationAdmin}=await import('../message-automation-admin.mjs');
 const app=express();app.use(express.json());let role='employee',writes=0,stored='2026-12-30T09:00:00Z';
 const query=async(sql,args=[])=>{if(sql.startsWith('SELECT value FROM settings'))return{rows:[{value:stored}]};if(sql.startsWith('INSERT INTO settings')){writes++;stored=args[1];}return{rows:[]};};
 const db={query,connect:async()=>({query,release(){}})},pass=(req,res,next)=>next(),fail=(status,message)=>Object.assign(Error(message),{status});
 registerMessageAutomationAdmin({app,db,auth:(req,res,next)=>{req.auth={id:1,role};next();},ready:pass,admin:(req,res,next)=>role==='admin'?next():next(fail(403,'Admin')),csrf:(req,res,next)=>req.headers['x-csrf']==='ok'?next():next(fail(403,'CSRF')),fail,scalingoRuntime:true});
 app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
 const server=app.listen(0,'127.0.0.1');t.after(()=>server.close());await new Promise(r=>server.once('listening',r));
 const endpoint='http://127.0.0.1:'+server.address().port+'/api/news/automations/runtime';
 const post=(csrf,enabled)=>fetch(endpoint,{method:'POST',headers:{'content-type':'application/json','x-csrf':csrf},body:JSON.stringify({enabled})});
 assert.equal((await post('ok',false)).status,403);role='admin';assert.equal((await post('bad',false)).status,403);
 assert.equal((await post('ok','false')).status,400);assert.equal(writes,0);
 const result=await post('ok',false);assert.equal(result.status,200);assert.equal((await result.json()).enabled,false);assert.equal(writes,1);
});
