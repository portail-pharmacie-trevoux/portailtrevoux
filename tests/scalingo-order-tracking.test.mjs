import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {registerOrderPlanning,validateOrderPlan} from '../order-planning.mjs';
import {registerOrderMFA,orderIdleMs} from '../order-mfa.mjs';
import {encrypt,decrypt,canAccess,canModify} from '../security.mjs';

test('Scalingo : suivi collaborateur après Ente, sans accès aux modifications du registre',async t=>{
 const secret='test-secret-for-order-tracking-local-only';
 const universe="Outils d'aide aux commandes",fail=(status,message)=>Object.assign(Error(message),{status});
 const initial=validateOrderPlan({lastName:'Exemple',firstName:'Test',mode:'grossiste',frequency:28,nextOrder:'2027-01-03',treatment:'Traitement test',comments:'Note fictive'},fail);
 let row={id:1,revision:1,content:encrypt(initial,secret)},user={id:7,session_id:'test-session',role:'employee',first_name:'Camille',last_name:'Exemple',rights:[universe],edit_rights:[],permissions_configured:true},now=Date.parse('2027-01-04T09:00:00Z'),unlockedAt=null;
 const db={query:async(sql,args=[])=>{
  if(sql.startsWith('UPDATE sessions s SET order_mfa_at=')){
   if(unlockedAt===null||args[0]!==user?.session_id||args[1]!==user?.id||now-unlockedAt>=orderIdleMs)return {rows:[]};
   unlockedAt=now;return {rows:[{id:args[0]}]};
  }
  if(sql.startsWith('SELECT s.service'))return {rows:[]};
  if(sql.startsWith('INSERT INTO order_planning')){assert.equal(args[1],user.id);row={id:2,revision:1,content:args[0]};return {rows:[row]};}
  if(sql.startsWith('SELECT id,revision,content'))return {rows:row?[row]:[]};
  if(sql.startsWith('DELETE FROM order_planning')){if(!row||args[1]!==row.revision)return {rows:[]};row=null;return {rows:[{id:1}]};}
  if(sql.startsWith('UPDATE order_planning')){
   assert.equal(args[2],user.id);
   if(args[3]!==row.revision)return {rows:[]};
   row={...row,revision:row.revision+1,content:args[1]};return {rows:[row]};
  }
  throw Error(sql);
 }};
 const app=express();app.use(express.json());
 const auth=(req,res,next)=>{if(!user)return next(fail(401,'Connexion'));req.auth=user;next();};
 const ready=(req,res,next)=>next(),csrf=(req,res,next)=>req.headers['x-csrf-token']==='valid'?next():next(fail(403,'CSRF'));
 const viewUniverse=k=>(req,res,next)=>canAccess(req.auth,k)?next():next(fail(403,'Accès'));
 const editUniverse=k=>(req,res,next)=>canModify(req.auth,k)?next():next(fail(403,'Modification'));
 const mfa=registerOrderMFA({app,db,auth,ready,csrf,viewUniverse,fail,secret,now:()=>now});
 app.use('/api/order-planning',auth,ready,viewUniverse(universe),mfa.guard);
 registerOrderPlanning({app,db,auth,ready,csrf,viewUniverse,editUniverse,fail,secret,allowTeamOrderTracking:true,now:()=>new Date(now)});
 app.use((e,req,res,next)=>res.status(e.status||500).json({error:e.message,code:e.code}));
 const server=app.listen(0);t.after(()=>server.close());const url='http://127.0.0.1:'+server.address().port+'/api/order-planning';
 const write=(method,path,body,token='valid')=>fetch(url+path,{method,headers:{'content-type':'application/json','x-csrf-token':token},body:JSON.stringify(body)});
 const schedule=(revision,nextOrder,extra={},token='valid')=>write('PUT','/1/schedule',{revision,nextOrder,...extra},token);
 const check=(kind,enabled,revision,cycle='current')=>write('POST','/1/'+kind,{enabled,revision,cycle});
 let r=await schedule(1,'2027-01-06');assert.equal(r.status,403);assert.equal((await r.json()).code,'MFA_REQUIRED');
 for(const kind of ['confirmation','delivery'])assert.equal((await check(kind,true,1)).status,403);
 assert.equal((await write('PUT','/1/schedule',{revision:1,mode:'direct labo'})).status,403);
 assert.equal(row.revision,1);
 unlockedAt=now; // Model the database session immediately after a valid personal Ente challenge.
 assert.deepEqual(await (await fetch(url+'/options')).json(),{canManage:false,canTrack:true,canCreate:false,canEditDetails:false});
 assert.equal((await schedule(1,'2027-01-06',{},'bad')).status,403);
 assert.equal((await schedule(1,'2027-02-30')).status,400);
 assert.equal((await schedule(1,'2027-01-06',{treatment:'Forbidden'})).status,403);
 assert.equal((await write('PUT','/1/schedule',{revision:1,mode:'invalide'})).status,400);
 assert.equal((await write('PUT','/1/schedule',{revision:1,mode:'direct labo',lastName:'Forbidden'})).status,403);
 assert.equal((await write('PUT','/1/schedule',{revision:1,mode:'direct labo'},'bad')).status,403);
 for(const [method,path,body] of [['PUT','/1',{...initial,revision:1}],['POST','',initial],['POST','/import',initial],['POST','/1/suspension',{enabled:true,revision:1}],['DELETE','/1',{revision:1}]])assert.equal((await write(method,path,body)).status,403);
 assert.equal((await fetch(url+'/export.xlsx')).status,403);
 r=await schedule(1,'2027-01-06',{mode:'direct labo'});assert.equal(r.status,200);let updated=await r.json();assert.equal(updated.nextOrder,'2027-01-06');assert.equal(updated.mode,'direct labo');
 assert.equal((await schedule(1,'2027-01-07')).status,409);
 r=await check('confirmation',true,2);assert.equal(r.status,200);let record=await r.json();assert.equal(record.confirmation.initials,'CE');assert.equal(record.confirmation.date,'2027-01-04');assert.equal(record.nextOrder,'2027-01-06');
 r=await check('delivery',true,3);assert.equal(r.status,200);record=await r.json();assert.equal(record.previousCycle.delivery.initials,'CE');assert.equal(record.previousCycle.confirmation.initials,'CE');assert.equal(record.confirmation,undefined);assert.equal(record.delivery,undefined);assert.equal(record.nextOrder,'2027-02-01');
 r=await schedule(4,'2027-02-03',{mode:'prep rosiers'});assert.equal(r.status,200);record=await r.json();assert.equal(record.nextOrder,'2027-02-03');assert.equal(record.previousCycle.delivery.date,'2027-01-04');assert.equal(record.frequency,28);assert.equal(record.mode,'prep rosiers');
 assert.equal((await (await fetch(url)).json())[0].nextOrder,'2027-02-03');
 r=await schedule(5,'');assert.equal(r.status,200);assert.equal((await r.json()).nextOrder,'2027-02-01');
 r=await schedule(6,'2027-02-03');assert.equal(r.status,200);
 r=await check('delivery',false,7,'previous');assert.equal(r.status,200);record=await r.json();assert.equal(record.previousCycle.delivery,undefined);assert.equal(record.nextOrder,'2027-02-03');
 r=await check('confirmation',false,8,'previous');assert.equal(r.status,200);assert.equal((await r.json()).previousCycle.confirmation,undefined);
 assert.equal(decrypt(row.content,secret).treatment,initial.treatment);assert.equal(decrypt(row.content,secret).comments,initial.comments);assert.equal(decrypt(row.content,secret).frequency,initial.frequency);assert.equal(decrypt(row.content,secret).mode,'prep rosiers');
 const allowed={...user};user={...user,rights:[]};assert.equal((await schedule(9,'2027-01-08')).status,403);assert.equal((await write('PUT','/1/schedule',{revision:9,mode:'grossiste'})).status,403);user=null;assert.equal((await check('confirmation',true,9)).status,401);user=allowed;now+=orderIdleMs;
 r=await schedule(9,'2027-01-08');assert.equal(r.status,403);assert.equal((await r.json()).code,'MFA_REQUIRED');assert.equal(row.revision,9);
 assert.equal((await write('PUT','/1/schedule',{revision:9,mode:'grossiste'})).status,403);
 user={...allowed,edit_rights:[universe]};unlockedAt=now;
 r=await check('suspension',true,9);assert.equal(r.status,200);assert.equal((await r.json()).suspended,true);
 r=await check('suspension',false,10);assert.equal(r.status,200);assert.equal((await r.json()).suspended,false);
 r=await write('DELETE','/1',{revision:11});assert.equal(r.status,200);assert.equal(row,null);
 const editorOptions=await (await fetch(url+'/options')).json();assert.equal(editorOptions.canCreate,true);assert.equal(editorOptions.canEditDetails,true);
 assert.equal((await write('POST','',initial,'bad')).status,403);
 r=await write('POST','',initial);assert.equal(r.status,201);const created=await r.json();assert.equal(created.id,2);assert.equal(created.lastName,initial.lastName);assert.equal(created.nextOrder,initial.nextOrder);assert.equal(decrypt(row.content,secret).treatment,initial.treatment);
 user=allowed;
 r=await write('PUT','/2/schedule',{revision:1,mode:'prep rosiers'});assert.equal(r.status,200);const changed=await r.json();assert.equal(changed.mode,'prep rosiers');assert.equal(changed.nextOrder,created.nextOrder);assert.equal(changed.treatment,created.treatment);assert.equal(changed.frequency,created.frequency);
 assert.equal((await write('PUT','/2/schedule',{revision:1,mode:'grossiste'})).status,409);
 // A consultation-only collaborator cannot edit patient details even after MFA.
 for(const field of ['lastName','firstName','treatment','comments'])assert.equal((await write('PUT','/2/schedule',{revision:2,[field]:'Fictif'})).status,403);
 assert.equal(row.revision,2);
 // Finish a cycle and set a manual upcoming date; record editing must preserve both.
 assert.equal((await write('POST','/2/confirmation',{enabled:true,revision:2,cycle:'current'})).status,200);
 assert.equal((await write('POST','/2/delivery',{enabled:true,revision:3,cycle:'current'})).status,200);
 r=await write('PUT','/2/schedule',{revision:4,nextOrder:'2027-02-05'});assert.equal(r.status,200);const beforeEdit=await r.json();
 user={...allowed,edit_rights:[universe]};
 for(const invalid of [{lastName:' '},{firstName:'x'.repeat(101)},{treatment:[]},{comments:'x'.repeat(4001)},{previousCycle:null},{frequency:3}])assert.equal((await write('PUT','/2/schedule',{revision:5,...invalid})).status,400);
 assert.equal((await write('PUT','/2/schedule',{revision:5,lastName:'Fictif'},'bad')).status,403);
 assert.equal(row.revision,5);
 r=await write('PUT','/2/schedule',{revision:5,lastName:' Correction ',firstName:'Prénom fictif',treatment:'Traitement corrigé',comments:'Note corrigée'});assert.equal(r.status,200);const edited=await r.json();assert.equal(edited.lastName,'Correction');assert.equal(edited.firstName,'Prénom fictif');assert.equal(edited.treatment,'Traitement corrigé');assert.equal(edited.comments,'Note corrigée');assert.equal(edited.nextOrder,beforeEdit.nextOrder);assert.equal(edited.frequency,beforeEdit.frequency);assert.equal(edited.mode,beforeEdit.mode);assert.deepEqual(edited.previousCycle,beforeEdit.previousCycle);assert.equal(edited.manualNextOrder,beforeEdit.manualNextOrder);assert.equal(decrypt(row.content,secret).lastName,'Correction');
 assert.equal((await write('PUT','/2/schedule',{revision:5,comments:'Périmé'})).status,409);
 // Administrators retain edit rights and can save mixed changes in one revision.
 user={...allowed,role:'admin'};r=await write('PUT','/2/schedule',{revision:6,comments:'',mode:'direct labo',nextOrder:'2027-02-06'});assert.equal(r.status,200);const mixed=await r.json();assert.equal(mixed.comments,'');assert.equal(mixed.mode,'direct labo');assert.equal(mixed.nextOrder,'2027-02-06');assert.deepEqual(mixed.previousCycle,beforeEdit.previousCycle);assert.equal(mixed.treatment,edited.treatment);
 // The one-off Render migration is retired, while ordinary Excel tools remain available.
 const adminOptions=await (await fetch(url+'/options')).json();assert.equal(adminOptions.canManage,true);assert.equal(Object.hasOwn(adminOptions,'calendarTransfer'),false);
 const beforeRetired=structuredClone(row);
 for(const action of ['preview','apply'])assert.equal((await write('POST','/calendar-transfer/'+action,{})).status,404);
 assert.deepEqual(row,beforeRetired);
 assert.equal((await fetch(url+'/export.xlsx')).status,200);
 now+=orderIdleMs; r=await write('PUT','/2/schedule',{revision:7,comments:'Pas de session'});assert.equal(r.status,403);assert.equal((await r.json()).code,'MFA_REQUIRED');assert.equal(row.revision,7);
});
