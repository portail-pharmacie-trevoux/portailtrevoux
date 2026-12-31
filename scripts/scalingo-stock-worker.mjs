// The isolated pharmacy workstation pulls only stock-watch tasks. No patient,
// employee, supplier password or browser session data crosses this interface.
import {timingSafeEqual} from 'node:crypto';
import {digest,token} from '../security.mjs';
import {validStockEan,recordStockCheck} from './scalingo-stock-alerts.mjs';

export const workerKey='stock-watch:worker:v1';
const modes=Object.freeze({
 tab:'Uniquement lorsque l’onglet de veille Chrome est ouvert',
 both:'Onglet ouvert, du lundi au vendredi, 07 h 00 – 17 h 00 (heure de Paris)',
 hours:'Du lundi au vendredi, 07 h 00 – 17 h 00 (heure de Paris), Chrome ouvert'
});
export const defaultWorkerMode='hours';
const modeOf=s=>Object.hasOwn(modes,s.mode)?s.mode:defaultWorkerMode;
export const stockSchedule=modes[defaultWorkerMode];
export function workerSlot(now,mode,dashboardOpen){
 if(mode!=='hours'&&!dashboardOpen)return null;
 return mode==='tab'?Math.floor(now.getTime()/600000):stockSlot(now);
}
const itemPrefix='stock-watch:ean:', ids=['ocp','cerp'];
const interval=600000, heartbeatAge=300000;
const fail=(status,message)=>Object.assign(Error(message),{status});
const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Paris',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function stockSlot(now=new Date()){
 const parts=Object.fromEntries(clock.formatToParts(now).map(p=>[p.type,p.value]));
 if(!['Mon','Tue','Wed','Thu','Fri'].includes(parts.weekday)||Number(parts.hour)<7||Number(parts.hour)>=17)return null;
 return Math.floor(now.getTime()/interval);
}
const read=async(db,lock=false)=>{
 const row=(await db.query('SELECT value FROM settings WHERE key=$1'+(lock?' FOR UPDATE':''),[workerKey])).rows[0];
 return row?.value?JSON.parse(row.value):{};
};
const write=(db,state)=>db.query('UPDATE settings SET value=$2 WHERE key=$1',[workerKey,JSON.stringify(state)]);
async function transaction(db,action){
 const c=await db.connect();
 try{
  await c.query('BEGIN');
  await c.query('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING',[workerKey,'{}']);
  const state=await read(c,true),result=await action(c,state);
  await c.query('COMMIT');return result;
 }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
}
function authorized(state,raw){
 if(!/^[A-Za-z0-9_-]{43}$/.test(raw||'')||!/^\w{64}$/.test(state.tokenHash||''))throw fail(401,'Poste non autorisé.');
 const expected=Buffer.from(state.tokenHash,'hex'),actual=Buffer.from(digest(raw),'hex');
 if(expected.length!==actual.length||!timingSafeEqual(expected,actual))throw fail(401,'Poste non autorisé.');
}
export function workerBearer(req){
 // A browser session is never accepted as a worker pairing key.
 const match=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.get('authorization')||'');
 if(!match)throw fail(401,'Poste non autorisé.');
 return match[1];
}
export async function pairStockWorker(db){
 const raw=token();
 await transaction(db,(c,s)=>write(c,{mode:modeOf(s),tokenHash:digest(raw),pairedAt:new Date().toISOString()}));
 return {pairingKey:raw};
}
export async function revokeStockWorker(db){await transaction(db,(c,s)=>write(c,{mode:modeOf(s)}));return {ok:true};}
export async function setStockWorkerMode(db,mode){
 if(!Object.hasOwn(modes,mode))throw fail(400,'Mode de surveillance invalide.');
 await transaction(db,(c,s)=>write(c,{...s,mode,lease:null}));
 return {mode,schedule:modes[mode]};
}
const supplierSignature=s=>s?digest(JSON.stringify({url:s.url,searchUrl:s.searchUrl,origins:s.origins})):null;
const validDate=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():null;
const latestDate=(a,b)=>[validDate(a),validDate(b)].filter(Boolean).sort().at(-1)||null;
function successfulAt(value){return validDate(value?.lastSuccessAt)||(value?.status==='connected'?validDate(value.checkedAt):null);}
export async function readWorkerStatus(db,now=new Date(),{configuredSuppliers}={}){
 const s=await read(db),online=!!s.tokenHash&&!!s.lastSeenAt&&now.getTime()-Date.parse(s.lastSeenAt)<heartbeatAge;
 // Give each supplier independent attempt/success times. Never expose the
 // internal configuration fingerprint or confuse a failed query with success.
 const suppliers=Object.fromEntries(ids.map(id=>{
  const previous=s.suppliers?.[id],configured=configuredSuppliers===undefined||!!configuredSuppliers[id];
  const sameConfig=configured&&(!previous?.signature||configuredSuppliers===undefined||previous.signature===supplierSignature(configuredSuppliers[id]));
  const status=sameConfig&&['connected','error','authentication_required'].includes(previous?.status)?previous.status:configured?'not_checked':'not_configured';
  return [id,{status,checkedAt:sameConfig?validDate(previous?.checkedAt):null,lastSuccessAt:sameConfig?successfulAt(previous):null}];
 }));
 const mode=modeOf(s);return {paired:!!s.tokenHash,online,mode,dashboardOpen:s.dashboardOpen===true,withinSchedule:workerSlot(now,mode,s.dashboardOpen===true)!==null,lastSeenAt:s.lastSeenAt||null,lastCompletedAt:s.lastCompletedAt||null,lastReportAt:s.lastReportAt||null,lastCycle:s.lastCycle||null,suppliers,schedule:modes[mode]};
}
export async function claimStockTasks(db,raw,{getSuppliers,now=new Date(),setup=false,dashboardOpen=false}){
 // Verify before acquiring the write lock; unauthenticated callers cannot
 // create a row, query the watch list, or cause a write.
 authorized(await read(db),raw);
 return transaction(db,async(c,s)=>{
  authorized(s,raw);
  const mode=modeOf(s),slot=workerSlot(now,mode,dashboardOpen===true),stamp=now.toISOString(),suppliers=await getSuppliers(c);
  const active=Object.keys(suppliers).length>0;
  let next={...s,lastSeenAt:stamp,dashboardOpen:dashboardOpen===true};
  if(setup)return {suppliers,mode,schedule:modes[mode]};
  if(slot===null||s.lastSlot===slot||!active){
   await write(c,next);return {task:null,withinSchedule:slot!==null,mode,schedule:modes[mode]};
  }
  const {rows}=await c.query('SELECT key,value FROM settings WHERE left(key,$1)=$2 ORDER BY key',[itemPrefix.length,itemPrefix]);
  // Prioritize never-checked and oldest attempts, so a long list cannot starve later references.
  const items=rows.map(({key,value})=>{
   const item=JSON.parse(value);
   const oldest=Math.min(...ids.filter(id=>suppliers[id]).map(id=>Date.parse(item.stockObservations?.[id]?.checkedAt)||0));
   return {ean:key.slice(itemPrefix.length),addedAt:item.addedAt,oldest};
  }).filter(i=>validStockEan(i.ean)&&Number.isFinite(Date.parse(i.addedAt)))
   .sort((a,b)=>a.oldest-b.oldest||Date.parse(a.addedAt)-Date.parse(b.addedAt)||a.ean.localeCompare(b.ean)).map(({ean,addedAt})=>({ean,addedAt}));
  // A new task supersedes any previous one; never replay a missed slot.
  next.lastSlot=slot;
  const leaseId=token(),endsAt=(slot+1)*interval;
  if(!items.length){await write(c,{...next,lease:null});return {task:null,withinSchedule:true,mode,schedule:modes[mode]};}
  const lease={id:leaseId,issuedAt:stamp,expiresAt:new Date(endsAt).toISOString(),items,
   suppliers:Object.fromEntries(ids.filter(id=>suppliers[id]).map(id=>[id,supplierSignature(suppliers[id])]))};
  await write(c,{...next,lease,lastCycle:{processed:0,failed:0,expected:items.length,final:false}});
  return {task:{id:leaseId,expiresAt:lease.expiresAt,items:items.map(i=>i.ean),suppliers,requiresDashboard:mode!=='hours',reportMode:'partial-v1',serverTime:stamp},withinSchedule:true,mode,schedule:modes[mode]};
 });
}
const allowedStatuses=['available','unavailable','error','authentication_required'];
export async function reportStockTasks(db,raw,body,{getSuppliers,allowRecipient,now=new Date(),record=recordStockCheck}){
 const s=await read(db);authorized(s,raw);
 const lease=s.lease,issued=Date.parse(lease?.issuedAt),expires=Date.parse(lease?.expiresAt);
 if(!lease||typeof body?.id!=='string'||body.id!==lease.id||!Number.isFinite(issued)||now.getTime()>expires+30000)throw fail(409,'Contrôle expiré. Attendez le prochain créneau.');
 if(!Array.isArray(body.results)||body.results.length>lease.items.length||(body.partial!==undefined&&typeof body.partial!=='boolean'))throw fail(400,'Résultats invalides.');
 const partial=body.partial===true;
 const items=new Map(lease.items.map(i=>[i.ean,i])),seen=new Set(),suppliers=await getSuppliers(db),output=[];
 const rank={not_checked:0,connected:1,error:2,authentication_required:3};
 const summarize=(summary,id,obs)=>{
  const verified=obs.verified,status=verified?'connected':obs.rawStatus;
  const current=summary[id]||{status:'not_checked',checkedAt:null,lastSuccessAt:null,signature:lease.suppliers[id]};
  summary[id]={...current,status:rank[status]>=rank[current.status]?status:current.status,checkedAt:latestDate(current.checkedAt,obs.checkedAt),lastSuccessAt:verified?latestDate(current.lastSuccessAt,obs.checkedAt):current.lastSuccessAt};
 };
 // Validate the entire payload before writing any observations.
 for(const row of body.results){
  if(!row||!items.has(row.ean)||seen.has(row.ean)||!row.observations||typeof row.observations!=='object'||Array.isArray(row.observations))throw fail(400,'Référence ou résultat invalide.');
  seen.add(row.ean);
  const observations={};
  for(const [id,obs] of Object.entries(row.observations)){
   const when=Date.parse(obs?.checkedAt);
   if(!ids.includes(id)||!lease.suppliers[id]||!obs||!allowedStatuses.includes(obs.status)||obs.ean!==row.ean||!Number.isFinite(when)||when<issued||when>expires||when>now.getTime()+1000)throw fail(400,'Observation invalide.');
   if(supplierSignature(suppliers[id])!==lease.suppliers[id])continue; // access changed in admin
   const checkedAt=new Date(when).toISOString(),verified=['available','unavailable'].includes(obs.status);
   observations[id]={ean:row.ean,checkedAt,verified,status:verified?obs.status:'error',rawStatus:obs.status};
  }
  if(Object.keys(observations).length)output.push({ean:row.ean,expectedAddedAt:items.get(row.ean).addedAt,observations});
 }
 if(typeof allowRecipient!=='function')throw fail(503,'Annuaire de production non disponible.');
 // Each product is independent. A failed message/DB operation must not prevent
 // subsequent products from being saved. A failed product is retried in the next cycle.
 const successful=[],failed=[];
 for(const item of output){
  try{
   const observations=Object.fromEntries(Object.entries(item.observations).map(([id,{rawStatus,...obs}])=>[id,obs]));
   await record(db,{...item,observations,allowRecipient,now});successful.push(item);
  }catch(error){
   failed.push(item.ean);
   // Only a generic diagnostic and optional SQLSTATE; never request bodies, tokens or user data.
   console.warn('[stock-watch] product report failed',/^[0-9A-Z]{5}$/.test(error?.code||'')?error.code:'record_failed');
  }
 }
 // Accumulate partial reports for a single lease without closing it early.
 // Token rotation or a newer lease cannot be overwritten by this report.
 await transaction(db,async(c,current)=>{
  authorized(current,raw);
  if(current.lease?.id===lease.id){
   const history={...current.suppliers},summary={...current.lease.summary};
   const processedEans=new Set(current.lease.processedEans||[]),failedEans=new Set(current.lease.failedEans||[]);
   for(const ean of failed)if(!processedEans.has(ean))failedEans.add(ean);
   for(const item of successful){
    processedEans.add(item.ean);failedEans.delete(item.ean);
    for(const [id,obs] of Object.entries(item.observations))summarize(summary,id,obs);
   }
   for(const [id,check] of Object.entries(summary)){
    if(!check.checkedAt)continue;
    const previous=history[id],sameConfig=!previous?.signature||previous.signature===check.signature;
    history[id]={...check,lastSuccessAt:latestDate(check.lastSuccessAt,sameConfig?successfulAt(previous):null)};
   }
   const lastCycle={processed:processedEans.size,failed:failedEans.size,expected:lease.items.length,final:!partial};
   await write(c,{...current,lastSeenAt:now.toISOString(),...(output.length?{lastReportAt:now.toISOString()}:{}),...(!partial?{lastCompletedAt:now.toISOString()}:{}),lastCycle,suppliers:history,lease:partial?{...current.lease,summary,processedEans:[...processedEans],failedEans:[...failedEans]}:null});
  }
 });
 return {ok:true,processed:successful.length,failed:failed.length};
}
