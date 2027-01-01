import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {selectScalingoEntry} from '../scripts/start-scalingo.mjs';
import {productionConfig} from '../scripts/scalingo-production-profile.mjs';
import {createProductionJobController} from '../scripts/scalingo-production-jobs.mjs';
const env={APP_URL:'https://www.portailplus-officine.fr',APP_SECRET:'synthetic-test-secret-'.repeat(3)};
test('Scalingo launch is fail-closed with no implicit seed/import startup',()=>{
 assert.throws(()=>selectScalingoEntry({}),/NO_BUSINESS_STARTUP/);assert.equal(selectScalingoEntry({SCALINGO_PREVIEW_SAFE_MODE:'true',SCALINGO_PREVIEW_UI_ENABLED:'true'}),'scripts/serve-scalingo-ui-preview.mjs');
 assert.throws(()=>selectScalingoEntry({SCALINGO_RUNTIME_PROFILE:'production'}),/NOT_APPROVED/);assert.equal(selectScalingoEntry({SCALINGO_RUNTIME_PROFILE:'production',SCALINGO_PRODUCTION_RUNTIME_APPROVED:'true',SCALINGO_REQUIRE_DB_TLS:'true'}),'scripts/serve-scalingo-production.mjs');
});
test('Production defaults disable external deliveries and reads with side effects',async()=>{
 let calls=0;const config=productionConfig(env,{fetch:async()=>{calls++;}});assert.equal(config.invitationSendingEnabled,false);assert.equal(config.purgeNewsOnRead,false);assert.equal(config.calendarReadThrough,false);assert(config.messageAutomationAdminEnabled);assert(config.trainingAttestationsEnabled);
 for(const [fn,url]of [[config.mailFetch,'https://gmail.googleapis.com/gmail/v1/users/me/messages/send'],[config.calendarFetch,'https://www.googleapis.com/calendar/v3/calendars/fixture/events'],[config.employeeScanFetch,'https://api.openai.com/v1/responses']])await assert.rejects(fn(url),/non autorisé/);assert.equal(calls,0);
 assert.equal(productionConfig({...env,SCALINGO_ENABLE_SCHEDULED_JOBS:'true'}).scalingoAutomationRuntime,true);assert.throws(()=>productionConfig({...env,SCALINGO_ENABLE_BUSINESS_STARTUP:'true'}),/SEED_FORBIDDEN/);
});
test('Calendar capability allows token refresh/read but rejects any Calendar mutation and unknown hosts',async()=>{
 const calls=[],config=productionConfig({...env,SCALINGO_ENABLE_GOOGLE_CALENDAR:'true',GOOGLE_CLIENT_ID:'fixture',GOOGLE_CLIENT_SECRET:'fixture',GOOGLE_ACCOUNT_EMAIL:'fixture@example.invalid'},{fetch:async(...args)=>{calls.push(args);return {ok:true};}});
 await config.calendarFetch('https://www.googleapis.com/calendar/v3/calendars/fixture/events');await config.calendarFetch('https://oauth2.googleapis.com/token',{method:'POST'});
 await assert.rejects(config.calendarFetch('https://www.googleapis.com/calendar/v3/calendars/fixture/events',{method:'POST'}));await assert.rejects(config.calendarFetch('https://foreign.invalid/'));assert.equal(calls.length,2);
});
test('Mail delivery needs independent approval and sender; no credential alone authorizes sending',async()=>{
 const config=productionConfig({...env,MAIL_SENDER_EMAIL:'fixture@example.invalid',GOOGLE_CLIENT_ID:'fixture',GOOGLE_CLIENT_SECRET:'fixture',GOOGLE_ACCOUNT_EMAIL:'fixture@example.invalid',SCALINGO_ENABLE_MAIL_DELIVERY:'true'});assert.equal(config.invitationSendingEnabled,false);
 assert.throws(()=>productionConfig({...env,SCALINGO_EXTERNAL_SERVICES_APPROVED:'true',SCALINGO_ENABLE_MAIL_DELIVERY:'true'}),/SENDER_AND_OAUTH/);
});
test('Job controller is inert before explicit approval and never resumes notifications',async()=>{
 let touched=0;const db={connect:async()=>{touched++;}};
 await assert.rejects(createProductionJobController({db}).tick(),/NOT_APPROVED/);await assert.rejects(createProductionJobController({db,enabled:true,approvalReference:'fixture-authorized'}).tick(),/PAUSED/);assert.equal(touched,0);
});
test('Production SQL is additive, separate from initialization, and does not modify business records',async()=>{
 const sql=await readFile(new URL('../scripts/sql/scalingo-production-parity.sql',import.meta.url),'utf8');assert(!/\b(?:INSERT INTO|UPDATE\s+users|DELETE FROM|TRUNCATE|DROP TABLE|DO\s+\$)/i.test(sql));
 const startup=await readFile(new URL('../scripts/serve-scalingo-production.mjs',import.meta.url),'utf8');assert(!/initialize\(|setInterval\(|schema\.sql|purgeNews\(/.test(startup));const executor=await readFile(new URL('../scripts/migration/grouped/secure-executor.mjs',import.meta.url),'utf8');assert.match(executor,/REAL_EXECUTION_ENABLED=false/);
});

test('Production accepts legitimate directory accounts and excludes historic accounts',async t=>{
 const {createApp}=await import('../server.mjs');
 const {hashPassword,digest}=await import('../security.mjs');
 const email='owner@example.invalid';
 const password='fixture-password-123';
 const password_hash=await hashPassword(password);
 const owner={id:1,email,role:'admin',active:true,must_change:false,password_hash};
 const other={...owner,id:2,email:'other@example.invalid'};
 const db={async query(sql,[key]=[]){
  if(sql.startsWith('SELECT u.id,u.email,u.role,u.active,u.must_change,')||sql.startsWith('SELECT s.id AS session_id'))return {rows:[key===digest('a'.repeat(43))?owner:other]};
  if(sql.startsWith('INSERT INTO login_attempts'))return {rows:[{count:1}]};
  if(sql.startsWith('SELECT * FROM users WHERE email'))return {rows:[key===email?owner:other]};
  if(sql.startsWith('INSERT INTO sessions')&&key)return {rows:[]};
  throw Error('Unexpected database operation');
 }};
 assert.throws(()=>productionConfig({...env,SCALINGO_INITIAL_ACCESS_EMAIL:'admin-test@portailplus.invalid'}),/INVALID_INITIAL_ACCESS_EMAIL/);
 const config=productionConfig({...env,SCALINGO_INITIAL_ACCESS_EMAIL:email});
 assert.equal(config.allowsPortalUser({...owner,role:'employee'}),false);
 assert.equal(config.allowsPortalUser({...other,role:'employee',directory_key:'scalingo-new-directory:fixture'}),true);
 const {app}=createApp(db,config);
 const server=app.listen(0,'127.0.0.1');
 t.after(()=>server.close());
 await new Promise(resolve=>server.once('listening',resolve));
 const url='http://127.0.0.1:'+server.address().port;
 const post=(path,body)=>fetch(url+path,{method:'POST',headers:{origin:config.origin,'content-type':'application/json'},body:JSON.stringify(body)});
 const me=letter=>fetch(url+'/api/me',{headers:{cookie:'trevoux_session='+letter.repeat(43)}});
 assert.equal((await post('/api/login',{email,password})).status,200);
 assert.equal((await post('/api/login',{email:other.email,password})).status,401);
 assert.equal((await me('a')).status,200);
 assert.equal((await me('b')).status,401);
 assert.equal((await post('/api/invitations/check',{})).status,400);
 assert.equal((await post('/api/invitations/accept',{})).status,400);
});

test('Production checks identity, directory scope and opens authorized module routes',async t=>{
 const {createScalingoProductionApp}=await import('../scripts/scalingo-production-profile.mjs');
 const email='owner@example.invalid';
 const user={id:1,email,role:'admin',active:true,must_change:false,csrf:'fixture-csrf'};
 const settings={...env,SCALINGO_MENU_ONLY:'true',SCALINGO_ENABLE_GOOGLE_CALENDAR:'true',GOOGLE_ACCOUNT_EMAIL:'calendar@example.invalid',GOOGLE_CLIENT_ID:'fixture',GOOGLE_CLIENT_SECRET:'fixture'};
 const {encrypt}=await import('../security.mjs');
 const stored=encrypt({access_token:'fixture',expires_at:Date.now()+3600000},env.APP_SECRET);
 const googleCalls=[];
 assert.throws(()=>productionConfig(settings),/INITIAL_ACCESS_EMAIL_REQUIRED/);
 const queries=[];
 let completed=false;
 const db={async connect(){return {async query(sql){
  queries.push(sql);
  if(sql.includes('current_database()'))return {rows:[{name:'portailplus_7495',tls:true}]};
  if(sql.includes('FROM users'))return {rows:[user]};
  if(sql.includes('information_schema')||sql.includes('pg_indexes'))throw Error('Unexpected module schema check');
  return {rows:[]};
 },release(){}};},async query(sql,[key]=[]){
  if(sql.startsWith('SELECT u.id,u.email,u.role,u.active,u.must_change,')||sql.startsWith('SELECT s.id AS session_id')||sql.startsWith('SELECT u.* FROM sessions'))return {rows:[user]};
  if(sql.startsWith('SELECT * FROM calendar_cache'))return {rows:[{events:[],synced_at:new Date()}]};
  if(sql.startsWith('SELECT * FROM users WHERE id='))return {rows:key===user.id?[{...user,name:'Nicolas Marchand',first_name:'Nicolas',last_name:'Marchand'}]:[]};
  if(sql.startsWith('SELECT payload,revision,updated_at FROM employee_details'))return {rows:[]};
  if(sql.includes("WHERE directory_key LIKE 'scalingo-new-directory:%'")){assert.equal(key,user.id);return {rows:[{...user,name:'Nicolas Marchand',first_name:'Nicolas',last_name:'Marchand',password_hash:'fixture'}]};}
  if(sql.includes("AND (directory_key LIKE 'scalingo-new-directory:%'"))return {rows:[]};
  if(sql.startsWith('SELECT event_id FROM calendar_reminders'))return {rows:[]};
  if(sql.includes('FROM calendar_tasks WHERE user_id'))return {rows:[{id:7,title:'Fixture task',task_date:'2026-11-24',icon:'✅'}]};
  if(sql.startsWith('SELECT key,value FROM settings'))return {rows:completed?[{key:key[0],value:'2026-11-24'}]:[]};
  if(sql.startsWith('WITH owned AS')){
   assert.match(sql,/user_id=\$3/);
   if(key!=='calendar_task_done:1:7')return {rows:[]};
   completed=sql.includes('INSERT INTO settings');
   return {rows:[{id:7}]};
  }
  if(sql.startsWith('SELECT links,revision'))return {rows:[]};
  if(sql.startsWith('SELECT value FROM settings'))return {rows:[{value:key==='calendar_id'?'selected-calendar':key==='google_tokens'?stored:''}]};
  throw Error('Unexpected application query: '+sql);
 }};
 const {app}=await createScalingoProductionApp(db,{...settings,SCALINGO_INITIAL_ACCESS_EMAIL:email},{fetch:async url=>{
  googleCalls.push(String(url));
  return {ok:true,json:async()=>({email:settings.GOOGLE_ACCOUNT_EMAIL,email_verified:true})};
 }});
 assert.equal(queries.at(-1),'ROLLBACK');
 const server=app.listen(0,'127.0.0.1');
 t.after(()=>server.close());
 await new Promise(resolve=>server.once('listening',resolve));
 const url='http://127.0.0.1:'+server.address().port;
 const headers={cookie:'trevoux_session='+'a'.repeat(43)};
 const page=await fetch(url+'/trevoux');
 assert.equal(page.status,200);
 const html=await page.text();
 const original=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
 const top=markup=>markup.slice(markup.indexOf('<body'),markup.indexOf('<div class="section-label"'));
 assert.equal(top(html),top(original));
 assert.match(html,/class="grid bento-menu"/);
 assert.match(html,/data-portal-version="3\.1\.1"/);
 assert.match(html,/data-portal-release="Amélioration de la gestion de la chaîne du froid"/);
 assert.doesNotMatch(html,/id="organize-tiles"/);
 assert.match(html,/>Documents de référence<\/strong>/);
 assert.match(html,/>Commandes<\/strong>/);
 assert.equal((await fetch(url+'/api/quick-links')).status,401);
 assert.deepEqual((await (await fetch(url+'/api/quick-links',{headers})).json()).links,[]);
 assert.equal((await fetch(url+'/api/quick-links',{method:'PUT',headers:{...headers,origin:env.APP_URL}})).status,403);
 const session=await fetch(url+'/api/me',{headers});
 assert.equal(session.status,200);
 assert.equal((await session.json()).features.menuOnly,true);
 assert.equal((await fetch(url+'/api/users')).status,401);
 const directory=await (await fetch(url+'/api/users',{headers})).json();
 assert.deepEqual(directory.map(row=>row.id),[user.id]);
 assert.equal(directory[0].isSelf,true);
 const ownDetails=await fetch(url+'/api/users/'+user.id+'/details',{headers});
 assert.equal(ownDetails.status,200);
 assert.equal((await ownDetails.json()).person.id,user.id);
 assert.equal((await fetch(url+'/api/users/'+user.id,{method:'PUT',headers})).status,403);
 assert.equal((await fetch(url+'/api/users/'+user.id,{method:'DELETE',headers})).status,404);
 assert.equal((await fetch(url+'/api/users/12/details',{headers})).status,404);
 assert.equal((await fetch(url+'/api/users/12',{method:'DELETE',headers})).status,404);
 assert.equal((await fetch(url+'/api/users',{method:'POST',headers})).status,403);
 assert.equal((await fetch(url+'/api/collaborateurs/registration-form',{headers})).headers.get('content-type'),'application/pdf');

 const {zip}=await import('../order-export.mjs');
 const makeWorkbook=(email,mixed=false)=>zip({'xl/worksheets/sheet1.xml':'<worksheet><sheetData>'+[
  ['Nom','Prénom','Téléphone','E-mail'],['Exemple','Camille','0612345678',email],...(mixed?[['Nouvelle','Lou','0612345679','lou@example.invalid'],['Nouvelle','Lou','0612345679','lou@example.invalid']]:[])
 ].map((values,i)=>'<row>'+values.map((value,j)=>'<c r="'+String.fromCharCode(65+j)+(i+1)+'" t="inlineStr"><is><t>'+value+'</t></is></c>').join('')+'</row>').join('')+'</sheetData></worksheet>'});
 const excel=(mode,body)=>fetch(url+'/api/collaborateurs/import-excel?mode='+mode,{method:'POST',headers:{...headers,origin:env.APP_URL,'x-csrf-token':user.csrf,'content-type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'},body});
 const workbookPreview=await excel('preview',makeWorkbook('camille@example.invalid'));
 assert.equal(workbookPreview.status,200);
 assert.deepEqual((await workbookPreview.json()).people,[{lastName:'Exemple',firstName:'Camille',phone:'0612345678',email:'camille@example.invalid'}]);
 assert.equal(queries.some(sql=>sql.includes('INSERT INTO users')),false);
 const allDuplicates=await excel('import',makeWorkbook(email));
 assert.equal(allDuplicates.status,200);
 assert.equal((await allDuplicates.json()).count,0);
 assert.equal(queries.some(sql=>sql.includes('INSERT INTO users')),false);
 const mixedPreview=await (await excel('preview',makeWorkbook(email,true))).json();
 assert.equal(mixedPreview.people.length,1);
 assert.deepEqual(mixedPreview.skipped.map(row=>row.reason),['Adresse e-mail déjà utilisée','Doublon dans le fichier']);
 const imported=await excel('import',makeWorkbook(email,true));
 assert.equal(imported.status,200);
 const outcome=await imported.json();
 assert.equal(outcome.count,1);
 assert.equal(outcome.skipped.length,2);
 assert.equal(queries.filter(sql=>sql.includes('INSERT INTO users')).length,1);
 const review='/api/review/merchandising/';
 assert.equal((await fetch(url+review+'zones')).status,401);
 const reviewZones=await fetch(url+review+'zones',{headers});
 assert.equal(reviewZones.status,200);
 const zones=await reviewZones.json();
 assert.equal(zones.length,30);
 assert.equal(new Set(zones.map(zone=>zone.code)).size,30);
 assert.equal(zones.find(zone=>zone.id===24).code,'TG11');
 assert.equal(zones.filter(zone=>zone.category==='DS').length,2);
 assert.match(zones[0].consignes,/monoproduit/);
 const plan=await fetch(url+review+'plan',{headers});
 assert.equal(plan.headers.get('content-type'),'image/jpeg');
 assert.equal(Buffer.from(await plan.arrayBuffer()).readUInt16BE(),0xffd8);
 const workbook=await fetch(url+review+'template.xlsx?month=2026-11',{headers});
 assert.match(workbook.headers.get('content-disposition'),/merchandising-2026-11.xlsx/);
 assert.equal(Buffer.from(await workbook.arrayBuffer()).subarray(0,2).toString(),'PK');
 assert.equal((await fetch(url+review+'zones',{method:'POST',headers})).status,403);

 const verify=await fetch(url+'/api/google/verify-calendar',{method:'POST',headers:{...headers,origin:env.APP_URL,'x-csrf-token':user.csrf}});
 assert.equal(verify.status,200);
 assert.deepEqual(await verify.json(),{ok:true});
 assert.deepEqual(googleCalls,['https://openidconnect.googleapis.com/v1/userinfo','https://www.googleapis.com/calendar/v3/calendars/selected-calendar/events?maxResults=1']);
 const read=async()=>await (await fetch(url+'/api/calendar',{headers})).json();
 assert.equal((await read()).events[0].completed,false);
 const taskHeaders={...headers,origin:env.APP_URL,'x-csrf-token':user.csrf,'content-type':'application/json'};
 const update=await fetch(url+'/api/calendar/tasks/7/completion',{method:'PATCH',headers:taskHeaders,body:JSON.stringify({completed:true})});
 assert.equal(update.status,200);
 assert.equal((await read()).events[0].completed,true);
 assert.equal((await fetch(url+'/api/calendar/tasks/8/completion',{method:'PATCH',headers:taskHeaders,body:JSON.stringify({completed:true})})).status,404);
 assert.equal((await fetch(url+'/api/calendar/tasks/7/completion',{method:'PATCH',headers})).status,403);
 for(const [path,status] of [['/api/google/calendars',200],['/api/calendar/tasks',404],['/API/USERS',200],['/auth/google/callback?state=mail_fixture',409],['/auth/google/callback?state=youtube_fixture',409]]){
  assert.equal((await fetch(url+path,{headers})).status,status,path);
 }
 assert.equal((await fetch(url+'/auth/google/callback')).status,401);
 assert.equal((await fetch(url+'/api/google/connect',{method:'POST',headers:{...headers,origin:env.APP_URL}})).status,403);
 assert.equal((await fetch(url+'/api/invitations/accept',{method:'POST',headers})).status,403);
});

test('Rights matrix labels match every published Scalingo tile without changing technical keys',async()=>{
 const {universeLabel}=await import('../public/universe-labels.js');
 const {universes}=await import('../security.mjs');
 const menu=await readFile(new URL('../scripts/scalingo-bento-menu.html',import.meta.url),'utf8');
 const tiles=[...menu.matchAll(/data-universe="([^"]+)"[^>]*>.*?<strong>([^<]+)<\/strong>/gs)];
 assert.equal(tiles.length,15);
 assert.equal(tiles.at(-2)[1],'Fun');
 assert.equal(tiles.at(-1)[1],'STOCKS EN TENSION');
 assert.equal(tiles.at(-1)[2],'PRODUITS EN TENSION');
 const css=await readFile(new URL('../public/bento-menu.css',import.meta.url),'utf8');
 assert.match(css,/"fun stock-tension \. \. \."/);
 const {canAccess,canModify}=await import('../security.mjs');
 const stock='STOCKS EN TENSION';
 assert.equal(canAccess({role:'admin',rights:[]},stock),true);
 for(const configured of [false,true]){
   assert.equal(canAccess({role:'employee',permissions_configured:configured,rights:[]},stock),false);
   assert.equal(canAccess({role:'employee',permissions_configured:configured,rights:[stock]},stock),true);
 }
 assert.equal(canModify({role:'employee',permissions_configured:true,rights:[stock],edit_rights:[]},stock),false);
 assert.equal(canModify({role:'employee',permissions_configured:true,rights:[stock],edit_rights:[stock]},stock),true);
 for(const [,key,title] of tiles){assert(universes.includes(key),key);assert.equal(universeLabel(key),title,key);}
 assert.equal(universeLabel('Procédures'),'Démarche qualité — Procédures');
});

test('Formerly trial-blocked contact writes honor configured rights in real production HTTP app',async t=>{
 const {createScalingoProductionApp}=await import('../scripts/scalingo-production-profile.mjs');
 const {digest}=await import('../security.mjs');
 const owner={id:1,email:'owner@example.invalid',role:'admin',active:true,must_change:false,csrf:'fixture',rights:[]};
 const employee={id:2,email:'editor@example.invalid',role:'employee',active:true,must_change:false,csrf:'fixture',directory_key:'scalingo-new-directory:fixture',invitation_sent_at:new Date(),permissions_configured:true,rights:['Contacts utiles'],edit_rights:['Contacts utiles']};
 const actors=new Map([['a',owner],['b',employee],['c',{...employee,id:3,edit_rights:[]}],['d',{...employee,id:4,rights:[],edit_rights:[]}],['e',{...employee,id:5,active:false}],['f',{...employee,id:6,email:'admin-test@portailplus.invalid',role:'admin'}],['g',{...employee,id:7,must_change:true}]]);
 const sessions=new Map([...actors].map(([key,user])=>[digest(key.repeat(43)),user]));
 let inserts=0;
 const db={async connect(){return {async query(sql){if(sql.includes('current_database()'))return {rows:[{name:'portailplus_7495',tls:true}]};if(sql.includes('FROM users'))return {rows:[owner]};return {rows:[]};},release(){}};},async query(sql,[key]=[]){if(sql.includes('FROM sessions s JOIN users'))return {rows:sessions.has(key)?[sessions.get(key)]:[]};if(sql.startsWith('SELECT id,scope,name'))return {rows:[]};if(sql.startsWith('INSERT INTO useful_contacts')){inserts++;return {rows:[{id:12,name:'Fixture'}]};}if(sql.startsWith('INSERT INTO publications'))return {rows:[]};throw Error('Unexpected query '+sql);}};
 const {app}=await createScalingoProductionApp(db,{...env,SCALINGO_INITIAL_ACCESS_EMAIL:owner.email,SCALINGO_MENU_ONLY:'true'});
 const server=app.listen(0,'127.0.0.1');t.after(()=>server.close());await new Promise(resolve=>server.once('listening',resolve));
 const root='http://127.0.0.1:'+server.address().port;
 const call=(key,method='GET',csrf=true)=>fetch(root+'/api/contacts',{method,headers:{...(key?{cookie:'trevoux_session='+key.repeat(43)}:{}),origin:env.APP_URL,'content-type':'application/json',...(csrf?{'x-csrf-token':'fixture'}:{})},...(method==='POST'?{body:JSON.stringify({name:'Fixture',scope:'Test'})}:{})});
 for(const key of ['a','b','c'])assert.equal((await call(key)).status,200,key);
 assert.equal((await call('d')).status,403);
 assert.equal((await call()).status,401);
 for(const key of ['e','f'])assert.equal((await call(key)).status,401,key);
 assert.equal((await call('g')).status,403);
 assert.equal((await call('b','POST',false)).status,403);
 for(const key of ['c','d'])assert.equal((await call(key,'POST')).status,403,key);
 for(const key of ['a','b'])assert.equal((await call(key,'POST')).status,201,key);
 assert.equal(inserts,2);
});
