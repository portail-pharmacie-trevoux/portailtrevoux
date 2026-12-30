import test from 'node:test';
import assert from 'node:assert/strict';
import {createScalingoProductionApp} from '../scripts/scalingo-production-profile.mjs';
import {scalingoActiveDirectoryWhere} from '../collaborateurs.mjs';
import {qualityErrorResponsibleOptions} from '../public/quality-errors.js';
import {errorTypes} from '../public/quality-error-types.js';

test('Scalingo: shared roster requires an active profile in the current directory and excludes the test account',()=>{
 const sql=scalingoActiveDirectoryWhere(11,'u');
 assert.match(sql,/^u\.active=TRUE AND \(u\.directory_key LIKE 'scalingo-new-directory:%' OR \(u\.role='admin' AND u\.email=\$11\)/);
 assert.match(sql,/lower\(btrim\(u\.first_name\)\)/);
 assert.match(sql,/COALESCE\(lower\(btrim\(u\.email\)\),''\)<>'admin-test@portailplus.invalid'$/);
 assert.doesNotMatch(scalingoActiveDirectoryWhere(1),/u\./);
});

test('Scalingo production errors: active roster only; no new legacy assignments, keep recorded historical identity',async t=>{
 const email='owner@example.invalid',user={id:1,name:'Admin fixture',email,role:'admin',active:true,must_change:false,csrf:'test-csrf'};
 const env={APP_URL:'https://www.portailplus-officine.fr',APP_SECRET:'test-secret-fixture-'.repeat(3),SCALINGO_MENU_ONLY:'true',SCALINGO_INITIAL_ACCESS_EMAIL:email};
 const people=[{id:1,name:user.name,active:true},{id:2,name:'Collaborateur fixture',active:true},{id:6,name:'Sans connexion fixture',active:true}];
 const historical={id:900,responsible_id:3,responsible_name:'Ancien responsable fixture',revision:1,details:'Test sans données patient'};
 const active=id=>people.some(p=>p.id===id);
 let creates=0,updates=0;
 const db={async connect(){return {async query(sql){if(sql.includes('current_database()'))return {rows:[{name:'portailplus_7495',tls:true}]};if(sql.includes('FROM users'))return {rows:[user]};return {rows:[]};},release(){}}},async query(sql,args=[]){
  if(sql.includes('JOIN users u ON u.id=s.user_id'))return{rows:[user]};
  if(sql.startsWith('SELECT e.*'))return{rows:[historical]};
  if(sql.startsWith('SELECT id,name,active FROM users')){
   assert.ok(sql.includes(scalingoActiveDirectoryWhere(1,sql.includes('users u')?'u':'')));assert.deepEqual(args,[email]);return{rows:people};
  }
  if(sql.startsWith('INSERT INTO quality_errors')){
   assert.ok(sql.includes(scalingoActiveDirectoryWhere(10,'u')));assert.equal(args[9],email);
   if(!active(args[3]))return{rows:[]};creates++;return{rows:[{id:901,responsible_id:args[3]}]};
  }
  if(sql.startsWith('UPDATE quality_errors e SET')){
   assert.ok(sql.includes(scalingoActiveDirectoryWhere(11,'u')));assert.match(sql,/u\.id=e\.responsible_id OR/);assert.match(sql,/CASE WHEN e\.responsible_id=u\.id THEN e\.responsible_name ELSE u\.name END/);assert.equal(args[10],email);
   if(args[3]!==historical.responsible_id&&!active(args[3]))return{rows:[]};updates++;return{rows:[{...historical,responsible_id:args[3],revision:2}]};
  }
  throw Error('Unexpected query: '+sql);
 }};
 const {app}=await createScalingoProductionApp(db,env);const server=app.listen(0,'127.0.0.1');t.after(()=>server.close());await new Promise(r=>server.once('listening',r));
 const base='http://127.0.0.1:'+server.address().port,root='/api/quality/errors',headers={cookie:'trevoux_session='+'a'.repeat(43),origin:env.APP_URL,'content-type':'application/json','x-csrf-token':user.csrf};
 const send=(path,method='GET',body)=>fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
 let r=await send(root);assert.equal(r.status,200,await r.clone().text());const data=await r.json();assert.deepEqual(data.people,people);assert.equal(data.errors[0].responsible_id,3);
 assert.deepEqual(qualityErrorResponsibleOptions(data.people,null).map(p=>p.id),[1,2,6]);
 assert.deepEqual(qualityErrorResponsibleOptions(data.people,historical).map(p=>p.id),[1,2,6,3]);
 assert.match(qualityErrorResponsibleOptions(data.people,historical).at(-1).label,/profil historique/);
 const day='2026-01-01',body={identifiedDate:day,errorDate:day,type:errorTypes[0],details:'Scénario local',responsibleId:2,actions:'Test',severity:1};
 for(const id of [3,4,5,7])assert.equal((await send(root,'POST',{...body,responsibleId:id})).status,400);
 for(const id of [1,2,6])assert.equal((await send(root,'POST',{...body,responsibleId:id})).status,200);
 assert.equal(creates,3);
 assert.equal((await send(root+'/900','PUT',{...body,responsibleId:7,revision:1})).status,409);
 r=await send(root+'/900','PUT',{...body,responsibleId:3,revision:1});assert.equal(r.status,200);assert.equal((await r.json()).responsible_name,historical.responsible_name);
 assert.equal(updates,1);
 r=await send('/api/users?scope=active');assert.equal(r.status,200,await r.clone().text());assert.deepEqual(await r.json(),people);
});
