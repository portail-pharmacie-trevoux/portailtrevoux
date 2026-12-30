import test from 'node:test';
import assert from 'node:assert/strict';
import {parseWeeklyHoursQuestion,resolveWeeklyPerson,formatWeeklyIntervals} from '../chuck-week-hours.mjs';
import {answerChuck} from '../chuck-assistant.mjs';
import {createScalingoProductionApp} from '../scripts/scalingo-production-profile.mjs';

const day='2026-12-30',week='2027-01-04';
const roster=[
 {id:11,name:'Camille RIVIÈRE',first_name:'Camille',last_name:'Rivière'},
 {id:22,name:'Élise MARTIN',first_name:'Élise',last_name:'Martin'},
 {id:23,name:'Élise DUBOIS',first_name:'Élise',last_name:'Dubois'},
 {id:24,name:'Jean-Michel LE GALL',first_name:'Jean-Michel',last_name:'Le Gall'}
];
const employee={id:11,role:'employee',rights:['Emplois du temps'],permissions_configured:true};
const admin={id:1,role:'admin',rights:['Emplois du temps'],permissions_configured:true};
const options={menuOnly:true,initialAccessEmail:'owner@example.invalid'};

test('Free-text names and week formats are exact, accent-insensitive and ISO-year aware',()=>{
 const examples=[
  ['Quels sont les horaires de travail de Camille la semaine 1 de 2027 ?',week,'camille'],
  ['Emploi du temps d’Élise Martin semaine du 4 janvier 2027',week,'elise martin'],
  ['Quand travaille Jean-Michel la semaine prochaine ?',week,'jean michel'],
  ['Jean-Michel travaille quand la semaine prochaine ?',week,'jean michel'],
  ['Horaires pour Le Gall du 04/01/2027 au 10/01/2027',week,'le gall'],
  ['Semaine 3, quels horaires pour Camille ?', '2027-01-18','camille'],
  ['Est-ce que Camille travaille semaine 2 ?', '2027-01-11','camille'],
  ['Horaires de Camille sem. 01 2027',week,'camille'],
  ['Horaires de Camille 2027-W01',week,'camille'],
  ['Planning de Camille semaine n°1/2027',week,'camille'],
  ['Horaires de Camille semaine 1, 2027',week,'camille'],
  ['Horaires semaine du 4 au 10 janvier 2027 pour Camille',week,'camille'],
  ['Horaires de Camille semaine du 4/1',week,'camille'],
  ['Peux-tu vérifier les horaires de Camille en semaine 1 de 2027 ?',week,'camille'],
  ['Horaires de Camille semaine du lundi 4 janvier 2027',week,'camille'],
  ['Horaires de Camille semaine dernière','2026-12-21','camille']
 ];
 for(const [question,start,name] of examples){
  const r=parseWeeklyHoursQuestion(question,day);assert.equal(r?.week,start,question);assert.equal(r?.target,name,question);
 }
 assert.equal(parseWeeklyHoursQuestion('Horaires de Camille cette semaine','2027-01-03').week,'2026-12-28');
 assert.equal(parseWeeklyHoursQuestion('Horaires de Camille semaine 53 2027',day).week,null);
 assert.equal(parseWeeklyHoursQuestion('Horaire de Camille semaine du 31/02/2027',day).week,null);
 assert.equal(parseWeeklyHoursQuestion('Horaires de Camille semaine A',day).week,null);
 assert.equal(parseWeeklyHoursQuestion('Mes horaires semaine 1 de 2027',day).self,true);
 assert.equal(parseWeeklyHoursQuestion('Planning publié de Camille semaine 1 de 2027',day).mode,'published');
 assert.equal(parseWeeklyHoursQuestion('Horaires de Camille semaine 1 brouillon',day).mode,'draft');
 assert.equal(parseWeeklyHoursQuestion('Mes horaires',day),null);
 assert.equal(parseWeeklyHoursQuestion('Analyse le planning de cette semaine',day),null);
 assert.equal(parseWeeklyHoursQuestion('Le logiciel de planning ne marche plus',day),null);
 assert.equal(parseWeeklyHoursQuestion('Quels sont les horaires semaine 1 ?',day).target,'');
});

test('Exact name matching never guesses a different surname or chooses an ambiguous first name',()=>{
 assert.deepEqual(resolveWeeklyPerson(roster,'elise').map(p=>p.id),[22,23]);
 assert.deepEqual(resolveWeeklyPerson(roster,'Martin Élise').map(p=>p.id),[22]);
 assert.deepEqual(resolveWeeklyPerson(roster,'JEAN MICHEL').map(p=>p.id),[24]);
 assert.deepEqual(resolveWeeklyPerson(roster,'Le Gall').map(p=>p.id),[24]);
 assert.deepEqual(resolveWeeklyPerson(roster,'Camille Dupont'),[]);
 assert.deepEqual(resolveWeeklyPerson(roster,'Cam'),[]);
 assert.deepEqual(resolveWeeklyPerson(roster,'Camille et Élise'),[]);
});

const slots=[
 {day:week,slot:['08:30','10:30'],kind:'travail'},
 {day:week,slot:['10:30','12:30'],kind:'travail'},
 {day:week,slot:['13:30','16:00'],kind:'reunion'},
 {day:week,slot:['16:00','18:00'],kind:'maladie'},
 {day:'2027-01-05',slot:['08:30','12:00'],kind:'absence_injustifiee'},
 {day:'2027-01-05',slot:['14:00','18:00'],kind:'formation'},
 {day:'2027-01-06',slot:['09:00','12:00'],kind:'ecole_cfa'},
 {day:'2027-01-06',slot:['10:00','13:00'],kind:'travail'}, // overlap merges, no double count
 {day:'2027-01-07',slot:['08:30','18:00'],kind:'conge'},
 {day:'2027-01-08',slot:['08:30','18:00'],kind:'repos'},
 {day:'2027-01-09',slot:['08:30','18:00'],kind:'recuperation'},
 {day:'2027-01-10',slot:['08:30','18:00'],kind:'absence'},
 {day:'2027-01-11',slot:['08:30','18:00'],kind:'travail'},
 {day:week,slot:['08:30','bad'],kind:'travail'}
];
test('Daily results count only working intervals, merge adjacent posts, preserve breaks and never identify absences',()=>{
 const r=formatWeeklyIntervals(slots,week);
 assert.equal(r.items.length,7);
 assert.match(r.items[0],/lundi.*08h30–12h30 · 13h30–16h00/);
 assert.match(r.items[1],/mardi.*14h00–18h00/);
 assert.match(r.items[2],/mercredi.*09h00–13h00/);
 assert.ok(r.items.slice(3).every(x=>x.endsWith('Aucun créneau de travail renseigné')));
 assert.equal(r.total,14*60+30);
 assert.doesNotMatch(r.items.join(' '),/maladie|absence|conge|repos|recuperation|16h00–18h00/);
});

function fixture({published=true,hasDraft=true}={}){
 const calls=[];
 const db={query:async(sql,args=[])=>{
  calls.push({sql,args});assert.match(sql,/^SELECT /);
  if(sql.startsWith('SELECT id,name,first_name,last_name')){
   assert.match(sql,/active=TRUE AND \(directory_key LIKE/);assert.match(sql,/email=\$1/);
   assert.deepEqual(args,[options.initialAccessEmail]);return{rows:roster};
  }
  if(sql.startsWith('SELECT published_at IS NOT NULL')){assert.deepEqual(args,[week]);return{rows:[{published,has_draft:hasDraft}]};}
  if(sql.includes('jsonb_each')){
   assert.match(sql,/e\.value->>'userId'=\$2::text/);assert.match(sql,/IN \('travail','formation','ecole_cfa','reunion'\)/);
   assert.doesNotMatch(sql,/comments|actualMinutes|durations|job|employee_details|hr_documents/);
   assert.equal(args[0],week);
   return{rows:slots};
  }
  assert.fail('Unexpected query');
 }};
 return {db,calls};
}
test('Named lookup matches the planning roster, reads exactly one person and week, separates published and draft',async()=>{
 const {db,calls}=fixture();
 const r=await answerChuck(db,employee,{question:'Quels sont les horaires de travail de Jean-Michel semaine 1 de 2027 ?'},day,options);
 assert.equal(r.source,'Emplois du temps');assert.match(r.text,/Jean-Michel LE GALL.*04\/01\/2027 au 10\/01\/2027.*PLANNING PUBLIÉ.*14 h 30/);
 assert.equal(r.items.length,7);assert.deepEqual(calls.at(-1).args,[week,24]);assert.ok(calls.every(c=>!/draft/.test(c.sql)));
 calls.length=0;const self=await answerChuck(db,employee,{question:'Mes horaires semaine 1 de 2027'},day,options);
 assert.match(self.text,/Votre planning/);assert.deepEqual(calls.at(-1).args,[week,employee.id]);assert.ok(calls.every(c=>!c.sql.includes('FROM users')));
 calls.length=0;const draft=await answerChuck(db,admin,{question:'Horaires de Camille semaine 1 de 2027 brouillon'},day,options);
 assert.match(draft.text,/BROUILLON/);assert.match(calls.at(-1).sql,/w\.draft/);
 const missing=fixture({published:false,hasDraft:true});const unpublished=await answerChuck(missing.db,employee,{question:'Horaires de Camille semaine 1 de 2027'},day,options);
 assert.match(unpublished.text,/aucun planning publié/);assert.equal(missing.calls.length,2);assert.ok(missing.calls.every(c=>!/draft/.test(c.sql)));
 missing.calls.length=0;assert.match((await answerChuck(missing.db,admin,{question:'Horaires de Camille semaine 1 de 2027'},day,options)).text,/BROUILLON/);
});
test('No fallback to current user when a name is missing or ambiguous; restricted subjects and permissions query nothing',async()=>{
 const {db,calls}=fixture();
 for(const [question,expected] of [
  ['Horaires d’Élise semaine 1 de 2027',/Plusieurs collaborateurs/],
  ['Horaires de Camille Dupont semaine 1 de 2027',/aucun collaborateur actif/]
 ]){
  calls.length=0;const r=await answerChuck(db,employee,{question},day,options);assert.match(r.text,expected);assert.equal(calls.length,1);
 }
 const noDb={query:async()=>assert.fail('Denied request must not query anything')};
 for(const question of ['Horaires de Camille semaine 53 2027','Horaires de Camille brouillon semaine 1 de 2027','Horaires semaine 1 de 2027','Horaires de Camille arrêt maladie semaine 1 de 2027','Horaires et salaire de Camille semaine 1 de 2027','Modifie les horaires de Camille semaine 1 de 2027']){
  assert.ok((await answerChuck(noDb,employee,{question},day,options)).text);
 }
 assert.equal((await answerChuck(noDb,{...employee,rights:[]},{question:'Horaires de Camille semaine 1 de 2027'},day,options)).source,null);
});

test('Scalingo production HTTP endpoint enforces session, CSRF, rights and never uses an external model',async t=>{
 const email=options.initialAccessEmail,actor={...employee,email:'employee@example.invalid',active:true,must_change:false,csrf:'test-csrf',directory_key:'scalingo-new-directory:fixture'};
 const owner={...admin,email,active:true,must_change:false,csrf:'admin-csrf'};
 const env={APP_URL:'https://www.portailplus-officine.fr',APP_SECRET:'test-secret-fixture-'.repeat(3),SCALINGO_MENU_ONLY:'true',SCALINGO_INITIAL_ACCESS_EMAIL:email};
 const {db:readDb,calls}=fixture();let current=actor;
 const db={async connect(){return {async query(sql){if(sql.includes('current_database()'))return {rows:[{name:'portailplus_7495',tls:true}]};if(sql.includes('FROM users'))return {rows:[owner]};return {rows:[]};},release(){}}},async query(sql,args){
  if(sql.includes('FROM sessions s')||sql.startsWith('SELECT s.id AS session_id'))return{rows:[current]};
  return readDb.query(sql,args);
 }};
 const {app}=await createScalingoProductionApp(db,env,{fetch:async()=>assert.fail('No external API')});
 const server=app.listen(0,'127.0.0.1');t.after(()=>server.close());await new Promise(r=>server.once('listening',r));
 const endpoint='http://127.0.0.1:'+server.address().port+'/api/chuck/question';
 const headers={cookie:'trevoux_session='+'a'.repeat(43),origin:env.APP_URL,'content-type':'application/json','x-csrf-token':actor.csrf};
 const send=(question,extra={})=>fetch(endpoint,{method:'POST',headers:{...headers,...extra},body:JSON.stringify({question})});
 const q='Horaires de Jean-Michel semaine 1 de 2027';
 assert.equal((await send(q,{cookie:''})).status,401);assert.equal((await send(q,{'x-csrf-token':'incorrect'})).status,403);assert.equal(calls.length,0);
 const r=await send(q);assert.equal(r.status,200,await r.clone().text());assert.equal(r.headers.get('cache-control'),'private, no-store');assert.match((await r.json()).text,/Jean-Michel LE GALL/);
 assert.deepEqual(calls.at(-1).args,[week,24]);
 current={...actor,rights:[]};calls.length=0;
 const refused=await send(q);assert.equal(refused.status,200);assert.equal((await refused.json()).source,null);assert.equal(calls.length,0);
});
