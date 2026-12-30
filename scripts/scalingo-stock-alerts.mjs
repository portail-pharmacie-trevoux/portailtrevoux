import {defaultStockAutomation,readStockAutomation,renderStockTemplate} from './scalingo-stock-automation.mjs';
// Server-side availability event handler. No credential, supplier endpoint or
// observation is embedded here. Only a trusted read-only supplier connector
// may call recordStockCheck after checking the exact requested EAN.
const supplyNames=Object.freeze({ocp:'OCP',cerp:'CERP Astera'});
const itemPrefix='stock-watch:ean:';
const maxAgeMs=20*60*1000;
const maxFutureMs=60*1000;
const cleanText=value=>String(value??'').replace(/\s+/gu,' ').trim();
const shorten=(value,limit)=>Array.from(value).slice(0,limit).join('');
const iso=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():null;

export function validStockEan(ean){
 if(typeof ean!=='string'||!/^\d{13}$/.test(ean))return false;
 const sum=Array.from(ean.slice(0,12),(c,i)=>Number(c)*(i%2===0?1:3)).reduce((a,b)=>a+b,0);
 return (10-sum%10)%10===Number(ean[12]);
}

export function mergeStockObservations(item,ean,observations,{now=new Date()}={}){
 if(!validStockEan(ean)||!item||!iso(item.addedAt)||!observations||typeof observations!=='object'||!Number.isFinite(now.getTime()))throw new TypeError('Invalid stock observation arguments');
 const state={...item.stockObservations},newlyAvailable=[];
 let changed=false;
 for(const supplier of Object.keys(supplyNames)){
  const observation=observations[supplier];
  if(!observation||typeof observation!=='object')continue;
  const checkedAt=iso(observation.checkedAt),previous=state[supplier]||{};
  if(!checkedAt||Date.parse(checkedAt)<Date.parse(item.addedAt)||
     Date.parse(checkedAt)<now.getTime()-maxAgeMs||Date.parse(checkedAt)>now.getTime()+maxFutureMs||
     (previous.checkedAt&&Date.parse(checkedAt)<=Date.parse(previous.checkedAt)))continue;
  // A timeout, no result or mismatching EAN is never interpreted as out of
  // stock, and cannot reset an already-notified availability cycle.
  const confirmed=observation.verified===true&&observation.ean===ean&&['available','unavailable'].includes(observation.status);
  const status=confirmed?observation.status:'error';
  const next={status,checkedAt,lastConfirmedStatus:previous.lastConfirmedStatus??null,lastConfirmedAt:previous.lastConfirmedAt??null};
  if(confirmed){
   if(status==='available'&&next.lastConfirmedStatus!=='available')newlyAvailable.push({supplier,checkedAt});
   next.lastConfirmedStatus=status;next.lastConfirmedAt=checkedAt;
  }
  state[supplier]=next;changed=true;
 }
 return {changed,item:{...item,stockObservations:state},newlyAvailable};
}

export function stockAlertMessage(ean,label,newlyAvailable,automation=defaultStockAutomation()){
 if(!validStockEan(ean)||!Array.isArray(newlyAvailable)||!newlyAvailable.length)throw new TypeError('Invalid stock alert');
 const product=shorten(cleanText(label)||ean,150);
 const clock=new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',dateStyle:'short',timeStyle:'short'});
 const detected=newlyAvailable.map(({supplier,checkedAt})=>{
  if(!Object.hasOwn(supplyNames,supplier)||!iso(checkedAt))throw new TypeError('Invalid supplier result');
  return supplyNames[supplier]+' ('+clock.format(new Date(checkedAt))+')';
 }).join(' ; ');
 const variables={produit:product,ean,grossistes:detected,heure_controle:clock.format(new Date(newlyAvailable.map(x=>x.checkedAt).sort().at(-1)))};
 const text=shorten(renderStockTemplate(automation.config.text,variables),500);
 return {title:shorten(automation.name+' : '+product,120),text,priority:automation.config.priority,canArchive:automation.config.canArchive};
}

// The settings row is the watch-list record. Its timestamp identifies the
// current subscription so a delayed result cannot notify after deletion or
// removal/re-addition. Both supplier changes in the same check are grouped.
// Row lock + one transaction makes message creation and deduplication atomic.
export async function recordStockCheck(db,{ean,expectedAddedAt,observations,allowRecipient,now=new Date()}={}){
 if(!validStockEan(ean)||!iso(expectedAddedAt)||typeof allowRecipient!=='function')throw new TypeError('Stock watch requires a valid EAN, subscription timestamp and production recipient policy');
 const key=itemPrefix+ean;
 const client=await db.connect();
 try{
  await client.query('BEGIN');
  const current=(await client.query('SELECT value FROM settings WHERE key=$1 FOR UPDATE',[key])).rows[0];
  const item=current?JSON.parse(current.value):null;
  if(!item||item.addedAt!==expectedAddedAt){
   await client.query('COMMIT');
   return {changed:false,alertSent:false,recipientCount:0,reason:'watch_removed_or_replaced'};
  }
  const result=mergeStockObservations(item,ean,observations,{now});
  if(!result.changed){
   await client.query('COMMIT');
   return {changed:false,alertSent:false,recipientCount:0,reason:'no_new_observation'};
  }
  let recipientCount=0,messageId=null;
  if(result.newlyAvailable.length){
   const automation=await readStockAutomation(client);
   const runtime=(await client.query('SELECT value FROM settings WHERE key=$1',['scalingo_automations_started_at'])).rows[0]?.value;
   if(automation.enabled&&runtime&&Number.isFinite(Date.parse(runtime))){
   // Use the same live-directory eligibility predicate as the Scalingo
   // production message automations. Never infer recipients from the stock
   // tile's permissions or include disabled/legacy/test accounts by default.
   const users=(await client.query('SELECT id,email,role,active,directory_key,first_name,last_name FROM users WHERE active=TRUE ORDER BY id FOR SHARE')).rows;
   const targets=[...new Set(users.filter(user=>user.active===true&&allowRecipient(user)).map(user=>user.id))];
   if(!targets.length)throw new Error('No eligible live recipients; stock check must be retried');
   const message=stockAlertMessage(ean,item.label,result.newlyAvailable,automation);
   const inserted=(await client.query(`INSERT INTO team_messages(sender_name,title,text,priority,can_archive)
    VALUES('Portail+',$1,$2,$3,$4) RETURNING id`,[message.title,message.text,message.priority,message.canArchive])).rows[0];
   messageId=inserted.id;
   const recipients=(await client.query('INSERT INTO team_message_recipients(message_id,user_id) SELECT $1,id FROM users WHERE active=TRUE AND id=ANY($2::int[]) RETURNING user_id',[messageId,targets])).rows;
   recipientCount=recipients.length;
   if(recipientCount!==targets.length)throw new Error('Recipient list changed during stock alert');
   }
  }
  await client.query('UPDATE settings SET value=$2 WHERE key=$1',[key,JSON.stringify(result.item)]);
  await client.query('COMMIT');
  return {changed:true,alertSent:messageId!==null,recipientCount,messageId,newlyAvailable:result.newlyAvailable.map(x=>x.supplier)};
 }catch(error){await client.query('ROLLBACK');throw error;}
 finally{client.release();}
}
