import test from 'node:test';
import assert from 'node:assert/strict';
import {createScalingoProductionApp} from '../scripts/scalingo-production-profile.mjs';
import {mountScalingoStockWatch,validEan,normalizeSupplierUrl,stockUniverse} from '../scripts/scalingo-stock-watch.mjs';
import {defaultStockAutomation} from '../scripts/scalingo-stock-automation.mjs';
import {digest} from '../security.mjs';

test('strict product and HTTPS address validation (synthetic addresses only)',()=>{
 assert(validEan('1234567890128'));assert(!validEan('1234567890129'));
 assert.equal(normalizeSupplierUrl('https://supplier.example.invalid/home'),'https://supplier.example.invalid/home');
 for(const url of ['http://supplier.example.invalid/','https://user:pass@supplier.example.invalid/','https://supplier.example.invalid/?secret=foo','https://supplier.example.invalid/#token','https://supplier.example.invalid:444/','https://127.0.0.1/']){
  assert.throws(()=>normalizeSupplierUrl(url),/HTTPS professionnelle/);
 }
});

test('Scalingo extension uses existing production gate, preserves permissions, encrypts vault and manages event settings',async t=>{
 const owner={id:1,email:'owner@example.invalid',role:'admin',active:true,must_change:false,csrf:'fixture',rights:[]};
 const employee={id:2,email:'edit@example.invalid',role:'employee',active:true,must_change:false,csrf:'fixture',directory_key:'scalingo-new-directory:fixture',permissions_configured:true,rights:[stockUniverse],edit_rights:[stockUniverse]};
 const actors=new Map([['a',owner],['b',employee],['c',{...employee,id:3,edit_rights:[]}],['d',{...employee,id:4,rights:[],edit_rights:[]}],['e',{...employee,id:5,active:false}],['f',{...employee,id:6,must_change:true}]]);
 const sessions=new Map([...actors].map(([key,user])=>[digest(key.repeat(43)),user]));
 const settings=new Map();
 const query=async(sql,params=[])=>{
  if(['BEGIN','COMMIT','ROLLBACK','BEGIN READ ONLY'].includes(sql))return {rows:[]};
  if(sql.includes('current_database()'))return {rows:[{name:'portailplus_7495',tls:true}]};
  if(sql.includes('FROM sessions s JOIN users'))return {rows:sessions.has(params[0])?[sessions.get(params[0])]:[]};
  if(sql.includes('FROM users'))return {rows:[owner]};
  if(sql.startsWith('SELECT key,value FROM settings'))return {rows:[...settings].filter(([key])=>key.startsWith(params[1])).map(([key,value])=>({key,value}))};
  if(sql.startsWith('SELECT value FROM settings'))return {rows:settings.has(params[0])?[{value:settings.get(params[0])}]:[]};
  if(sql.startsWith('INSERT INTO settings')){const [key,value]=params;if(sql.includes('DO NOTHING')&&settings.has(key))return {rows:[]};settings.set(key,value);return {rows:[{key}]};}
  if(sql.startsWith('UPDATE settings')){settings.set(params[0],params[1]);return {rows:[]};}
  if(sql.startsWith('DELETE FROM settings')){const key=params[0];return {rows:settings.delete(key)?[{key}]:[]};}
  return {rows:[]};
 };
 const db={async connect(){return {query,release(){}}},query};
 const origin='https://www.portailplus-officine.fr';
 let externalQueries=0;
 const {app,config}=await createScalingoProductionApp(db,{APP_URL:origin,APP_SECRET:'synthetic-test-secret-'.repeat(3),SCALINGO_INITIAL_ACCESS_EMAIL:owner.email,SCALINGO_MENU_ONLY:'true'},{fetch:async()=>{externalQueries++;throw Error('No external fetch permitted');}});
 // Exercise the real production mounting point, including bearer worker authentication.
 const server=mountScalingoStockWatch(app,db,config).listen(0,'127.0.0.1');t.after(()=>server.close());await new Promise(resolve=>server.once('listening',resolve));
 const root='http://127.0.0.1:'+server.address().port+'/api/stock-watch';
 const call=(key,path='',method='GET',body,csrf='fixture',source=origin)=>fetch(root+path,{method,headers:{...(key?{cookie:'trevoux_session='+key.repeat(43)}:{}),origin:source,'content-type':'application/json','x-csrf-token':csrf},...(body!==undefined?{body:JSON.stringify(body)}:{})});
 assert.equal((await call()).status,401);
 assert.equal((await call('d')).status,403);
 assert.equal((await call('e')).status,401);
 assert.equal((await call('f')).status,403);
 const initial=await (await call('a')).json();
 assert.deepEqual(initial.items,[]);assert.equal(initial.intervalMinutes,10);assert.equal(initial.monitoringActive,false);
 assert.equal((await call('c','/items','POST',{ean:'1234567890128'})).status,403);
 assert.equal((await call('b','/items','POST',{ean:'1234567890128'},'invalid')).status,403);
 assert.equal((await call('b','/items','POST',{ean:'1234567890128'},'fixture','https://invalid.example')).status,403);
 assert.equal((await call('b','/items','POST',{ean:'1234567890128',label:'Produit fictif'})).status,201);
 assert.equal((await call('a','/items','POST',{ean:'1234567890128'})).status,409);
 const readonly=await (await call('c')).json();assert.equal(readonly.canEdit,false);assert.equal(readonly.items.length,1);assert.equal(readonly.items[0].ocp.status,'not_checked');
 assert(!Object.hasOwn(readonly,'suppliers'));
 assert.deepEqual(readonly.supplierChecks.ocp,{status:'not_configured',checkedAt:null,lastSuccessAt:null});
 assert.deepEqual(readonly.supplierChecks.cerp,{status:'not_configured',checkedAt:null,lastSuccessAt:null});
 assert.equal((await call('b','/admin')).status,403);
 assert.equal((await call('c','/items/1234567890128','DELETE')).status,403);
 assert.equal((await call('a','/items/1234567890128','DELETE')).status,200);
 const initialAdmin=await (await call('a','/admin')).json();assert.equal(initialAdmin.suppliers.ocp.url,'');assert.equal(initialAdmin.suppliers.cerp.url,'');
 const fake={url:'https://supplier.example.invalid/home',username:'synthetic-test-account',password:'synthetic-test-password'};
 assert.equal((await call('b','/admin/ocp','PUT',fake)).status,403);
 assert.equal((await call('a','/admin/ocp','PUT',fake,'invalid')).status,403);
 assert.equal((await call('a','/admin/ocp','PUT',fake)).status,200);
 const ciphertext=settings.get('stock-watch:credentials:ocp');assert(ciphertext);for(const value of Object.values(fake))assert(!ciphertext.includes(value));
 const admin=await (await call('a','/admin')).json();assert.equal(admin.suppliers.ocp.url,fake.url);assert.equal(admin.suppliers.ocp.usernameConfigured,true);assert.equal(admin.suppliers.ocp.passwordConfigured,true);
 assert(!JSON.stringify(admin).includes(fake.password));assert(!JSON.stringify(admin).includes(fake.username));
 assert.equal((await call('a','/admin/ocp','PUT',{url:fake.url,username:'',password:''})).status,200);
 assert.equal((await call('a','/admin/ocp','PUT',{url:'https://other.example.invalid/home',username:'',password:''})).status,400);
 assert.equal((await call('a','/admin/ocp','DELETE')).status,200);assert(!settings.has('stock-watch:credentials:ocp'));
 assert.equal((await call('b','/automation')).status,403);
 const event=await (await call('a','/automation')).json();assert.equal(event.job.config.frequency,'event');assert.equal(event.job.config.audience.mode,'all');assert.equal(event.monitoringActive,false);
 const disabled=await (await call('a','/automation/status','PATCH',{enabled:false,revision:1})).json();assert.equal(disabled.enabled,false);assert.equal(disabled.revision,2);
 assert.equal((await call('a','/automation/status','PATCH',{enabled:true,revision:1})).status,409);
 const payload={...defaultStockAutomation(),revision:2,enabled:false,config:{...event.job.config,text:'{ean} chez {grossistes}',priority:'normal'}};
 const update=await (await call('a','/automation','PUT',payload)).json();assert.equal(update.config.priority,'normal');assert.equal(update.revision,3);assert.equal(update.enabled,false);
 const preview=await (await call('a','/automation/preview','POST',payload)).json();assert.match(preview.text,/Aperçu/);
 // Configure the read-only search route; the paired workstation never receives the vault credentials.
 const configured=await call('a','/admin/ocp','PUT',{...fake,searchUrl:'https://supplier.example.invalid/ocp-pharmacien/resultat-recherche/Produits/0/{ean}'});
 assert.equal(configured.status,200);
 const configuredView=await (await call('c')).json();assert.deepEqual(configuredView.supplierChecks.ocp,{status:'not_checked',checkedAt:null,lastSuccessAt:null});
 assert(!JSON.stringify(configuredView).includes(fake.url));assert(!JSON.stringify(configuredView).includes(fake.username));
 assert.equal((await call('b','/admin/worker','POST')).status,403);
 assert.equal((await call('a','/admin/worker','POST',{},'bad')).status,403);
 const paired=await (await call('a','/admin/worker','POST')).json();
 assert.match(paired.pairingKey,/^[A-Za-z0-9_-]{43}$/);
 const workerCall=(path,key)=>fetch(root+'/worker/'+path,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:'{}'});
 assert.equal((await workerCall('setup','x'.repeat(43))).status,401);
 const setup=await (await workerCall('setup',paired.pairingKey)).json();
 assert.equal(setup.suppliers.ocp.url,fake.url);
 assert(!JSON.stringify(setup).includes(fake.username));assert(!JSON.stringify(setup).includes(fake.password));
 assert(!JSON.stringify(setup).includes(paired.pairingKey));
 assert.equal((await call('a','/admin/worker','PATCH',{mode:'tab'})).status,200);
 const newMode=await (await workerCall('setup',paired.pairingKey)).json();assert.equal(newMode.mode,'tab');
 assert.equal((await call('a','/admin/worker','DELETE')).status,200);
 assert.equal((await workerCall('setup',paired.pairingKey)).status,401);
 assert.equal(externalQueries,0);
});
