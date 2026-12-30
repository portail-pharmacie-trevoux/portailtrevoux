import test from 'node:test';import assert from 'node:assert/strict';
import {applyLeaveDay,previewLeave,reviewLeave,cancelApprovedLeave,previewLeaveIntegration,integrateApprovedLeave,removeLeaveIntegration} from '../leave-planning.mjs';
import {minutesByKind} from '../public/schedule-model.js';import {validateLeave,leaveTypes,registerScheduleTools} from '../schedule-tools.mjs';
import express from 'express';import {once} from 'node:events';
const actor={id:9,name:'Administrateur',role:'admin'},week='2026-10-19';
const request={id:1,user_id:1,leave_type:'Congés payés',start_date:week,end_date:'2026-10-20',start_part:'full',end_part:'full',revision:1,status:'pending'};
const entry=day=>({userId:1,day,kind:'travail',slots:[['08:30','12:30'],['14:00','19:00']],postIds:[7,7],comments:['Matin','Après-midi'],mealTicket:true});
function fixture(){let state={request:structuredClone(request),weeks:{[week]:{week,revision:3,published_revision:3,draft:{['1:'+week]:entry(week),['1:2026-10-20']:entry('2026-10-20'),['2:'+week]:{userId:2,day:week,kind:'repos',slots:[]}},published:null,locked_days:{}}},changes:[],messages:[],deliveries:[],others:[]};state.weeks[week].published=structuredClone(state.weeks[week].draft);let backup,failDelivery=false;const query=async(sql,a=[])=>{
 if(sql==='BEGIN'){backup=structuredClone(state);return{rows:[]};}if(sql==='COMMIT'){backup=null;return{rows:[]};}if(sql==='ROLLBACK'){state=backup;backup=null;return{rows:[]};}
 if(sql.startsWith('SELECT *,start_date::text,end_date::text FROM leave_requests WHERE id='))return{rows:state.request.id===a[0]?[structuredClone(state.request)]:[]};
 if(sql.startsWith('SELECT *,start_date::text,end_date::text FROM leave_requests WHERE user_id='))return{rows:structuredClone(state.others)};
 if(sql.startsWith('SELECT id FROM users'))return{rows:[{id:a[0]}]};
 if(sql.startsWith('INSERT INTO schedule_weeks')){state.weeks[a[0]]??={week:a[0],revision:0,draft:{},published:null,locked_days:{}};return{rows:[]};}
 if(sql.startsWith('SELECT schedule_weeks.*,schedule_weeks.week::text AS week_key FROM schedule_weeks'))return{rows:a[0].filter(w=>state.weeks[w]).map(w=>({...structuredClone(state.weeks[w]),week_key:w}))};
 if(sql.startsWith('INSERT INTO leave_schedule_changes')){const [request_id,day,week,...json]=a;state.changes.push({request_id,day,week,...Object.fromEntries(['draft_before','draft_after','published_before','published_after'].map((k,i)=>[k,JSON.parse(json[i])]))});return{rows:[]};}
 if(sql.startsWith('SELECT leave_schedule_changes.*,leave_schedule_changes.day::text AS day_key,leave_schedule_changes.week::text AS week_key FROM leave_schedule_changes'))return{rows:structuredClone(state.changes).map(row=>({...row,day_key:row.day,week_key:row.week}))};
 if(sql.startsWith('UPDATE schedule_weeks')){const row=state.weeks[a[0]];row.draft=JSON.parse(a[1]);row.published=JSON.parse(a[2]);if(row.published_revision===row.revision)row.published_revision++;row.revision++;return{rows:[]};}
 if(sql.startsWith('UPDATE leave_requests SET status=$2')){Object.assign(state.request,{status:a[1],revision:state.request.revision+1,reviewed_by:a[3],review_note:a[2],planning_applied:a[5]});return{rows:[structuredClone(state.request)]};}
 if(sql.startsWith('UPDATE leave_requests SET planning_applied=')){state.request.planning_applied=sql.includes('planning_applied=TRUE');state.request.revision++;return{rows:[structuredClone(state.request)]};}
 if(sql.startsWith('DELETE FROM leave_schedule_changes')){state.changes=state.changes.filter(c=>c.request_id!==a[0]);return{rows:[]};}
 if(sql.startsWith("UPDATE leave_requests SET status='cancelled'")){state.request.status='cancelled';state.request.revision++;if(sql.includes('planning_applied=FALSE')){state.request.planning_applied=false;state.request.cancelled_by=a[2];}return{rows:[structuredClone(state.request)]};}
 if(sql.startsWith('INSERT INTO team_messages')){const id=state.messages.length+1;state.messages.push({id,text:a[2]});return{rows:[{id}]};}
 if(sql.startsWith('INSERT INTO team_message_recipients')){if(failDelivery)throw Error('Delivery failure');state.deliveries.push(a);return{rows:[]};}throw Error(sql);
 };return{db:{query,connect:async()=>({query,release(){}})},get state(){return state;},set failDelivery(value){failDelivery=value;}};}
test('Full and partial leave keep exact hours, posts outside leave and no invented hours',()=>{const full=applyLeaveDay({...entry(week),actualMinutes:540},request,week,'full');assert.equal(full.actualMinutes,undefined);assert.deepEqual(minutesByKind(full),{conge:540});assert.deepEqual(full.postIds,[null,null]);assert.equal(full.mealTicket,false);const half=applyLeaveDay(entry(week),request,week,'morning','13:30');assert.deepEqual(half.slotKinds,['conge','travail']);assert.equal(half.postIds[1],7);assert.equal(half.mealTicket,true);const split=applyLeaveDay({...entry(week),slots:[['09:00','18:00']],postIds:[7]},request,week,'morning','13:30');assert.deepEqual(split.slots,[['09:00','13:30'],['13:30','18:00']]);const empty=applyLeaveDay(null,request,week,'morning');assert.equal(empty.slots.length,0);assert.equal(empty.leavePart,'morning');assert.throws(()=>applyLeaveDay({kind:'maladie',slots:[]},request,week,'full'),e=>e.status===409);});
test('Approval is atomic, private, idempotent and cancellable with restoration of original shifts',async()=>{const f=fixture(),preview=await previewLeave(f.db,1,actor,'13:30'),body={revision:1,status:'approved',note:'Accord',weekRevisions:preview.weekRevisions};assert.equal(preview.days.length,2);await reviewLeave(f.db,1,body,actor);assert.equal(f.state.request.status,'approved');assert.equal(f.state.weeks[week].draft['1:'+week].kind,'conge');assert.deepEqual(f.state.weeks[week].draft['2:'+week],{userId:2,day:week,kind:'repos',slots:[]});assert.deepEqual(f.state.deliveries,[[1,1]]);await assert.rejects(()=>reviewLeave(f.db,1,body,actor),e=>e.status===409);assert.equal(f.state.messages.length,1);await cancelApprovedLeave(f.db,1,{revision:2},actor);assert.equal(f.state.request.status,'cancelled');assert.deepEqual(f.state.weeks[week].draft['1:'+week],entry(week));assert.deepEqual(f.state.weeks[week].published['1:'+week],entry(week));assert.equal(f.state.messages.length,2);});
test('Locks and stale previews block changes; notification failure rolls back planning and decision',async()=>{const f=fixture(),preview=await previewLeave(f.db,1,actor,'13:30');await assert.rejects(()=>reviewLeave(f.db,1,{revision:1,status:'approved',note:'',weekRevisions:{[week]:2}},actor),e=>e.status===409);assert.equal(f.state.request.status,'pending');f.state.weeks[week].locked_days[week]={};await assert.rejects(()=>previewLeave(f.db,1,actor,'13:30'),e=>e.status===409);delete f.state.weeks[week].locked_days[week];f.failDelivery=true;await assert.rejects(()=>reviewLeave(f.db,1,{revision:1,status:'approved',note:'',weekRevisions:preview.weekRevisions},actor));assert.equal(f.state.request.status,'pending');assert.deepEqual(f.state.weeks[week].draft['1:'+week],entry(week));assert.equal(f.state.messages.length,0);assert.equal(f.state.changes.length,0);});
test('Cancellation never overwrites later shift edits; allows cancellation after manual leave removal',async()=>{const f=fixture(),p=await previewLeave(f.db,1,actor,'13:30');await reviewLeave(f.db,1,{revision:1,status:'approved',note:'',weekRevisions:p.weekRevisions},actor);f.state.weeks[week].draft['1:'+week].comments[0]='Changement';await assert.rejects(()=>cancelApprovedLeave(f.db,1,{revision:2},actor),e=>e.status===409);assert.equal(f.state.request.status,'approved');const amended={...entry(week),slots:[['10:00','12:00']],postIds:[7],comments:['Nouveau planning']};f.state.weeks[week].draft['1:'+week]=amended;await cancelApprovedLeave(f.db,1,{revision:2},actor);assert.deepEqual(f.state.weeks[week].draft['1:'+week],amended);assert.equal(f.state.request.status,'cancelled');});
test('RTT removed; complete event/family catalogue accepted without automatic entitlement assumptions',()=>{assert.equal(leaveTypes.includes('RTT'),false);for(const type of ['Mariage du salarié','Congé pour enfant handicapé','Congé de deuil d’un enfant ou d’une personne de moins de 25 ans à charge','Journée défense et citoyenneté','Congé parental d’éducation'])assert.equal(validateLeave({leaveType:type,startDate:week,endDate:week,startPart:'full',endPart:'full',comment:''}).leaveType,type);assert.throws(()=>validateLeave({leaveType:'RTT',startDate:week,endDate:week,startPart:'full',endPart:'full',comment:''}));});

test('Cross-week leave commits and restores every affected week; approved overlaps are rejected',async()=>{const f=fixture();f.state.request.start_date='2026-10-18';f.state.request.end_date=week;const p=await previewLeave(f.db,1,actor,'13:30');assert.deepEqual(Object.keys(p.weekRevisions),['2026-10-12','2026-10-19']);await reviewLeave(f.db,1,{revision:1,status:'approved',note:'',weekRevisions:p.weekRevisions},actor);assert.equal(f.state.weeks['2026-10-12'].draft['1:2026-10-18'].kind,'conge');await cancelApprovedLeave(f.db,1,{revision:2},actor);assert.equal(f.state.weeks['2026-10-12'].draft['1:2026-10-18'],undefined);const other=fixture();other.state.others=[{...request,id:2,status:'approved'}];const preview=await previewLeave(other.db,1,actor,'13:30');await assert.rejects(()=>reviewLeave(other.db,1,{revision:1,status:'approved',note:'',weekRevisions:preview.weekRevisions},actor),e=>e.status===409);assert.equal(other.state.request.status,'pending');assert.equal(other.state.messages.length,0);});
test('An administrator can preview and approve their own leave, with audit, real planning changes and private notification',async()=>{
 const f=fixture(),self={id:1,name:'Admin fixture',role:'admin'};
 const preview=await previewLeave(f.db,1,self,'13:30');
 assert.equal(preview.days.length,2);
 const body={revision:1,status:'approved',note:'Validation personnelle',weekRevisions:preview.weekRevisions};
 await reviewLeave(f.db,1,body,self);
 assert.equal(f.state.request.status,'approved');assert.equal(f.state.request.reviewed_by,self.id);
 assert.equal(f.state.request.planning_applied,true);
 assert.equal(f.state.weeks[week].draft['1:'+week].kind,'conge');
 assert.equal(f.state.weeks[week].published['1:'+week].kind,'conge');
 assert.deepEqual(f.state.deliveries,[[1,self.id]]);
 await assert.rejects(()=>reviewLeave(f.db,1,body,self),e=>e.status===409);
});
test('Non-admin cannot preview or approve their own leave even through direct service calls',async()=>{
 const f=fixture(),self={id:1,name:'Employee fixture',role:'employee'};
 await assert.rejects(()=>previewLeave(f.db,1,self,'13:30'),e=>e.status===403);
 await assert.rejects(()=>reviewLeave(f.db,1,{revision:1,status:'approved',note:'',weekRevisions:{[week]:3}},self),e=>e.status===403);
 assert.equal(f.state.request.status,'pending');assert.equal(f.state.messages.length,0);
});

const split={separatePlanning:true};
const approve=(f,user=actor)=>reviewLeave(f.db,1,{revision:f.state.request.revision,status:'approved',note:''},user,split);
const integrate=async f=>{const p=await previewLeaveIntegration(f.db,1,actor);return integrateApprovedLeave(f.db,1,{revision:p.revision,weekRevisions:p.weekRevisions},actor);};
const remove=f=>removeLeaveIntegration(f.db,1,{revision:f.state.request.revision},actor);
test('Scalingo: validation alone sends private confirmation, integration and withdrawal preserve approval and original shifts',async()=>{
 const f=fixture(),original=structuredClone(f.state.weeks[week]);
 await assert.rejects(()=>previewLeaveIntegration(f.db,1,actor),e=>e.status===409);
 await approve(f,{...actor,id:1});
 assert.equal(f.state.request.status,'approved');assert.equal(f.state.request.planning_applied,false);
 assert.deepEqual(f.state.weeks[week],original);assert.deepEqual(f.state.deliveries,[[1,1]]);
 assert.match(f.state.messages[0].text,/validée/);assert.doesNotMatch(f.state.messages[0].text,/planning.*mis à jour/);
 await integrate(f);
 assert.equal(f.state.request.planning_applied,true);assert.equal(f.state.weeks[week].draft['1:'+week].kind,'conge');
 assert.deepEqual(f.state.weeks[week].draft['1:'+week].slots,original.draft['1:'+week].slots);
 assert.deepEqual(f.state.weeks[week].draft['2:'+week],original.draft['2:'+week]);
 assert.equal(f.state.messages.length,1);assert.equal(f.state.changes.length,2);
 await assert.rejects(()=>integrate(f),e=>e.status===409);
 await remove(f);
 assert.equal(f.state.request.planning_applied,false);assert.equal(f.state.request.status,'approved');
 assert.deepEqual(f.state.weeks[week].draft,original.draft);assert.deepEqual(f.state.weeks[week].published,original.published);
 assert.equal(f.state.changes.length,0);assert.equal(f.state.messages.length,1);
 await integrate(f);await remove(f);assert.equal(f.state.request.status,'approved');
});
test('Scalingo: missing base weeks are blocked, empty days are not filled and draft-only weeks stay unpublished',async()=>{
 const f=fixture();f.state.request.end_date='2026-10-26';
 await approve(f);assert.equal(f.state.request.status,'approved');
 await assert.rejects(()=>previewLeaveIntegration(f.db,1,actor),e=>e.status===409&&e.message.includes('Renseignez'));
 assert.equal(Object.keys(f.state.weeks).length,1);assert.equal(f.state.changes.length,0);
 const g=fixture();g.state.request.end_date='2026-10-25';g.state.weeks[week].published=null;g.state.weeks[week].published_revision=null;
 delete g.state.weeks[week].draft['1:2026-10-20'];
 const original=structuredClone(g.state.weeks[week].draft);
 await approve(g);await integrate(g);
 assert.equal(g.state.weeks[week].published,null);assert.equal(g.state.weeks[week].draft['1:2026-10-20'],undefined);
 assert.equal(g.state.weeks[week].draft['1:2026-10-25'],undefined);assert.equal(g.state.changes.length,1);
 await remove(g);assert.deepEqual(g.state.weeks[week].draft,original);assert.equal(g.state.weeks[week].published,null);
});
test('Scalingo: refusal transmits the actual comment without touching the schedule',async()=>{
 const f=fixture(),original=structuredClone(f.state.weeks);
 const note='Motif précis de refus.';
 await reviewLeave(f.db,1,{revision:1,status:'refused',note},actor,split);
 assert.equal(f.state.request.status,'refused');assert.equal(f.state.request.review_note,note);
 assert.equal(f.state.request.planning_applied,false);assert.deepEqual(f.state.weeks,original);
 assert.match(f.state.messages[0].text,/Motif : Motif précis de refus\./);assert.deepEqual(f.state.deliveries,[[1,1]]);
});
test('Scalingo: stale versions, locked days, later edits, non-admins and notification failures are guarded',async()=>{
 const f=fixture(),original=structuredClone(f.state.weeks);
 f.failDelivery=true;await assert.rejects(()=>approve(f));assert.equal(f.state.request.status,'pending');assert.deepEqual(f.state.weeks,original);
 f.failDelivery=false;await approve(f);
 const preview=await previewLeaveIntegration(f.db,1,actor);
 await assert.rejects(()=>integrateApprovedLeave(f.db,1,{revision:preview.revision,weekRevisions:{[week]:2}},actor),e=>e.status===409);
 await assert.rejects(()=>integrateApprovedLeave(f.db,1,{revision:preview.revision,weekRevisions:preview.weekRevisions},{role:'employee'}),e=>e.status===403);
 f.state.weeks[week].locked_days[week]={};await assert.rejects(()=>integrate(f),e=>e.status===409);delete f.state.weeks[week].locked_days[week];
 await integrate(f);f.state.weeks[week].draft['1:'+week].comments[0]='Modification ultérieure';
 const latest=structuredClone(f.state.weeks);
 await assert.rejects(()=>remove(f),e=>e.status===409);assert.deepEqual(f.state.weeks,latest);
 assert.equal(f.state.request.planning_applied,true);
});
test('Scalingo: publication of an already integrated draft does not lose its original shifts on withdrawal',async()=>{
 const f=fixture();f.state.weeks[week].published=null;f.state.weeks[week].published_revision=null;
 const original=structuredClone(f.state.weeks[week].draft);
 await approve(f);await integrate(f);
 f.state.weeks[week].published=structuredClone(f.state.weeks[week].draft);
 f.state.weeks[week].published_revision=f.state.weeks[week].revision;
 await remove(f);assert.deepEqual(f.state.weeks[week].draft,original);assert.deepEqual(f.state.weeks[week].published,original);
});
test('Scalingo: new HTTP routes guard administration and CSRF, then execute the two-stage workflow',async t=>{
 const f=fixture(),app=express();app.use(express.json());
 let currentActor={...actor,id:1};
 const fail=(status,message)=>Object.assign(Error(message),{status});
 const pass=(req,res,next)=>next();
 registerScheduleTools({app,db:f.db,auth:(req,res,next)=>{req.auth=currentActor;next();},ready:pass,admin:(req,res,next)=>req.auth.role==='admin'?next():next(fail(403,'Admin')),csrf:(req,res,next)=>req.headers['x-csrf-token']==='fixture'?next():next(fail(403,'CSRF')),canAccess:()=>true,fail,separateLeavePlanning:true});
 app.use((error,req,res,next)=>res.status(error.status||500).json({error:error.message}));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});
 const request=(suffix,body,csrf='fixture')=>fetch('http://127.0.0.1:'+server.address().port+'/api/leave-requests/1/'+suffix,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},...(body?{body:JSON.stringify(body)}:{})});
 currentActor.role='employee';
 for(const [suffix,body] of [['review',{revision:1,status:'approved',note:''}],['integration-preview',null],['integrate',{revision:1}],['remove-integration',{revision:1}]])assert.equal((await request(suffix,body)).status,403);
 currentActor.role='admin';
 assert.equal((await request('review',{revision:1,status:'refused',note:'x'.repeat(401)})).status,400);
 assert.equal((await request('review',{revision:1,status:'approved',note:''},'wrong')).status,403);
 const decision=await request('review',{revision:1,status:'approved',note:''});assert.equal(decision.status,200);assert.equal(f.state.request.planning_applied,false);
 const p=await (await request('integration-preview')).json();
 assert.equal((await request('integrate',{revision:p.revision,weekRevisions:p.weekRevisions},'wrong')).status,403);
 assert.equal((await request('integrate',{revision:p.revision,weekRevisions:p.weekRevisions})).status,200);
 assert.equal(f.state.request.planning_applied,true);
 assert.equal((await request('remove-integration',{revision:f.state.request.revision},'wrong')).status,403);
 assert.equal((await request('remove-integration',{revision:f.state.request.revision})).status,200);
 assert.equal(f.state.request.planning_applied,false);assert.equal(f.state.request.status,'approved');
});
test('Scalingo: cancellation restores integrated slots, closes the leave and notifies the applicant atomically',async()=>{
 const f=fixture(),original=structuredClone(f.state.weeks[week].draft);
 await approve(f);await integrate(f);
 f.failDelivery=true;
 await assert.rejects(()=>removeLeaveIntegration(f.db,1,{revision:f.state.request.revision},actor,{cancelRequest:true}));
 assert.equal(f.state.request.status,'approved');assert.equal(f.state.request.planning_applied,true);
 assert.equal(f.state.weeks[week].draft['1:'+week].kind,'conge');
 f.failDelivery=false;
 await removeLeaveIntegration(f.db,1,{revision:f.state.request.revision},actor,{cancelRequest:true});
 assert.equal(f.state.request.status,'cancelled');assert.equal(f.state.request.planning_applied,false);
 assert.equal(f.state.request.cancelled_by,actor.id);
 assert.deepEqual(f.state.weeks[week].draft,original);assert.deepEqual(f.state.weeks[week].published,original);
 assert.equal(f.state.changes.length,0);assert.equal(f.state.messages.length,2);
 assert.match(f.state.messages[1].text,/annulée/);assert.deepEqual(f.state.deliveries,[[1,1],[2,1]]);
});
test('Scalingo: a validated request returned from application can be cancelled without further schedule edits',async()=>{
 const f=fixture();await approve(f);await integrate(f);await remove(f);
 const original=structuredClone(f.state.weeks);
 await removeLeaveIntegration(f.db,1,{revision:f.state.request.revision},actor,{cancelRequest:true});
 assert.equal(f.state.request.status,'cancelled');assert.equal(f.state.request.planning_applied,false);
 assert.deepEqual(f.state.weeks,original);assert.equal(f.state.messages.length,2);
});
