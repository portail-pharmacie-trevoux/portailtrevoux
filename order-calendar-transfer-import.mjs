import {decodeTransferRows,patientFingerprint} from './order-calendar-transfer.mjs';

const hasStamp=cycle=>!!(cycle?.confirmation||cycle?.delivery);
const stampFields=value=>value?{date:value.date,initials:value.initials,at:Number.isFinite(Date.parse(value.at))?new Date(value.at).toISOString():value.at||''}:null;
const trace=data=>({previous:{confirmation:stampFields(data.previousCycle?.confirmation),delivery:stampFields(data.previousCycle?.delivery)},current:{confirmation:stampFields(data.confirmation),delivery:stampFields(data.delivery)}});
const anyTrace=data=>hasStamp(data.previousCycle)||hasStamp(data);
const snapshot=(data,orderNextDate)=>({frequency:data.frequency??null,nextOrder:orderNextDate(data),...trace(data)});
export function planCalendarTransfer(dbRows,decoded,keys,{decrypt,secret,normalizeOrderCycles,orderNextDate}){
 const byFingerprint=new Map(),sourceCounts=new Map();
 for(const row of dbRows){
  const data=normalizeOrderCycles(decrypt(row.content,secret)),fingerprint=patientFingerprint(data,keys);
  if(!fingerprint)continue;
  const matches=byFingerprint.get(fingerprint)||[];matches.push({row,data});byFingerprint.set(fingerprint,matches);
 }
 for(const source of decoded)sourceCounts.set(source.fingerprint,(sourceCounts.get(source.fingerprint)||0)+1);
 return decoded.map(source=>{
  const item={line:source.index,fingerprint:source.fingerprint},matches=byFingerprint.get(source.fingerprint)||[];
  if(sourceCounts.get(source.fingerprint)>1||matches.length>1)return {...item,status:'ambiguous'};
  if(!matches.length)return {...item,status:'missing'};
  const {row,data}=matches[0],incoming=normalizeOrderCycles(source.calendar),before=snapshot(data,orderNextDate);
  const label={lastName:data.lastName,firstName:data.firstName,treatment:data.treatment};
  if(anyTrace(data)&&anyTrace(incoming)&&JSON.stringify(trace(data))!==JSON.stringify(trace(incoming)))return {...item,id:row.id,revision:row.revision,label,status:'trace-conflict',before,incoming:snapshot(incoming,orderNextDate)};
  const updated={...data,previousCycle:data.previousCycle?{...data.previousCycle}:null};
  if(!anyTrace(data)&&anyTrace(incoming)){
   updated.previousCycle=incoming.previousCycle;
   if(incoming.confirmation)updated.confirmation=incoming.confirmation;else delete updated.confirmation;
   if(incoming.delivery)updated.delivery=incoming.delivery;else delete updated.delivery;
  }
  if(source.calendar.frequency!==null)updated.frequency=source.calendar.frequency;
  const due=source.calendar.nextOrder;
  if(due){
   delete updated.manualNextOrder;
   if(updated.previousCycle?.delivery?.date&&updated.frequency){if(orderNextDate(updated)!==due)updated.manualNextOrder=due;}
   else if(updated.previousCycle)updated.previousCycle.priorNextOrder=due;
   else updated.initialNextOrder=due;
  }
  updated.nextOrder=orderNextDate(updated);
  const after=snapshot(updated,orderNextDate);
  const unchanged=JSON.stringify(before)===JSON.stringify(after);
  const conflict=(before.frequency!==null&&before.frequency!==after.frequency)||(!!before.nextOrder&&before.nextOrder!==after.nextOrder);
  return {...item,id:row.id,revision:row.revision,label,status:unchanged?'unchanged':conflict?'schedule-conflict':'ready',before,after,updated};
 });
}
const publicPlan=entries=>entries.map(({updated,fingerprint,...row})=>row);
export function registerCalendarImport({app,db,auth,ready,access,csrf,fail,secret,decrypt,encrypt,normalizeOrderCycles,orderNextDate,uploadParser,now=()=>new Date()}){
 const admin=(req,res,next)=>req.auth?.role==='admin'?next():next(fail(403,'Réservé aux administrateurs.'));
 const guard=[auth,ready,access,admin,csrf,uploadParser];
 const load=async(client,lock=false)=>(await client.query('SELECT id,revision,content FROM order_planning ORDER BY id'+(lock?' FOR UPDATE':''))).rows;
 const plan=(rows,decoded,keys)=>planCalendarTransfer(rows,decoded,keys,{decrypt,secret,normalizeOrderCycles,orderNextDate});
 app.post('/api/order-planning/calendar-transfer/preview',...guard,async(req,res)=>{
  const {keys,decoded}=decodeTransferRows(req.body?.rows,req.body?.key,now(),fail);
  const entries=plan(await load(db),decoded,keys);
  res.set('Cache-Control','no-store').json({entries:publicPlan(entries)});
 });
 app.post('/api/order-planning/calendar-transfer/apply',...guard,async(req,res)=>{
  const {keys,decoded}=decodeTransferRows(req.body?.rows,req.body?.key,now(),fail),selected=req.body?.selected;
  if(!Array.isArray(selected)||!selected.length||selected.length>decoded.length||selected.some(s=>!Number.isSafeInteger(s.line)||!Number.isSafeInteger(s.id)||!Number.isSafeInteger(s.revision)||typeof s.allowConflict!=='boolean')||new Set(selected.map(s=>s.id)).size!==selected.length||new Set(selected.map(s=>s.line)).size!==selected.length)throw fail(400,'Sélection de transfert invalide.');
  const client=await db.connect();let count=0;
  try{
   await client.query('BEGIN');
   const entries=plan(await load(client,true),decoded,keys),byLine=new Map(entries.map(e=>[e.line,e]));
   // Validate ALL selected rows against the live, locked register before changing any.
   const targets=selected.map(s=>{const e=byLine.get(s.line);if(!e||e.id!==s.id||e.revision!==s.revision||!(e.status==='ready'||e.status==='schedule-conflict'&&s.allowConflict))throw fail(409,'Le registre a changé ou un rapprochement ne peut plus être effectué. Relancez l’aperçu.');return e;});
   for(const e of targets){
    const r=await client.query('UPDATE order_planning SET content=$2,updated_by=$3,updated_at=now(),revision=revision+1 WHERE id=$1 AND revision=$4 RETURNING id',[e.id,encrypt(e.updated,secret),req.auth.id,e.revision]);
    if(!r.rows.length)throw fail(409,'Une fiche a changé. Aucun calendrier n’a été importé.');
    count++;
   }
   await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  res.set('Cache-Control','no-store').json({count});
 });
}
