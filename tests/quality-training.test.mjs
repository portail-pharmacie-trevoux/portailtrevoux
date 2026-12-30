import test from 'node:test';import assert from 'node:assert/strict';import express from 'express';import {isTrainingProfession,parseTrainingAttestation,trainingOverview,registerQualityTraining} from '../quality-training.mjs';
const doc=(title,day,kind='de formation',owner_id=1)=>({title:`Attestation ${kind} — ${title} — ${day}`,owner_id});
test('Training dates are validated; classic and DPC count once in a quarter with classic completion date',()=>{
 assert.equal(parseTrainingAttestation(doc('Test','31/02/2026')),null);assert.equal(parseTrainingAttestation({title:'Contrat'}),null);
 const data=trainingOverview([{id:1,name:'A'},{id:2,name:'B'}],[doc('Antibiotiques','29/03/2026'),doc('antibiotiques.','31/03/2026','DPC'),doc('Contraception','26/05/2026'),doc('Contraception','31/05/2026','DPC'),doc('Ancien','31/12/2025'),doc('Futur','25/12/2026'),{title:'Attestation non datée',owner_id:1}],2026,'2026-10-22');
 assert.deepEqual(data.people[0].quarters.map(q=>q.status),['done','done','missed','pending']);assert.equal(data.people[0].courses.length,2);assert.equal(data.people[0].months[2][0].date,'2026-03-29');assert.deepEqual(data.people[0].months[2][0].kinds,['Classique','DPC']);assert.equal(data.unrecognized,1);assert.equal(data.people[1].courses.length,0);
 const early=trainingOverview([{id:1,name:'A'}],[],2026,'2026-02-01');assert.deepEqual(early.people[0].quarters.map(q=>q.status),['pending','future','future','future']);
});
test('Training endpoint guards quality access and keeps non-admins limited to their own personal document metadata',async t=>{
 let actor={id:1,role:'employee'},allowed=true;const calls=[],db={query:async(sql,args)=>{calls.push({sql,args});return {rows:sql.startsWith('SELECT id,name')?[{id:1,name:'A',job:'Pharmacien (cienne)'},{id:2,name:'Autre',job:'Secrétaire de direction'}]:[doc('Test','01/01/2026')]};}};const app=express(),fail=(status,message)=>Object.assign(Error(message),{status});const auth=(req,res,next)=>{req.auth=actor;next();};registerQualityTraining({app,db,auth,ready:(req,res,next)=>next(),viewUniverse:()=>((req,res,next)=>allowed?next():next(fail(403,'Interdit'))),fail,now:()=>new Date('2026-10-22T10:00:00Z')});app.use((e,req,res,next)=>res.status(e.status||500).json({error:e.message}));const server=app.listen(0);t.after(()=>server.close());const base='http://127.0.0.1:'+server.address().port;
 assert.equal((await fetch(base+'/api/quality/training?year=2024')).status,400);assert.equal((await fetch(base+'/api/quality/training?year=2027')).status,400);const result=await (await fetch(base+'/api/quality/training')).json();assert.equal(result.isAdmin,false);assert.deepEqual(calls[0].args,[false,1]);assert.match(calls[0].sql,/active=TRUE/);assert.deepEqual(calls[1].args,[[1]]);assert.match(calls[1].sql,/scope='personal'/);assert.doesNotMatch(calls[1].sql,/file_content/);actor={id:1,role:'admin'};await fetch(base+'/api/quality/training');assert.equal(calls[2].args[0],true);assert.equal((await (await fetch(base+'/api/quality/training?year=2025')).json()).year,2025);allowed=false;assert.equal((await fetch(base+'/api/quality/training')).status,403);
});

test('Training follow-up only includes pharmacists and pharmacy preparers from the employee function',()=>{for(const job of ['Pharmacien','Pharmacienne','Pharmacien (cienne)','Pharmacien adjoint','Préparateur(trice)','Préparateur','Préparatrice','Préparateur en pharmacie'])assert.equal(isTrainingProfession(job),true,job);for(const job of ['',null,'Rayonniste','Secrétaire de direction','Autres','Étudiant','Préparateur de commandes'])assert.equal(isTrainingProfession(job),false,String(job));});

test('Training overview supports 2025 with the same quarterly deduplication and year isolation',()=>{const result=trainingOverview([{id:1,name:'A'}],[doc('Formation 2025','06/03/2025'),doc('Formation 2025','31/03/2025','DPC'),doc('Autre formation','03/07/2025'),doc('Formation 2026','10/01/2026')],2025,'2026-10-22');assert.equal(result.year,2025);assert.equal(result.people[0].courses.length,2);assert.deepEqual(result.people[0].quarters.map(q=>q.status),['done','missed','done','missed']);});

test('Scalingo production: training remains available on old, partial and complete RH schemas, with active-roster and own-document isolation',async t=>{
 const {createScalingoProductionApp}=await import('../scripts/scalingo-production-profile.mjs');
 const email='owner@example.invalid',universe="Outils d'aide à la démarche qualité";
 const admin={id:1,name:'Admin fixture',job:'Pharmacien',email,role:'admin',active:true,must_change:false,csrf:'test-csrf'};
 const employee={id:2,name:'Employee fixture',job:'Préparatrice',email:'employee@example.invalid',directory_key:'scalingo-new-directory:fixture',role:'employee',active:true,must_change:false,csrf:'test-csrf',rights:[universe],edit_rights:[],permissions_configured:true};
 const env={APP_URL:'https://www.portailplus-officine.fr',APP_SECRET:'test-secret-fixture-'.repeat(3),SCALINGO_MENU_ONLY:'true',SCALINGO_INITIAL_ACCESS_EMAIL:email};
 const metadata=(table,names)=>names.map(column_name=>({table_name:table,column_name,data_type:column_name==='training_date'?'date':'text'}));
 const full=[...metadata('hr_documents',['training_title','training_date','training_kind','training_verified_by','training_verified_at']),...metadata('training_attestation_imports',['id','owner_id','added_by','file_name','file_type','file_content','file_hash','proposal','expires_at']),...metadata('training_attestation_reads',['user_id','requested_at'])];
 let actor=admin,columns=[],race=false,failQuery=false;
 const calls=[];
 const docs=[doc('Cours classique','07/03/2025','de formation',1),doc('Cours personnel','08/04/2025','DPC',2)];
 const db={async connect(){return {async query(sql){if(sql.includes('current_database()'))return {rows:[{name:'portailplus_7495',tls:true}]};if(sql.includes('FROM users'))return {rows:[admin]};return {rows:[]};},release(){}}},async query(sql,args=[]){
  if(sql.includes('JOIN users u ON u.id=s.user_id'))return{rows:[actor]};
  calls.push({sql,args});
  if(sql.startsWith('SELECT id,name,job FROM users')){
   assert.match(sql,/active=TRUE AND \(directory_key LIKE/);assert.match(sql,/role='admin' AND email=\$3/);
   assert.match(sql,/AND \(\$1::boolean OR id=\$2\)/);assert.equal(args[2],email);
   return{rows:actor.role==='admin'?[admin,employee]:[employee]};
  }
  if(sql.includes('information_schema.columns'))return{rows:columns};
  if(sql.startsWith('SELECT owner_id,title')){
   assert.match(sql,/scope='personal'/);assert.match(sql,/owner_id=ANY\(\$1::int\[\]\)/);
   assert.doesNotMatch(sql,/file_content/);
   if(failQuery)throw Object.assign(Error('Database unavailable'),{code:'08006'});
   if(race&&sql.includes(' AS training_date')){race=false;throw Object.assign(Error('Missing optional column'),{code:'42703'});}
   if(!columns.some(c=>c.column_name==='training_date')){assert.doesNotMatch(sql,/to_char\(training_date|training_date IS NOT NULL/);}
   if(columns.some(c=>c.column_name==='training_date'&&c.data_type==='text'))assert.match(sql,/training_date::text AS training_date/);
   const visible=docs.filter(d=>args[0].includes(d.owner_id));
   if(columns===full&&sql.includes('to_char'))visible.push({owner_id:1,title:'Nom non formaté',training_title:'Cours structuré',training_date:'2025-08-06',training_kind:'Classique'});
   return{rows:visible.filter(d=>args[0].includes(d.owner_id))};
  }
  throw Error('Unexpected query '+sql);
 }};
 const {app}=await createScalingoProductionApp(db,env);const server=app.listen(0,'127.0.0.1');t.after(()=>server.close());await new Promise(r=>server.once('listening',r));
 const endpoint='http://127.0.0.1:'+server.address().port+'/api/quality/training?year=2025',headers={cookie:'trevoux_session='+'a'.repeat(43)};
 const get=async()=>{const r=await fetch(endpoint,{headers});assert.equal(r.status,200,await r.clone().text());assert.equal(r.headers.get('cache-control'),'no-store');return r.json();};
 assert.equal((await fetch(endpoint)).status,401);
 let result=await get();
 assert.equal(result.metadataMode,'titles');assert.equal(result.importAvailable,false);assert.equal(result.people.length,2);
 assert.equal(result.people[0].quarters[0].count,1);assert.equal(result.people[1].quarters[1].count,1);assert.deepEqual(calls.at(-1).args,[[1,2]]);
 columns=[...metadata('hr_documents',['training_title']),{table_name:'hr_documents',column_name:'training_date',data_type:'text'}];
 result=await get();assert.equal(result.metadataMode,'titles');assert.equal(result.importAvailable,false);assert.equal(result.people[0].courses.length,1);
 columns=full;result=await get();assert.equal(result.metadataMode,'structured');assert.equal(result.importAvailable,true);
 assert.equal(result.people[0].quarters[2].count,1);assert.equal(result.people[0].courses.length,2);
 columns=full.filter(c=>c.table_name!=='training_attestation_reads');result=await get();assert.equal(result.metadataMode,'structured');assert.equal(result.importAvailable,false);
 columns=full;race=true;result=await get();assert.equal(result.metadataMode,'titles');assert.equal(result.importAvailable,false);assert.ok(result.people[0].courses.some(c=>c.title==='Cours classique'));
 actor=employee;columns=[];result=await get();assert.deepEqual(result.people.map(p=>p.id),[2]);assert.deepEqual(result.importOwners.map(p=>p.id),[2]);assert.deepEqual(calls.at(-1).args,[[2]]);
 failQuery=true;assert.equal((await fetch(endpoint,{headers})).status,500);
 assert.ok(calls.every(c=>c.sql.startsWith('SELECT')),'Read must not update staff, HR or schema');
});
