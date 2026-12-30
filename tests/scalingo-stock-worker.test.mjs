import test from 'node:test';
import assert from 'node:assert/strict';
import {stockSlot,pairStockWorker,revokeStockWorker,claimStockTasks,reportStockTasks,readWorkerStatus,setStockWorkerMode,workerSlot,workerKey} from '../scripts/scalingo-stock-worker.mjs';
import {normalizeSearchTemplate} from '../scripts/scalingo-stock-watch.mjs';
import {inspectStock} from '../stock-chrome/inspection.js';

const date=s=>new Date(s);
test('Paris weekdays, ten-minute slots, exact start/end and summer time',()=>{
 const mon='2027-01-04T';
 assert.equal(workerSlot(date('2027-01-02T10:00:00Z'),'tab',false),null);
 assert.notEqual(workerSlot(date('2027-01-02T10:00:00Z'),'tab',true),null);
 assert.equal(workerSlot(date(mon+'06:00:00Z'),'both',false),null);
 assert.equal(stockSlot(date(mon+'05:59:59Z')),null);
 assert.notEqual(stockSlot(date(mon+'06:00:00Z')),null);
 assert.equal(stockSlot(date(mon+'06:00:00Z')),stockSlot(date(mon+'06:09:59Z')));
 assert.notEqual(stockSlot(date(mon+'06:10:00Z')),stockSlot(date(mon+'06:09:59Z')));
 assert.notEqual(stockSlot(date(mon+'15:59:59Z')),null);
 assert.equal(stockSlot(date(mon+'16:00:00Z')),null);
 assert.equal(stockSlot(date('2027-01-02T10:00:00Z')),null);
 assert.equal(stockSlot(date('2027-01-03T10:00:00Z')),null);
 assert.equal(stockSlot(date('2027-07-05T04:59:59Z')),null);
 assert.notEqual(stockSlot(date('2027-07-05T05:00:00Z')),null);
});
const ean='1234567890128',addedAt='2026-12-30T12:00:00.000Z';
function fixture(){
 const rows=new Map([['stock-watch:ean:'+ean,JSON.stringify({label:'Produit test',addedAt})]]);
 const query=async(sql,params=[])=>{
  if(['BEGIN','COMMIT','ROLLBACK'].includes(sql))return {rows:[]};
  const [k,v]=params;
  if(sql.startsWith('SELECT value FROM settings'))return {rows:rows.has(k)?[{value:rows.get(k)}]:[]};
  if(sql.startsWith('INSERT INTO settings')){if(!rows.has(k))rows.set(k,v);return {rows:[]};}
  if(sql.startsWith('UPDATE settings')){rows.set(k,v);return {rows:[]};}
  if(sql.startsWith('SELECT key,value'))return {rows:[...rows].filter(([key])=>key.startsWith(v)).map(([key,value])=>({key,value}))};
  throw Error('Unexpected SQL: '+sql);
 };
 const db={query,connect:async()=>({query,release(){}})};
 const getSuppliers=async()=>({ocp:{url:'https://supplier.example.invalid/home',searchUrl:'https://supplier.example.invalid/ocp-pharmacien/resultat-recherche/Produits/0/{ean}',origins:['https://supplier.example.invalid']}});
 return {rows,db,getSuppliers};
}
test('pairing is revocable, setup exposes only permitted destinations, schedule and one claim per slot',async()=>{
 const {db,rows,getSuppliers}=fixture();
 const {pairingKey}=await pairStockWorker(db);assert.equal(pairingKey.length,43);assert(!rows.get(workerKey).includes(pairingKey));
 await assert.rejects(claimStockTasks(db,'x'.repeat(43),{getSuppliers}),/non autorisé/);
 const setup=await claimStockTasks(db,pairingKey,{getSuppliers,dashboardOpen:true,now:date('2027-01-04T06:00:00Z'),setup:true});assert(setup.suppliers.ocp);assert.equal((await readWorkerStatus(db,date('2027-01-04T06:00:00Z'))).online,false);
 const first=await claimStockTasks(db,pairingKey,{getSuppliers,dashboardOpen:true,now:date('2027-01-04T06:00:00Z')});
 assert.deepEqual(first.task.items,[ean]);assert(!JSON.stringify(first).includes('Produit test'));
 assert.equal((await claimStockTasks(db,pairingKey,{getSuppliers,dashboardOpen:true,now:date('2027-01-04T06:01:00Z')})).task,null);
 assert.equal((await claimStockTasks(db,pairingKey,{getSuppliers,dashboardOpen:true,now:date('2027-01-04T16:00:00Z')})).task,null);
 await revokeStockWorker(db);await assert.rejects(claimStockTasks(db,pairingKey,{getSuppliers}),/non autorisé/);
});
test('report only accepts exact leased EAN, verified status, valid timestamp and configured supplier',async()=>{
 const {db,getSuppliers}=fixture(),{pairingKey}=await pairStockWorker(db);
 const start=date('2027-01-04T06:00:00Z'),now=date('2027-01-04T06:01:00Z');
 const {task}=await claimStockTasks(db,pairingKey,{getSuppliers,dashboardOpen:true,now:start});
 const records=[],options={getSuppliers,now,allowRecipient:()=>true,record:async(_,x)=>records.push(x)};
 const body={id:task.id,results:[{ean,observations:{ocp:{ean,status:'available',checkedAt:now.toISOString()}}}]};
 await assert.rejects(reportStockTasks(db,pairingKey,{...body,results:[{ean,observations:{ocp:{ean:'9999999999999',status:'available',checkedAt:now.toISOString()}}}]},options),/Observation invalide/);
 assert.equal(records.length,0);
 await reportStockTasks(db,pairingKey,body,options);
 assert.equal(records.length,1);assert.equal(records[0].observations.ocp.verified,true);
 assert.equal((await readWorkerStatus(db,now)).suppliers.ocp.status,'connected');
 await assert.rejects(reportStockTasks(db,pairingKey,body,options),/expiré/);
});
test('expired authentication never becomes availability and changed destination invalidates observation',async()=>{
 const {db,getSuppliers}=fixture(),{pairingKey}=await pairStockWorker(db);
 const start=date('2027-01-04T06:00:00Z'),now=date('2027-01-04T06:01:00Z');
 const {task}=await claimStockTasks(db,pairingKey,{getSuppliers,dashboardOpen:true,now:start});
 const records=[],body={id:task.id,results:[{ean,observations:{ocp:{ean,status:'authentication_required',checkedAt:now.toISOString()}}}]};
 await reportStockTasks(db,pairingKey,body,{getSuppliers,now,allowRecipient:()=>true,record:async(_,x)=>records.push(x)});
 assert.equal(records[0].observations.ocp.verified,false);assert.equal(records[0].observations.ocp.status,'error');
 assert.equal((await readWorkerStatus(db,now)).suppliers.ocp.status,'authentication_required');
});
test('only observed consultation routes allowed; no order paths, credentials or arbitrary actions',()=>{
 assert(normalizeSearchTemplate('ocp','https://supplier.example.invalid/ocp-pharmacien/resultat-recherche/Produits/0/{ean}'));
 assert(normalizeSearchTemplate('cerp','https://supplier.example.invalid/ART415?rech={ean}'));
 for(const url of ['https://supplier.example.invalid/cart/{ean}','https://user:pass@supplier.example.invalid/ART415?rech={ean}','https://supplier.example.invalid/ART415?rech={ean}&buy=true','http://supplier.example.invalid/ART415?rech={ean}'])assert.throws(()=>normalizeSearchTemplate('cerp',url));
});
test('OCP parser requires exact EAN and explicit status (not snippets or other products)',()=>{
 globalThis.document={body:{innerText:'Résultat(s) pour "'+ean+'"\nCode : '+ean+'\nDisponibilité\nManque Quota'}};
 assert.equal(inspectStock('ocp',ean,true).kind,'unavailable');
 document.body.innerText=document.body.innerText.replace('Manque Quota','Disponible');
 assert.equal(inspectStock('ocp',ean,true).kind,'available');
 document.body.innerText=document.body.innerText.replace('Code : '+ean,'Code : 0000000000000');
 assert.equal(inspectStock('ocp',ean,true).kind,'waiting');
 delete globalThis.document;
});
test('CERP parser clicks only exact availability button, never order button',()=>{
 let clicked=0;
 const stock={getClientRects:()=>[1],getAttribute:k=>k==='title'?'Cliquer pour obtenir les informations de disponibilité du produit':null,innerText:'?',click:()=>clicked++};
 const order={getClientRects:()=>[1],getAttribute:()=>null,innerText:'Commander',click:()=>{throw Error('Never order')}};
 globalThis.document={body:{innerText:'Résultat(s) pour "'+ean+'"\n'+ean},querySelectorAll:s=>s==='a'?[{innerText:'CERP',querySelectorAll:()=>[]}]:[stock,order]};
 assert.equal(inspectStock('cerp',ean,true).kind,'clicked');assert.equal(clicked,1);
 stock.innerText='Indisponible';stock.getAttribute=()=>null;
 assert.equal(inspectStock('cerp',ean,false).kind,'unavailable');assert.equal(clicked,1);
 delete globalThis.document;
});
