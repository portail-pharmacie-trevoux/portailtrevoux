import test from 'node:test';
import assert from 'node:assert/strict';
import {pairStockWorker,claimStockTasks,reportStockTasks,readWorkerStatus,workerKey} from '../scripts/scalingo-stock-worker.mjs';
const a='1234567890128',b='1234567890135',c='1234567890142';
const added='2026-12-30T12:00:00.000Z',start=new Date('2027-01-04T06:00:00Z'),time=n=>new Date(start.getTime()+n*1000);
const getSuppliers=async()=>({ocp:{url:'https://synthetic.example.invalid/home',searchUrl:'https://synthetic.example.invalid/ocp-pharmacien/resultat-recherche/Produits/0/{ean}',origins:['https://synthetic.example.invalid']}});
function fixture(){
 const rows=new Map([[`stock-watch:ean:${a}`,JSON.stringify({addedAt:added,stockObservations:{ocp:{checkedAt:'2026-12-30T15:00:00Z'}}})],[`stock-watch:ean:${b}`,JSON.stringify({addedAt:added})],[`stock-watch:ean:${c}`,JSON.stringify({addedAt:added,stockObservations:{ocp:{checkedAt:'2026-12-30T14:00:00Z'}}})]]);
 const query=async(sql,params=[])=>{
  if(['BEGIN','COMMIT','ROLLBACK'].includes(sql))return {rows:[]};
  const [k,v]=params;
  if(sql.startsWith('SELECT value FROM settings'))return {rows:rows.has(k)?[{value:rows.get(k)}]:[]};
  if(sql.startsWith('INSERT INTO settings')){if(!rows.has(k))rows.set(k,v);return {rows:[]};}
  if(sql.startsWith('UPDATE settings')){rows.set(k,v);return {rows:[]};}
  if(sql.startsWith('SELECT key,value'))return {rows:[...rows].filter(([key])=>key.startsWith(v)).map(([key,value])=>({key,value}))};
  throw Error('Unexpected SQL '+sql);
 };
 return {db:{query,connect:async()=>({query,release(){}})},rows};
}
const row=(ean,seconds)=>({ean,observations:{ocp:{ean,status:'unavailable',checkedAt:time(seconds).toISOString()}}});
const claim=async db=>{const {pairingKey}=await pairStockWorker(db);const {task}=await claimStockTasks(db,pairingKey,{getSuppliers,now:start});return {pairingKey,task};};
const opts=(record,seconds)=>({getSuppliers,allowRecipient:()=>true,record,now:time(seconds)});
test('new and oldest products have priority; worker receives server clock and progressive capability',async()=>{
 const {db}=fixture(),{task}=await claim(db);assert.deepEqual(task.items,[b,c,a]);assert.equal(task.reportMode,'partial-v1');assert.equal(task.serverTime,start.toISOString());
});
test('progressive reports save immediately, leave lease open, retain independent supplier timestamps, and finalize',async()=>{
 const {db,rows}=fixture(),{pairingKey,task}=await claim(db),seen=[];
 const record=async(_,item)=>seen.push(item.ean);
 const r=await reportStockTasks(db,pairingKey,{id:task.id,partial:true,results:[row(b,10)]},opts(record,12));
 assert.equal(r.processed,1);assert.deepEqual(seen,[b]);
 let status=await readWorkerStatus(db,time(12));assert.equal(status.lastCompletedAt,null);assert.equal(status.lastReportAt,time(12).toISOString());assert.equal(status.suppliers.ocp.lastSuccessAt,time(10).toISOString());assert.deepEqual(status.lastCycle,{processed:1,failed:0,expected:3,final:false});assert.equal(JSON.parse(rows.get(workerKey)).lease.id,task.id);
 await reportStockTasks(db,pairingKey,{id:task.id,partial:true,results:[row(c,20)]},opts(record,22));
 await reportStockTasks(db,pairingKey,{id:task.id,results:[]},opts(record,30));
 status=await readWorkerStatus(db,time(30));assert.equal(status.lastCompletedAt,time(30).toISOString());assert.equal(status.lastReportAt,time(22).toISOString());assert.equal(status.suppliers.ocp.lastSuccessAt,time(20).toISOString());assert.deepEqual(status.lastCycle,{processed:2,failed:0,expected:3,final:true});assert.equal(JSON.parse(rows.get(workerKey)).lease,null);
});
test('legacy batch: one failed product does not block later products; failure visible and next slot offered',async()=>{
 const {db}=fixture(),{pairingKey,task}=await claim(db),seen=[];const record=async(_,item)=>{if(item.ean===b)throw Error('synthetic notification failure');seen.push(item.ean);};
 const r=await reportStockTasks(db,pairingKey,{id:task.id,results:[row(b,10),row(c,11),row(a,12)]},opts(record,20));
 assert.equal(r.processed,2);assert.equal(r.failed,1);assert.deepEqual(seen,[c,a]);let status=await readWorkerStatus(db,time(20));assert.deepEqual(status.lastCycle,{processed:2,failed:1,expected:3,final:true});assert.equal(status.suppliers.ocp.lastSuccessAt,time(12).toISOString());
 const next=await claimStockTasks(db,pairingKey,{getSuppliers,now:time(600)});assert(next.task);assert.equal(next.task.items[0],b);
});
test('invalid reference or timestamp still rejects whole submitted payload before touching records',async()=>{
 const {db}=fixture(),{pairingKey,task}=await claim(db);let processed=0;const record=async()=>processed++;
 await assert.rejects(reportStockTasks(db,pairingKey,{id:task.id,partial:true,results:[row(a,10),row(b,-1)]},opts(record,20)),/Observation invalide/);assert.equal(processed,0);
});
test('duplicate partial reports do not inflate processed count; retry of a failed product clears failure',async()=>{
 const {db}=fixture(),{pairingKey,task}=await claim(db);let fail=true;const record=async(_,item)=>{if(item.ean===b&&fail)throw Error('synthetic');};
 await reportStockTasks(db,pairingKey,{id:task.id,partial:true,results:[row(b,10)]},opts(record,12));fail=false;
 await reportStockTasks(db,pairingKey,{id:task.id,partial:true,results:[row(b,10)]},opts(record,13));
 await reportStockTasks(db,pairingKey,{id:task.id,partial:true,results:[row(b,10)]},opts(record,14));
 const status=await readWorkerStatus(db,time(14));assert.deepEqual(status.lastCycle,{processed:1,failed:0,expected:3,final:false});
});
