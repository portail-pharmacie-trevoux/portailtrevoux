import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {makeTransferRows,decodeTransferRows} from '../order-calendar-transfer.mjs';
import {planCalendarTransfer,registerCalendarImport} from '../order-calendar-transfer-import.mjs';
import {normalizeOrderCycles,orderNextDate} from '../order-planning.mjs';
import {encrypt,decrypt} from '../security.mjs';
const key='fe'.repeat(32),now=new Date('2027-01-01T10:00:00Z'),secret='a test secret for fictional transfer only',fail=(status,message)=>Object.assign(Error(message),{status});
const stamp={date:'2026-12-29',at:'2026-12-29T13:15:00Z',initials:'AB',userId:123};
const person={lastName:'FICTIF',firstName:'Exemple',treatment:'Test fictif 20 mg',mode:'direct labo',comments:'Note HDS à conserver',frequency:null,initialNextOrder:''};
const source={...person,comments:'Note Render à ignorer',mode:'grossiste',frequency:28,nextOrder:'2027-01-27',initialNextOrder:'2026-12-29',confirmation:stamp,delivery:stamp};
const enc=(data,id=1,revision=1)=>({id,revision,content:encrypt(data,secret)});
const config={decrypt,secret,normalizeOrderCycles,orderNextDate};
const plan=(sources,targets)=>{const file=makeTransferRows(sources,key,now),{keys,decoded}=decodeTransferRows(file.rows,key,now);return planCalendarTransfer(targets,decoded,keys,config);};
test('Rapprochement exact, échéance manuelle, anciennes validations et autres données préservées',()=>{
 let entries=plan([source],[enc(person)]);assert.equal(entries[0].status,'ready');let data=entries[0].updated;
 assert.equal(data.previousCycle.delivery.initials,'AB');assert.equal(data.previousCycle.delivery.userId,undefined);assert.equal(data.previousCycle.delivery.source,'render');assert.equal(data.delivery,undefined);assert.equal(data.confirmation,undefined);assert.equal(orderNextDate(data),'2027-01-27');assert.equal(data.frequency,28);assert.equal(data.comments,person.comments);assert.equal(data.mode,person.mode);
 assert.equal(plan([source],[enc(data)])[0].status,'unchanged');
 assert.equal(plan([source],[enc({...person,frequency:14,initialNextOrder:'2027-01-05'})])[0].status,'schedule-conflict');
 assert.equal(plan([source],[enc({...person,confirmation:{...stamp,initials:'ZZ'}})])[0].status,'trace-conflict');
 assert.equal(plan([source],[enc({...person,treatment:'Autre dosage'})])[0].status,'missing');
 assert.equal(plan([source,source],[enc(person)])[0].status,'ambiguous');
 assert.equal(plan([source],[enc(person),enc(person,2)])[0].status,'ambiguous');
});
test('Import atomique, refus des tiers et conflits, contrôle de révision et absence de création/suppression',async t=>{
 let records=[enc(person)],role='admin',unlocked=false,backup=null;
 const query=async(sql,args=[])=>{
  if(sql==='BEGIN'){backup=structuredClone(records);return {rows:[]};}
  if(sql==='ROLLBACK'){records=backup;return {rows:[]};}
  if(sql==='COMMIT'){backup=null;return {rows:[]};}
  if(sql.startsWith('SELECT id,revision,content'))return {rows:records};
  if(sql.startsWith('UPDATE order_planning')){const r=records.find(r=>r.id===args[0]&&r.revision===args[3]);if(!r)return {rows:[]};assert.equal(args[2],42);r.content=args[1];r.revision++;return {rows:[{id:r.id}]};}
  throw Error(sql);
 };
 const db={query,connect:async()=>({query,release(){}})},app=express();
 const auth=(req,res,next)=>{req.auth={id:42,role};next();},pass=(req,res,next)=>next(),csrf=(req,res,next)=>req.get('x-csrf-token')==='test'?next():next(fail(403,'CSRF'));
 app.use('/api/order-planning',auth,(req,res,next)=>unlocked?next():next(fail(403,'MFA')));
 registerCalendarImport({app,db,auth,ready:pass,access:pass,csrf,fail,secret,decrypt,encrypt,normalizeOrderCycles,orderNextDate,uploadParser:express.json({limit:'6mb'}),now:()=>now});
 app.use((e,req,res,next)=>res.status(e.status||500).json({error:e.message}));
 const server=app.listen(0);t.after(()=>server.close());const url='http://127.0.0.1:'+server.address().port+'/api/order-planning/calendar-transfer/';
 const rows=makeTransferRows([source],key,now).rows,write=(path,body,token='test')=>fetch(url+path,{method:'POST',headers:{'content-type':'application/json','x-csrf-token':token},body:JSON.stringify(body)});
 assert.equal((await write('preview',{key,rows})).status,403);unlocked=true;role='employee';assert.equal((await write('preview',{key,rows})).status,403);role='admin';assert.equal((await write('preview',{key,rows},'bad')).status,403);
 const r=await write('preview',{key,rows});assert.equal(r.status,200);const entry=(await r.json()).entries[0];assert.equal(entry.status,'ready');assert.equal(entry.updated,undefined);assert.equal(entry.fingerprint,undefined);
 records[0].revision++;assert.equal((await write('apply',{key,rows,selected:[{line:entry.line,id:entry.id,revision:entry.revision,allowConflict:false}]})).status,409);assert.equal(records[0].revision,2);assert.equal(decrypt(records[0].content,secret).frequency,null);
 records[0]=enc({...person,frequency:14,initialNextOrder:'2027-01-05'},1,2);
 const conflict=(await (await write('preview',{key,rows})).json()).entries[0];assert.equal(conflict.status,'schedule-conflict');
 const selected={line:conflict.line,id:conflict.id,revision:conflict.revision,allowConflict:false};assert.equal((await write('apply',{key,rows,selected:[selected]})).status,409);
 selected.allowConflict=true;const ok=await write('apply',{key,rows,selected:[selected]});assert.equal(ok.status,200);assert.deepEqual(await ok.json(),{count:1});assert.equal(records.length,1);const after=decrypt(records[0].content,secret);assert.equal(after.comments,person.comments);assert.equal(after.previousCycle.confirmation.initials,'AB');assert.equal(orderNextDate(after),'2027-01-27');
});
