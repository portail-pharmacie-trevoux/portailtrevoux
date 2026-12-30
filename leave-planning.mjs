import {isDeepStrictEqual} from 'node:util';
import {shiftDate,validateDay} from './schedule.mjs';
import {slotKind,timedWorkKinds,workMinutes} from './public/schedule-model.js';
const fail=(status,message)=>Object.assign(Error(message),{status});
const clock=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const mins=s=>{const [h,m]=s.split(':').map(Number);return h*60+m;};
export const weekOf=day=>shiftDate(day,-((new Date(day+'T12:00:00Z').getUTCDay()+6)%7));
export function leaveDays(request){const result=[];for(let day=request.start_date;day<=request.end_date;day=shiftDate(day,1)){const part=day===request.start_date&&request.start_part!=='full'?request.start_part:day===request.end_date?request.end_part:'full';result.push({day,part,week:weekOf(day)});}return result;}
export function applyLeaveDay(previous,request,day,part,boundary='13:30'){
 if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(boundary)||mins(boundary)<=450||mins(boundary)>=1290)throw fail(400,'Choisissez une coupure de demi-journée entre 7 h 30 et 21 h 30.');
 const kind=request.leave_type==='Récupération'?'recuperation':'conge',from=part==='afternoon'?mins(boundary):450,to=part==='morning'?mins(boundary):1290,segments=[];let replaced=0;
 for(const [i,[a,b]]of (previous?.slots||[]).entries()){
  const start=mins(a),end=mins(b),oldKind=slotKind(previous,i),eligible=timedWorkKinds.includes(oldKind),left=Math.max(start,from),right=Math.min(end,to);
  const push=(x,y,k)=>{if(y>x)segments.push({times:[clock(x),clock(y)],kind:k,postId:k===oldKind?previous.postIds?.[i]??null:null,comment:k===oldKind?previous.comments?.[i]||'':'Congé validé — demande n° '+request.id});};
  if(!eligible||right<=left)push(start,end,oldKind);else{push(start,left,oldKind);push(left,right,kind);push(right,end,oldKind);replaced+=right-left;}
 }
 const durations=structuredClone(previous?.durations||[]);
 if(!replaced&&previous){const hadActivity=(previous.slots||[]).some((s,i)=>timedWorkKinds.includes(slotKind(previous,i)));if(hadActivity)return previous;if(previous.kind==='repos')return previous;if(previous.kind!=='conge'||previous.leaveRequestId!==request.id)throw fail(409,'Une autre absence est déjà inscrite le '+day+'. Vérifiez le planning avant validation.');}
 if(!replaced&&previous?.kind==='conge')return previous;
 const allKinds=[...new Set([...segments.map(s=>s.kind),...durations.map(d=>d.kind)])],entry={...previous,userId:request.user_id,day,kind:allKinds.length===1?allKinds[0]:allKinds.length?'mixte':kind,slots:segments.map(s=>s.times),slotKinds:segments.map(s=>s.kind),postIds:segments.map(s=>s.postId),comments:segments.map(s=>s.comment),durations,leaveRequestId:request.id,leavePart:part};
 delete entry.actualMinutes;
 if(!workMinutes(entry))entry.mealTicket=false;
 // Empty, previously unplanned days stay unquantified rather than inventing hours.
 if(!segments.length&&!durations.length){delete entry.slotKinds;delete entry.durations;}
 validateDay(entry,weekOf(day));return entry;
}
async function requestRow(client,id,lock=false){return (await client.query('SELECT *,start_date::text,end_date::text FROM leave_requests WHERE id=$1'+(lock?' FOR UPDATE':''),[id])).rows[0];}
async function weeks(client,request,lock=false,createMissing=lock){const keys=[...new Set(leaveDays(request).map(d=>d.week))];if(createMissing)for(const key of keys)await client.query('INSERT INTO schedule_weeks(week) VALUES($1::date) ON CONFLICT(week) DO NOTHING',[key]);const result=await client.query('SELECT schedule_weeks.*,schedule_weeks.week::text AS week_key FROM schedule_weeks WHERE schedule_weeks.week=ANY($1::date[]) ORDER BY schedule_weeks.week'+(lock?' FOR UPDATE':''),[keys]);return new Map(result.rows.map(row=>[row.week_key,row]));}
function plan(request,map,boundary){return leaveDays(request).map(({day,part,week})=>{const row=map.get(week)||{revision:0,draft:{},published:null,locked_days:{}},key=request.user_id+':'+day;if(row.locked_days?.[day])throw fail(409,'Le '+day+' est verrouillé. Dévalidez cette journée avec le cadenas avant de traiter le congé.');const before=row.draft?.[key]??null,after=applyLeaveDay(before,request,day,part,boundary),pubBefore=row.published?.[key]??null,pubAfter=applyLeaveDay(pubBefore,request,day,part,boundary);return{day,week,key,before,after,pubBefore,pubAfter,revision:row.revision};});}
export async function previewLeave(db,id,actor,boundary){if(actor?.role!=='admin')throw fail(403,'Réservé aux administrateurs.');const request=await requestRow(db,id);if(!request||request.status!=='pending')throw fail(409,'La demande a changé ou ne peut plus être validée.');const map=await weeks(db,request),changes=plan(request,map,boundary);return{revision:request.revision,weekRevisions:Object.fromEntries(changes.map(c=>[c.week,c.revision])),days:changes.map(c=>({day:c.day,entry:c.after,changed:!isDeepStrictEqual(c.before,c.after)}))};}
async function message(client,request,actor,status){const fmt=d=>d.split('-').reverse().join('/'),text='Votre demande de congé du '+fmt(request.start_date)+' au '+fmt(request.end_date)+' a été '+({approved:'validée. Le planning a été mis à jour.',refused:'refusée. Consultez la réponse dans vos demandes de congés.',cancelled:'annulée. Le planning a été mis à jour.'}[status]);const result=await client.query("INSERT INTO team_messages(sender_id,sender_name,text,priority,can_archive,planning_week) VALUES($1,$2,$3,'normal',TRUE,$4::date) RETURNING id",[actor.id,actor.name||'Administrateur',text,weekOf(request.start_date)]);await client.query('INSERT INTO team_message_recipients(message_id,user_id) VALUES($1,$2)',[result.rows[0].id,request.user_id]);}
export async function reviewLeave(db,id,body,actor,{separatePlanning=false}={}){if(actor?.role!=='admin')throw fail(403,'Réservé aux administrateurs.');const client=await db.connect();try{await client.query('BEGIN');const request=await requestRow(client,id,true);if(!request||request.revision!==body.revision||request.status!=='pending')throw fail(409,'La demande a changé ou ne peut plus être validée.');
 if(body.status==='approved'){
  if(!(await client.query('SELECT id FROM users WHERE id=$1 AND active=TRUE FOR UPDATE',[request.user_id])).rows[0])throw fail(409,'Le collaborateur n’est plus actif.');
  const others=(await client.query("SELECT *,start_date::text,end_date::text FROM leave_requests WHERE user_id=$1 AND id<>$2 AND status='approved' AND start_date<=$3::date AND end_date>=$4::date",[request.user_id,id,request.end_date,request.start_date])).rows,requested=leaveDays(request);if(others.some(other=>leaveDays(other).some(a=>requested.some(b=>a.day===b.day&&(a.part==='full'||b.part==='full'||a.part===b.part)))))throw fail(409,'Un congé est déjà validé sur cette période. Vérifiez les demandes existantes.');
  if(!separatePlanning){const map=await weeks(client,request,true),changes=plan(request,map,body.boundary||'13:30');if(!body.weekRevisions||changes.some(c=>body.weekRevisions[c.week]!==c.revision))throw fail(409,'Le planning a changé. Actualisez la prévisualisation avant de valider.');
  for(const c of changes){await client.query('INSERT INTO leave_schedule_changes(request_id,day,week,draft_before,draft_after,published_before,published_after) VALUES($1,$2::date,$3::date,$4::jsonb,$5::jsonb,$6::jsonb,$7::jsonb)',[id,c.day,c.week,JSON.stringify(c.before),JSON.stringify(c.after),JSON.stringify(c.pubBefore),JSON.stringify(c.pubAfter)]);const row=map.get(c.week);row.draft[c.key]=c.after;row.published=row.published||{};row.published[c.key]=c.pubAfter;}
  for(const [week,row]of map)await client.query('UPDATE schedule_weeks SET draft=$2::jsonb,published=$3::jsonb,revision=revision+1,published_revision=CASE WHEN published_revision=revision THEN revision+1 ELSE published_revision END,published_at=now() WHERE week=$1::date',[week,JSON.stringify(row.draft),JSON.stringify(row.published)]);
  }
 }
 const row=(await client.query("UPDATE leave_requests SET status=$2,review_note=$3,reviewed_by=$4,reviewed_at=now(),revision=revision+1,planning_applied=$6 WHERE id=$1 AND revision=$5 AND status='pending' RETURNING id,status,revision",[id,body.status,body.note.trim(),actor.id,body.revision,body.status==='approved'&&!separatePlanning])).rows[0];if(!row)throw fail(409,'La demande a changé.');if(separatePlanning)await decisionMessage(client,request,actor,body.status,body.note.trim());else await message(client,request,actor,body.status);await client.query('COMMIT');return row;
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}}
const scheduling=entry=>{if(!entry)return entry;const{mealTicket,actualMinutes,...rest}=entry;return rest;};
export async function cancelApprovedLeave(db,id,body,actor){const client=await db.connect();try{await client.query('BEGIN');const request=await requestRow(client,id,true);if(!request||request.status!=='approved'||request.revision!==body.revision)throw fail(409,'La demande a changé. Rechargez la liste.');const changes=(await client.query('SELECT leave_schedule_changes.*,leave_schedule_changes.day::text AS day_key,leave_schedule_changes.week::text AS week_key FROM leave_schedule_changes WHERE request_id=$1 ORDER BY leave_schedule_changes.day',[id])).rows;if(!request.planning_applied||!changes.length)throw fail(409,'Ce congé ancien a été saisi manuellement. Retirez ses créneaux directement dans le planning.');const map=await weeks(client,request,true);
 for(const c of changes){const row=map.get(c.week_key),key=request.user_id+':'+c.day_key;if(row.locked_days?.[c.day_key])throw fail(409,'Dévalidez la journée du '+c.day_key+' avec le cadenas avant annulation.');for(const [field,after,before]of [['draft','draft_after','draft_before'],['published','published_after','published_before']]){row[field]=row[field]||{};const current=row[field][key]??null;if(!isDeepStrictEqual(scheduling(current),scheduling(c[after]))){const leaveKind=request.leave_type==='Récupération'?'recuperation':'conge',intervals=(c[after]?.slots||[]).filter((s,i)=>slotKind(c[after],i)===leaveKind),stillPresent=current&&((current.kind===leaveKind&&!current.slots?.length)||(current.slots||[]).some(([a,b],i)=>slotKind(current,i)===leaveKind&&intervals.some(([x,y])=>a<y&&b>x)));if(stillPresent)throw fail(409,'Le planning du '+c.day_key+' a été modifié depuis la validation du congé. Retirez manuellement les créneaux de ce congé puis relancez l’annulation ; les autres modifications seront conservées.');continue;}if(c[before]===null)delete row[field][key];else row[field][key]={...c[before],...(current?.mealTicket!==c[after]?.mealTicket?{mealTicket:current.mealTicket}: {})};}}
 for(const [week,row]of map)await client.query('UPDATE schedule_weeks SET draft=$2::jsonb,published=$3::jsonb,revision=revision+1,published_revision=CASE WHEN published_revision=revision THEN revision+1 ELSE published_revision END,published_at=now() WHERE week=$1::date',[week,JSON.stringify(row.draft),JSON.stringify(row.published)]);
 const result=(await client.query("UPDATE leave_requests SET status='cancelled',revision=revision+1,cancelled_by=$2,cancelled_at=now() WHERE id=$1 RETURNING id,status,revision",[id,actor.id])).rows[0];await message(client,request,actor,'cancelled');await client.query('COMMIT');return result;
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}}

// Scalingo's separate decision deliberately has no effect on the planning.
// Keep the full comment in one standard internal message (500 characters max).
async function decisionMessage(client,request,actor,status,note){
 const fmt=d=>d.split('-').reverse().join('/');
 const accepted=status==='approved';
 const cancelled=status==='cancelled';
 const title=accepted?'Demande de congés validée':cancelled?'Demande de congés annulée':'Demande de congés refusée';
 const text='Votre demande de congés du '+fmt(request.start_date)+' au '+fmt(request.end_date)+(accepted?' est validée.':cancelled?' est annulée.':' est refusée.')+(note?'\n'+(accepted?'Commentaire : ':'Motif : ')+note:'');
 if(Array.from(text).length>500)throw fail(400,'Limitez le commentaire à 400 caractères.');
 const result=await client.query("INSERT INTO team_messages(sender_id,sender_name,text,priority,can_archive,title) VALUES($1,$2,$3,'normal',TRUE,$4) RETURNING id",[actor.id,actor.name||'Administrateur',text,title]);
 await client.query('INSERT INTO team_message_recipients(message_id,user_id) VALUES($1,$2)',[result.rows[0].id,request.user_id]);
}
const assertAdmin=actor=>{if(actor?.role!=='admin')throw fail(403,'Réservé aux administrateurs.');};
const approvedRequest=request=>{if(!request||request.status!=='approved'||request.planning_applied)throw fail(409,'Ce congé doit être validé et ne pas être déjà intégré. Actualisez la liste.');};
function integrationPlan(request,map,boundary){
 // Empty weeks are never created. Missing daily entries (e.g. days off) stay empty.
 const days=leaveDays(request),keys=[...new Set(days.map(d=>d.week))];
 for(const week of keys){
  const row=map.get(week);
  if(!row||!Object.keys(row.draft||{}).some(key=>key.startsWith(request.user_id+':')))
   throw fail(409,'Renseignez d’abord l’emploi du temps de ce collaborateur pour la semaine du '+week.split('-').reverse().join('/')+'.');
 }
 const changes=days.map(({day,part,week})=>{
  const row=map.get(week),key=request.user_id+':'+day;
  const before=row.draft?.[key]??null,pubBefore=row.published?.[key]??null;
  // Do not invent time or absences on an empty day, nor publish an unpublished week.
  const after=before?applyLeaveDay(before,request,day,part,boundary):null;
  const pubAfter=pubBefore?applyLeaveDay(pubBefore,request,day,part,boundary):null;
  const changed=!isDeepStrictEqual(before,after)||!isDeepStrictEqual(pubBefore,pubAfter);
  if(changed&&row.locked_days?.[day])throw fail(409,'Le '+day+' est verrouillé. Dévalidez cette journée avec le cadenas avant intégration.');
  return {day,week,key,before,after,pubBefore,pubAfter,changed,revision:row.revision};
 });
 if(!changes.some(c=>c.changed))throw fail(409,'Aucun créneau de travail à convertir pour cette période. Vérifiez le planning de base.');
 return changes;
}
export async function previewLeaveIntegration(db,id,actor,boundary='13:30'){
 assertAdmin(actor);const request=await requestRow(db,id);approvedRequest(request);
 const changes=integrationPlan(request,await weeks(db,request),boundary);
 return {revision:request.revision,weekRevisions:Object.fromEntries(changes.map(c=>[c.week,c.revision])),days:changes.map(c=>({day:c.day,entry:c.after,changed:c.changed}))};
}
async function persistIntegratedWeeks(client,map,touched){
 for(const week of touched){
  const row=map.get(week);
  // Preserve publication state and unrelated unpublished changes.
  await client.query('UPDATE schedule_weeks SET draft=$2::jsonb,published=$3::jsonb,revision=revision+1,published_revision=CASE WHEN published_revision=revision AND published IS NOT NULL THEN revision+1 ELSE published_revision END,published_at=CASE WHEN published IS NOT NULL THEN now() ELSE published_at END WHERE week=$1::date',[week,JSON.stringify(row.draft),row.published===null||row.published===undefined?null:JSON.stringify(row.published)]);
 }
}
export async function integrateApprovedLeave(db,id,body,actor){
 assertAdmin(actor);const client=await db.connect();try{
  await client.query('BEGIN');
  const request=await requestRow(client,id,true);approvedRequest(request);
  if(request.revision!==body.revision)throw fail(409,'La demande a changé. Actualisez la liste.');
  if(!(await client.query('SELECT id FROM users WHERE id=$1 AND active=TRUE FOR UPDATE',[request.user_id])).rows[0])throw fail(409,'Le collaborateur n’est plus actif.');
  const map=await weeks(client,request,true,false),changes=integrationPlan(request,map,body.boundary||'13:30');
  if(!body.weekRevisions||changes.some(c=>body.weekRevisions[c.week]!==c.revision))throw fail(409,'Le planning a changé. Actualisez la prévisualisation avant intégration.');
  const touched=new Set();
  for(const c of changes.filter(c=>c.changed)){
   await client.query('INSERT INTO leave_schedule_changes(request_id,day,week,draft_before,draft_after,published_before,published_after) VALUES($1,$2::date,$3::date,$4::jsonb,$5::jsonb,$6::jsonb,$7::jsonb)',[id,c.day,c.week,JSON.stringify(c.before),JSON.stringify(c.after),JSON.stringify(c.pubBefore),JSON.stringify(c.pubAfter)]);
   const row=map.get(c.week);
   if(!isDeepStrictEqual(c.before,c.after))row.draft[c.key]=c.after;
   if(!isDeepStrictEqual(c.pubBefore,c.pubAfter))row.published[c.key]=c.pubAfter;
   touched.add(c.week);
  }
  await persistIntegratedWeeks(client,map,touched);
  const result=(await client.query("UPDATE leave_requests SET planning_applied=TRUE,revision=revision+1 WHERE id=$1 AND revision=$2 AND status='approved' AND NOT planning_applied RETURNING id,status,revision,planning_applied",[id,body.revision])).rows[0];
  if(!result)throw fail(409,'La demande a changé.');
  await client.query('COMMIT');return result;
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
export async function removeLeaveIntegration(db,id,body,actor,{cancelRequest=false}={}){
 assertAdmin(actor);const client=await db.connect();try{
  await client.query('BEGIN');
  const request=await requestRow(client,id,true);
  if(!request||request.status!=='approved'||(!request.planning_applied&&!cancelRequest)||request.revision!==body.revision)throw fail(409,'Ce congé a changé ou n’est plus intégré. Actualisez la liste.');
  if(request.planning_applied){
  const changes=(await client.query('SELECT leave_schedule_changes.*,leave_schedule_changes.day::text AS day_key,leave_schedule_changes.week::text AS week_key FROM leave_schedule_changes WHERE request_id=$1 ORDER BY leave_schedule_changes.day',[id])).rows;
  if(!changes.length)throw fail(409,'Aucun créneau d’origine enregistré pour ce congé ancien : le planning ne sera pas modifié automatiquement.');
  const map=await weeks(client,request,true,false),touched=new Set();
  for(const c of changes){
   const row=map.get(c.week_key),key=request.user_id+':'+c.day_key;
   if(!row)throw fail(409,'Le planning d’origine est indisponible.');
   for(const [field,after,before] of [['draft','draft_after','draft_before'],['published','published_after','published_before']]){
    const current=row[field]?.[key]??null;
    let original=c[before],expected=c[after];
    // If an integrated draft has since been published, restore its original slots there too.
    if(field==='published'&&!isDeepStrictEqual(current,expected)&&isDeepStrictEqual(current,c.draft_after)){
     expected=c.draft_after;original=c.draft_before;
    }
    if(isDeepStrictEqual(original,expected)){
     if(!isDeepStrictEqual(current,expected)&&(current?.leaveRequestId===id||current?.comments?.includes('Congé validé — demande n° '+id)))throw fail(409,'Le planning du '+c.day_key+' a été modifié depuis l’intégration. Aucun créneau n’a été écrasé.');
     continue;
    }
    if(row.locked_days?.[c.day_key])throw fail(409,'Dévalidez la journée du '+c.day_key+' avec le cadenas avant de retirer le congé.');
    if(!isDeepStrictEqual(current,expected))throw fail(409,'Le planning du '+c.day_key+' a été modifié depuis l’intégration. Aucun créneau n’a été écrasé.');
    if(original===null){if(row[field])delete row[field][key];}
    else{row[field]=row[field]||{};row[field][key]=original;}
    touched.add(c.week_key);
   }
  }
  await persistIntegratedWeeks(client,map,touched);
  await client.query('DELETE FROM leave_schedule_changes WHERE request_id=$1',[id]);
  }
  const result=cancelRequest?(await client.query("UPDATE leave_requests SET status='cancelled',planning_applied=FALSE,revision=revision+1,cancelled_by=$3,cancelled_at=now() WHERE id=$1 AND revision=$2 AND status='approved' RETURNING id,status,revision,planning_applied",[id,body.revision,actor.id])).rows[0]:
   (await client.query("UPDATE leave_requests SET planning_applied=FALSE,revision=revision+1 WHERE id=$1 AND revision=$2 AND status='approved' AND planning_applied RETURNING id,status,revision,planning_applied",[id,body.revision])).rows[0];
  if(!result)throw fail(409,'La demande a changé.');
  if(cancelRequest)await decisionMessage(client,request,actor,'cancelled','');
  await client.query('COMMIT');return result;
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
