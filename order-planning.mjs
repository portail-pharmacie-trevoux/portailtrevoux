import {compareOrderIdentity} from './public/order-sort.js';
import express from 'express';
import {registerCalendarImport} from './order-calendar-transfer-import.mjs';
import {canManageOrderTools} from './order-service.mjs';
import {exportOrderWorkbook} from './order-export.mjs';
import {encrypt,decrypt,canModify} from './security.mjs';
import {validDate,shiftDate} from './schedule.mjs';
export const orderModes=['grossiste','direct labo','prep rosiers'];
const orderDetailLimits={lastName:100,firstName:100,treatment:4000,comments:4000};
export function validateOrderPlan(body,fail,delivery=null){
 if(!body||typeof body!=='object')throw fail(400,'Ligne invalide.');
 const data={};
 for(const [key,max] of Object.entries({...orderDetailLimits,mode:30})){
  const value=body[key]??'';if(typeof value!=='string'||value.trim().length>max)throw fail(400,'Champ invalide : '+key);data[key]=value.trim();
 }
 if(!data.lastName||!data.firstName)throw fail(400,'Renseignez le nom et le prénom.');
 if(!orderModes.includes(data.mode))throw fail(400,'Choisissez un mode de commande.');
 data.frequency=body.frequency==null?null:body.frequency;
 if(data.frequency!==null&&(!Number.isSafeInteger(data.frequency)||data.frequency<1||data.frequency>3650))throw fail(400,'La fréquence doit être un nombre de jours entre 1 et 3650.');
 if(delivery?.date)validDate(delivery.date);
 data.initialNextOrder=body.nextOrder??'';if(typeof data.initialNextOrder!=='string')throw fail(400,'Date invalide.');if(data.initialNextOrder)validDate(data.initialNextOrder);
 data.nextOrder=delivery?.date&&data.frequency?shiftDate(delivery.date,data.frequency):data.initialNextOrder;
 return data;
}
export function orderInitials(user){
 const parts=[user.first_name,user.last_name].filter(Boolean);const names=parts.length?parts:(user.name||'').trim().split(/\s+/);return names.map(n=>Array.from(n.trim())[0]||'').join('').toLocaleUpperCase('fr').slice(0,8)||'?';
}
// The original schema has only one pair of stamps. Convert it on read and persist
// on the next write, without inventing a missing stamp or changing its author/date.
export function normalizeOrderCycles(data){
 if(data.cycleVersion===2)return {...data,previousCycle:data.previousCycle?{...data.previousCycle}:null};
 const result={...data,cycleVersion:2,previousCycle:null};
 if(data.delivery){
  const confirmedAfterDelivery=data.confirmation&&Date.parse(data.confirmation.at||data.confirmation.date)>Date.parse(data.delivery.at||data.delivery.date);
  result.previousCycle={delivery:data.delivery,priorNextOrder:data.initialNextOrder||''};
  if(data.confirmation&&!confirmedAfterDelivery){result.previousCycle.confirmation=data.confirmation;delete result.confirmation;}
  delete result.delivery;
 }
 return result;
}
const deliveryBasis=data=>data.cycleVersion===2?data.previousCycle?.delivery:data.delivery;
export const orderNextDate=data=>data.manualNextOrder||(deliveryBasis(data)?.date&&data.frequency?shiftDate(deliveryBasis(data).date,data.frequency):(data.cycleVersion===2?data.previousCycle?.priorNextOrder??data.initialNextOrder??'':data.initialNextOrder||''));
export function updateOrderCycle(data,{cycle='current',kind,enabled,stamp,fail}){
 if(!['current','previous'].includes(cycle)||!['confirmation','delivery'].includes(kind))throw fail(400,'Cycle invalide.');
 data=normalizeOrderCycles(data);
 if(cycle==='previous'&&!data.previousCycle)throw fail(409,'Aucun cycle précédent à corriger.');
 const target=cycle==='previous'?data.previousCycle:data;
 // Repeated clicks must never replace a previously recorded author or time.
 if(enabled){if(!target[kind])target[kind]=stamp;}else delete target[kind];
 if(cycle==='current'&&data.confirmation&&data.delivery){
  data.previousCycle={confirmation:data.confirmation,delivery:data.delivery,priorNextOrder:orderNextDate(data)};
  delete data.confirmation;delete data.delivery;delete data.manualNextOrder;
 }
 data.nextOrder=orderNextDate(data);
 return data;
}
export const compareOrders=compareOrderIdentity;
function orderDay(now){const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(p=>[p.type,p.value]));return p.year+'-'+p.month+'-'+p.day;}
export function registerOrderPlanning({app,db,auth,ready,csrf,viewUniverse,editUniverse,fail,secret,allowTeamOrderTracking=false,now=()=>new Date()}){
 const universe="Outils d'aide aux commandes",access=viewUniverse(universe),guard=[auth,ready,editUniverse(universe),csrf],trackingGuard=allowTeamOrderTracking?[auth,ready,access,csrf]:guard;
 const manager=async(req,res,next)=>{if(!await canManageOrderTools(db,req.auth))throw fail(403,'Ces outils sont réservés aux administrateurs et au référent du service commandes programmées.');next();};
 app.get('/api/order-planning/options',auth,ready,access,async(req,res)=>res.json({canManage:await canManageOrderTools(db,req.auth),canTrack:allowTeamOrderTracking,...(allowTeamOrderTracking?{canCreate:canModify(req.auth,universe),canEditDetails:canModify(req.auth,universe)}:{}),...(allowTeamOrderTracking&&req.auth.role==='admin'?{calendarTransfer:'import'}:{})}));
 const readData=row=>{const data=decrypt(row.content,secret);return allowTeamOrderTracking?normalizeOrderCycles(data):data;};
 const clean=row=>{const data=readData(row);return {id:row.id,revision:row.revision,...data,nextOrder:orderNextDate(data)};};
 app.get('/api/order-planning',auth,ready,access,async(req,res)=>{
  const rows=(await db.query('SELECT id,revision,content FROM order_planning')).rows.map(clean);
  rows.sort(compareOrders);res.json(rows);
 });
 app.get('/api/order-planning/export.xlsx',auth,ready,access,manager,async(req,res)=>{
  const rows=(await db.query('SELECT id,revision,content FROM order_planning')).rows.map(clean);
  rows.sort(compareOrders);
  const day=orderDay(now());res.set({'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename=commandes-programmees-'+day+'.xlsx','Cache-Control':'no-store'}).send(exportOrderWorkbook(rows,day,{twoCycles:allowTeamOrderTracking}));
 });
 if(allowTeamOrderTracking)registerCalendarImport({app,db,auth,ready,access,csrf,fail,secret,decrypt,encrypt,normalizeOrderCycles,orderNextDate,uploadParser:express.json({limit:'6mb'}),now});
 const createOrder=async(req,res)=>{
  const validated=validateOrderPlan(req.body,fail),data=allowTeamOrderTracking?normalizeOrderCycles(validated):validated;
  const row=(await db.query('INSERT INTO order_planning(content,updated_by) VALUES($1,$2) RETURNING id,revision,content',[encrypt(data,secret),req.auth.id])).rows[0];res.status(201).json(clean(row));
 };
 app.post('/api/order-planning',...guard,createOrder);
 app.post('/api/order-planning/import',...guard,manager,createOrder);
 app.put('/api/order-planning/:id',...guard,async(req,res)=>{
  const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(req.body?.revision))throw fail(400,'Actualisez la ligne avant de la modifier.');
  const current=(await db.query('SELECT id,revision,content FROM order_planning WHERE id=$1',[id])).rows[0];
  if(!current||current.revision!==req.body.revision)throw fail(409,'Cette ligne a changé. Rechargez le tableau.');
  const previous=readData(current),basis=deliveryBasis(previous),data={...previous,...validateOrderPlan({...req.body,nextOrder:basis?(previous.initialNextOrder||''):(req.body.nextOrder??previous.initialNextOrder??'')},fail,basis)};data.nextOrder=orderNextDate(data);
  const row=(await db.query('UPDATE order_planning SET content=$2,updated_by=$3,updated_at=now(),revision=revision+1 WHERE id=$1 AND revision=$4 RETURNING id,revision,content',[id,encrypt(data,secret),req.auth.id,req.body.revision])).rows[0];
  if(!row)throw fail(409,'Cette ligne a changé. Rechargez le tableau avant de continuer.');res.json(clean(row));
 });
 // The team may correct date/mode after MFA. Editing identity, treatment or
 // comments additionally requires the existing order-planning edit permission.
 if(allowTeamOrderTracking)app.put('/api/order-planning/:id/schedule',...trackingGuard,async(req,res)=>{
  const id=Number(req.params.id),{revision,nextOrder,mode}=req.body||{};
  const hasDate=Object.hasOwn(req.body||{},'nextOrder'),hasMode=Object.hasOwn(req.body||{},'mode'),detailKeys=Object.keys(orderDetailLimits).filter(key=>Object.hasOwn(req.body||{},key));
  if(!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(revision)||(!hasDate&&!hasMode&&!detailKeys.length)||(hasDate&&typeof nextOrder!=='string')||Object.keys(req.body||{}).some(k=>!['revision','nextOrder','mode',...Object.keys(orderDetailLimits)].includes(k)))throw fail(400,'Modification ou ligne invalide.');
  if(detailKeys.length&&!canModify(req.auth,universe))throw fail(403,'Vous n’avez pas le droit de modifier les informations de cette fiche.');
  const details={};
  for(const key of detailKeys){const value=req.body[key];if(typeof value!=='string'||value.trim().length>orderDetailLimits[key])throw fail(400,'Champ invalide : '+key);if(['lastName','firstName'].includes(key)&&!value.trim())throw fail(400,'Renseignez le nom et le prénom.');details[key]=value.trim();}
  if(hasMode&&!orderModes.includes(mode))throw fail(400,'Choisissez un mode de commande.');
  if(hasDate&&nextOrder)validDate(nextOrder);
  const current=(await db.query('SELECT id,revision,content FROM order_planning WHERE id=$1',[id])).rows[0];
  if(!current||current.revision!==revision)throw fail(409,'Cette ligne a changé. Rechargez le tableau.');
  const data=readData(current);
  Object.assign(data,details);
  if(hasMode)data.mode=mode;
  if(hasDate){
   delete data.manualNextOrder;
   if(deliveryBasis(data)?.date){if(nextOrder&&nextOrder!==orderNextDate(data))data.manualNextOrder=nextOrder;}
   else if(data.previousCycle)data.previousCycle.priorNextOrder=nextOrder;
   else data.initialNextOrder=nextOrder;
  }
  data.nextOrder=orderNextDate(data);
  const row=(await db.query('UPDATE order_planning SET content=$2,updated_by=$3,updated_at=now(),revision=revision+1 WHERE id=$1 AND revision=$4 RETURNING id,revision,content',[id,encrypt(data,secret),req.auth.id,revision])).rows[0];
  if(!row)throw fail(409,'Cette ligne a changé. Rechargez le tableau.');res.json(clean(row));
 });
 const trackingStamp=req=>{const timestamp=now();return {date:orderDay(timestamp),at:timestamp.toISOString(),initials:orderInitials(req.auth),userId:req.auth.id};};
 const changeTracking=kind=>async(req,res)=>{
  const id=Number(req.params.id),{enabled,revision,cycle='current'}=req.body||{};
  if(!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(revision)||typeof enabled!=='boolean'||!['current','previous'].includes(cycle)||(!allowTeamOrderTracking&&cycle!=='current'))throw fail(400,'Validation invalide.');
  const current=(await db.query('SELECT id,revision,content FROM order_planning WHERE id=$1',[id])).rows[0];
  if(!current||current.revision!==revision)throw fail(409,'Cette ligne a changé. Rechargez le tableau.');
  let data=readData(current);
  if(allowTeamOrderTracking)data=updateOrderCycle(data,{cycle,kind,enabled,stamp:trackingStamp(req),fail});
  else {
   if(enabled)data[kind]=trackingStamp(req);else delete data[kind];
   if(kind==='delivery'){delete data.manualNextOrder;data.nextOrder=orderNextDate(data);}
  }
  const row=(await db.query('UPDATE order_planning SET content=$2,updated_by=$3,updated_at=now(),revision=revision+1 WHERE id=$1 AND revision=$4 RETURNING id,revision,content',[id,encrypt(data,secret),req.auth.id,revision])).rows[0];
  if(!row)throw fail(409,'Cette ligne a changé. Rechargez le tableau.');res.json(clean(row));
 };
 app.post('/api/order-planning/:id/confirmation',...trackingGuard,changeTracking('confirmation'));
 app.post('/api/order-planning/:id/delivery',...trackingGuard,changeTracking('delivery'));
 app.post('/api/order-planning/:id/suspension',...guard,async(req,res)=>{
  const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(req.body?.revision)||typeof req.body.enabled!=='boolean')throw fail(400,'Suspension invalide.');
  const current=(await db.query('SELECT id,revision,content FROM order_planning WHERE id=$1',[id])).rows[0];if(!current||current.revision!==req.body.revision)throw fail(409,'Cette ligne a changé. Rechargez le tableau.');
  const data=readData(current);data.suspended=req.body.enabled;
  const row=(await db.query('UPDATE order_planning SET content=$2,updated_by=$3,updated_at=now(),revision=revision+1 WHERE id=$1 AND revision=$4 RETURNING id,revision,content',[id,encrypt(data,secret),req.auth.id,req.body.revision])).rows[0];if(!row)throw fail(409,'Cette ligne a changé. Rechargez le tableau.');res.json(clean(row));
 });
 app.delete('/api/order-planning/:id',...guard,async(req,res)=>{
  const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(req.body?.revision))throw fail(400,'Ligne invalide.');
  const row=(await db.query('DELETE FROM order_planning WHERE id=$1 AND revision=$2 RETURNING id',[id,req.body.revision])).rows[0];if(!row)throw fail(409,'Cette ligne a changé. Rechargez le tableau.');res.json({ok:true});
 });
}
