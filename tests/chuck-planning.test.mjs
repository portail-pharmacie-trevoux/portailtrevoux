import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {requestedWeek,opening,reviewWeek,validatePlanningSettings,loadPlanningWeek,loadPlanningTemplates} from '../chuck-planning.mjs';
import {answerChuck,registerChuckAssistant} from '../chuck-assistant.mjs';
const week='2026-12-28',monday=week,tuesday='2026-12-29',sat='2027-01-02';
const settings={ordersAssignee:8,wholesaleAssignee:9,exceptions:{[tuesday]:null,'2026-12-31':[[510,1080]],'2027-01-01':[],sat:[]}};
const row=(person,job,slots,posts,day=monday,kind='travail')=>({person,job,name:'Équipe '+person,day,kind,slots,posts});
const fixed=(id,job,post,day=monday)=>row(id,job,[['08:30','19:30']],[post],day);
test('date selection across ISO-year boundary and Sunday operational default',()=>{
 assert.equal(requestedWeek('analyse le planning','2026-12-27'),week);
 assert.equal(requestedWeek('semaine prochaine','2026-12-27'),week);
 assert.equal(requestedWeek('semaine 53','2026-12-27'),week);
 assert.equal(requestedWeek('semaine du 1 janvier','2026-12-27'),week);
 assert.equal(requestedWeek('semaine 1 2027','2026-12-27'),'2027-01-04');
 assert.equal(requestedWeek('analyse le planning 31/02/2027','2026-12-27'),null);
});
test('opening defaults and private exception settings validation',()=>{
 assert.deepEqual(opening(monday),[[510,1170]]);assert.deepEqual(opening(sat),[[510,750],[870,1110]]);
 assert.deepEqual(opening('2027-01-03'),[]);
 const c=validatePlanningSettings({ordersAssignee:8,wholesaleAssignee:9,exceptionText:'2026-12-31 08:30-18:00\n2027-01-01 à confirmer'});
 assert.deepEqual(opening('2026-12-31',c),[[510,1080]]);assert.equal(opening('2027-01-01',c),null);
 assert.throws(()=>validatePlanningSettings({ordersAssignee:8,wholesaleAssignee:9,exceptionText:'2027-01-01 09:00-08:00'}));
});
test('all-post edge coverage, permanent pharmacist, counter core, midday and no-work gaps',()=>{
 const rows=[fixed(1,'Pharmacien','Comptoir'),fixed(2,'Préparatrice','Comptoir'),fixed(3,'Préparatrice','PARA'),
 row(4,'Pharmacien',[['10:00','12:00']],['Bureau']),row(5,'Pharmacien',[['08:30','19:30']],['Comptoir'],monday,'formation')];
 const r=reviewWeek(rows,{week,settings});
 const txt=r.items.join('\n');
 const mon=r.sections.find(s=>s.title.startsWith('lundi'));
 assert.ok(mon.items.some(s=>s.includes('Comptoir : +3')&&s.includes('09:30–10:00')));
 assert.ok(mon.items.some(s=>s.includes('Comptoir : +1')&&s.includes('12:30–14:30')));
 assert.ok(mon.items.some(s=>s.includes('Réaffectation à étudier')&&s.includes('Équipe 3')));
 assert.ok(!mon.items.some(s=>s.includes('Comptoir :')&&s.includes('08:30–09:30')));
 assert.ok(r.sections.find(s=>s.title.startsWith('mardi')).items[0].includes('Horaires exceptionnels à confirmer'));
 assert.match(txt,/PRIORITÉ pharmacien : \+1/);
 assert.doesNotMatch(txt,/Équipe 5|Semaine A|Semaine B/);assert.match(txt,/2[0-9]\/12/);
});
test('daily control and grossiste: role qualification, 1 h AM/45 min PM; 4 h consecutive orders',()=>{
 const rows=[...Array.from({length:6},(_,i)=>fixed(i+1,i<2?'Pharmacien':'Préparatrice','Comptoir')),
 row(7,'Pharmacien',[['08:00','08:45'],['14:00','14:45']],['ADM CONTROLE ORDO','ADM CONTROLE ORDO']),
 row(9,'Rayonniste',[['07:30','08:30'],['15:00','15:45']],['RECEPTION COM GROSSISTE','RECEPTION COM GROSSISTE']),
 row(8,'Préparateur',[['08:30','10:30'],['10:30','12:30']],['ADM COMMANDES PROG','ADM COMMANDES PROG'])];
 const r=reviewWeek(rows,{week,settings});
 const txt=r.items.join('\n');
 assert.deepEqual(r.sections.find(s=>s.title==='lundi 28/12').items,['Aucun écart identifié.']);
 assert.doesNotMatch(txt,/Commandes programmées : \+/);
 const split=[...rows.slice(0,-1),row(8,'Préparateur',[['08:30','10:30'],['11:00','13:00']],['ADM COMMANDES PROG','ADM COMMANDES PROG']),row(10,'Rayonniste',[['08:00','09:00']],['RECEPTION COM GROSSISTE'])];
 const t=reviewWeek(split,{week,settings}).items.join('\n');
 assert.match(t,/Commandes programmées : \+120 min \(120\/240 min consécutives\)/);assert.match(t,/hors personne habilitée/);
});
test('Saturday closure midday, edge thresholds each half-day and no assumed template parity',()=>{
 const rows=[row(1,'Pharmacien',[['08:30','12:30'],['14:30','18:30']],['Comptoir','Comptoir'],sat),row(2,'Préparatrice',[['08:30','12:30'],['14:30','18:30']],['Comptoir','Comptoir'],sat)];
 const r=reviewWeek(rows,{week,settings:{...settings,exceptions:{}},templateRows:[{name:'Semaine A',rows},{name:'Semaine B',rows}]});
 const saturday=r.sections.find(s=>s.title.startsWith('samedi'));assert.match(saturday.items.join('\n'),/Présence tous postes : \+1 · 08:30–09:30, 11:30–12:30, 14:30–15:30, 17:30–18:30/);assert.doesNotMatch(saturday.items.join('\n'),/12:30–14:30/);
 assert.doesNotMatch(r.items.join('\n'),/Semaine A|Semaine B/);
});
test('review permissions and config save are distinct, admin-only; planning question never writes',async t=>{
 const employee={id:1,role:'employee',rights:['Emplois du temps'],permissions_configured:true},admin={...employee,role:'admin'};
 const noDb={query:async()=>assert.fail('Private or employee request must not query')};
 for(const question of ['Analyse des effectifs','Analyse du planning et des patients','Paramétrer les règles de planning de Chuck'])assert.equal((await answerChuck(noDb,employee,{question},monday)).source,null);
 assert.equal((await answerChuck(noDb,admin,{question:'Analyse des effectifs des patients'},monday)).source,null);
 const queries=[];
 const db={query:async(sql,args)=>{queries.push(sql);if(sql.includes('SELECT value'))return{rows:[{value:JSON.stringify(settings)}]};if(sql.includes('AS published,'))return{rows:[{published:true,has_draft:true,different:true}]};if(sql.includes('FROM schedule_weeks w'))return{rows:[fixed(1,'Pharmacien','Comptoir')]};if(sql.includes('FROM schedule_templates'))return{rows:[]};if(sql.includes('SELECT id FROM users'))return{rows:[{id:8},{id:9}]};if(sql.includes('INSERT INTO settings'))return{rows:[]};assert.fail(sql);}};
 const reply=await answerChuck(db,admin,{question:'Analyse le planning de cette semaine'},monday);
 assert.match(reply.text,/BROUILLON/);assert.match(reply.text,/aucune modification ni restriction de publication/);
 assert.ok(queries.every(sql=>!/(INSERT|UPDATE|DELETE)/i.test(sql)));
 const app=express();app.use(express.json());app.use((q,s,n)=>{q.auth=q.header('x-admin')?admin:employee;n();});const fail=(status,message)=>Object.assign(Error(message),{status});
 registerChuckAssistant({app,db,auth:(q,s,n)=>n(),ready:(q,s,n)=>n(),csrf:(q,s,n)=>q.header('x-csrf-token')==='ok'?n():n(fail(403,'csrf')),fail});app.use((e,q,s,n)=>s.status(e.status||500).json({error:e.message}));
 const server=app.listen(0);t.after(()=>server.close());const base='http://127.0.0.1:'+server.address().port+'/api/chuck/planning-settings';
 const put=(adm,csrf)=>fetch(base,{method:'PUT',headers:{'content-type':'application/json',...(adm?{'x-admin':'yes'}:{}),'x-csrf-token':csrf},body:JSON.stringify({ordersAssignee:8,wholesaleAssignee:9,exceptionText:''})});
 assert.equal((await put(false,'ok')).status,403);assert.equal((await put(true,'bad')).status,403);assert.equal((await put(true,'ok')).status,200);
 assert.equal(queries.filter(sql=>sql.includes('INSERT INTO')).length,1);assert.match(queries.at(-1),/INSERT INTO settings/);
});

test('Scalingo production gate permits only authenticated, CSRF-valid settings and the fresh planning roster',async t=>{
 const {createScalingoProductionApp}=await import('../scripts/scalingo-production-profile.mjs');
 const email='owner@example.invalid',user={id:1,email,role:'admin',active:true,must_change:false,csrf:'test-csrf'};
 const env={APP_URL:'https://www.portailplus-officine.fr',APP_SECRET:'test-secret-fixture-'.repeat(3),SCALINGO_MENU_ONLY:'true',SCALINGO_INITIAL_ACCESS_EMAIL:email};
 const calls=[];let writes=0;
 const db={async connect(){return {async query(sql){if(sql.includes('current_database()'))return {rows:[{name:'portailplus_7495',tls:true}]};if(sql.includes('FROM users'))return {rows:[user]};return {rows:[]};},release(){}}},async query(sql,args){
  calls.push({sql,args});if(sql.startsWith('SELECT s.id AS session_id'))return{rows:[user]};
  if(sql.startsWith('SELECT id FROM users')){assert.match(sql,/directory_key LIKE/);assert.match(sql,/email=\$2/);assert.deepEqual(args,[[8,9],email]);return{rows:[{id:8},{id:9}]};}
  if(sql.startsWith('INSERT INTO settings')){writes++;assert.match(args[0],/^chuck_planning_rules_v1$/);return{rows:[]};}
  if(sql.startsWith('SELECT value FROM settings'))return{rows:[]};
  if(sql.startsWith('SELECT id,name FROM users')){assert.match(sql,/directory_key LIKE/);assert.deepEqual(args,[email]);return{rows:[{id:8,name:'Test A'},{id:9,name:'Test B'}]};}
  throw Error('Unexpected query');
 }};
 const {app}=await createScalingoProductionApp(db,env);const server=app.listen(0,'127.0.0.1');t.after(()=>server.close());await new Promise(r=>server.once('listening',r));
 const base='http://127.0.0.1:'+server.address().port+'/api/chuck';
 const auth={cookie:'trevoux_session='+'a'.repeat(43),origin:env.APP_URL,'content-type':'application/json'};
 const body=JSON.stringify({ordersAssignee:8,wholesaleAssignee:9,exceptionText:''});
 assert.equal((await fetch(base+'/planning-settings',{method:'PUT',headers:{origin:env.APP_URL,'content-type':'application/json'},body})).status,401);
 assert.equal((await fetch(base+'/planning-settings',{method:'PUT',headers:{...auth,'x-csrf-token':'bad'},body})).status,403);
 assert.equal((await fetch(base+'/planning-settings',{method:'PUT',headers:{...auth,'x-csrf-token':user.csrf},body})).status,200);
 assert.equal(writes,1);
 const r=await fetch(base+'/question',{method:'POST',headers:{...auth,'x-csrf-token':user.csrf},body:JSON.stringify({question:'Paramétrer les règles de planning de Chuck'})});
 assert.equal(r.status,200);assert.deepEqual((await r.json()).planningConfig.people,[{id:8,name:'Test A'},{id:9,name:'Test B'}]);
 assert.equal((await fetch(base+'/unknown',{headers:auth})).status,404);
});

test('concise report groups equivalent contiguous and recurring deficits by day, without exposing template indicators',()=>{
 const rows=[fixed(1,'Pharmacien','Comptoir'),fixed(2,'Préparatrice','Comptoir'),fixed(3,'Préparatrice','Comptoir'),fixed(4,'Préparatrice','Comptoir'),row(5,'Rayonniste',[['09:45','11:30'],['12:00','13:00']],['Autre','Autre'])];
 const r=reviewWeek(rows,{week,settings,templateRows:[{name:'Semaine A',rows},{name:'Semaine B',rows}]});
 const mon=r.sections.find(s=>s.title.startsWith('lundi'));
 assert.equal(mon.items.filter(s=>s.startsWith('Comptoir : +1')).length,1);
 assert.match(mon.items.find(s=>s.startsWith('Comptoir : +1')),/09:30–12:30, 14:30–18:30/);
 assert.doesNotMatch(JSON.stringify(r),/Semaine A|Semaine B/);
 assert.ok(r.sections.every(s=>Array.isArray(s.items)));
});
