import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateRawSync} from 'node:zlib';
import {makeTransferRows,decodeTransferRows,transferKeys,patientFingerprint,transferWorkbook,registerCalendarExport} from '../order-calendar-transfer.mjs';
import express from 'express';
const key='ab'.repeat(32),now=new Date('2027-01-01T10:00:00Z'),fail=(status,message)=>Object.assign(Error(message),{status});
const stamp={date:'2026-12-29',at:'2026-12-29T13:15:00Z',initials:'XY',userId:123};
const row={lastName:'FICTIF-NOM',firstName:'FICTIF-PRENOM',treatment:'FICTIF-TRAITEMENT-40MG',comments:'FICTIF-COMMENTAIRE',frequency:28,nextOrder:'2027-01-26',initialNextOrder:'2026-12-29',confirmation:stamp,delivery:stamp};
test('Fichier chiffré authentifié, sans identité, traitement, dates ni initiales en clair',()=>{
 const result=makeTransferRows([row,{...row,firstName:''},{...row,frequency:0}],key,now);
 assert.equal(result.rows.length,1);assert.equal(result.incomplete,1);assert.equal(result.invalid,1);
 const [fingerprint,token]=result.rows[0];assert.match(fingerprint,/^[a-f0-9]{64}$/);assert.notEqual(fingerprint,patientFingerprint(row,transferKeys('cd'.repeat(32))));
 assert.notEqual(makeTransferRows([row],key,now).rows[0][1],token);
 assert.equal(patientFingerprint({...row,lastName:' fictif-nom  '},transferKeys(key)),fingerprint);
 assert.notEqual(patientFingerprint({...row,treatment:'FICTIF-TRAITEMENT-80MG'},transferKeys(key)),fingerprint);
 const {decoded}=decodeTransferRows(result.rows,key,now);assert.equal(decoded[0].calendar.nextOrder,row.nextOrder);assert.equal(decoded[0].calendar.delivery.initials,'XY');assert.equal(decoded[0].calendar.delivery.userId,undefined);assert.equal(decoded[0].calendar.delivery.source,'render');assert.equal(decoded[0].calendar.treatment,undefined);
 assert.throws(()=>decodeTransferRows(result.rows,'cd'.repeat(32),now),/Clé incorrecte/);
 assert.throws(()=>decodeTransferRows([[fingerprint,token.slice(0,40)+(token[40]==='a'?'b':'a')+token.slice(41)]],key,now),/altéré/);
 assert.throws(()=>decodeTransferRows([['0'.repeat(64),token]],key,now),/altéré/);
 assert.throws(()=>decodeTransferRows(result.rows,key,new Date(now.getTime()+8*86400000)),/expiré/);
 const workbook=transferWorkbook(result.rows);let offset=0,all='';
 while(workbook.readUInt32LE(offset)===0x04034b50){const size=workbook.readUInt32LE(offset+18),n=workbook.readUInt16LE(offset+26),extra=workbook.readUInt16LE(offset+28),start=offset+30+n+extra;all+=inflateRawSync(workbook.subarray(start,start+size)).toString();offset=start+size;}
 for(const secret of ['FICTIF-NOM','FICTIF-PRENOM','FICTIF-TRAITEMENT','FICTIF-COMMENTAIRE','2026-12-29','2027-01-26',key])assert(!all.includes(secret));
 assert.match(all,/PORTAIL\+ CALENDRIER CHIFFRE V1/);assert(all.includes(fingerprint));assert(all.includes(token));
});
test('Export distinct réservé à une session administrateur ayant validé le module et le CSRF',async t=>{
 let role='admin',unlocked=false;const app=express();app.use(express.json());
 const auth=(req,res,next)=>{req.auth={id:1,role};next();},pass=(req,res,next)=>next(),csrf=(req,res,next)=>req.get('x-csrf-token')==='test'?next():next(fail(403,'CSRF'));
 app.use('/api/order-planning',auth,(req,res,next)=>unlocked?next():next(fail(403,'MFA')));
 registerCalendarExport({app,db:{query:async()=>({rows:[{content:row}]})},auth,ready:pass,access:pass,csrf,fail,secret:'test',decrypt:v=>v,orderNextDate:v=>v.nextOrder,now:()=>now});
 app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
 const server=app.listen(0);t.after(()=>server.close());const url='http://127.0.0.1:'+server.address().port+'/api/order-planning/calendar-transfer/export.xlsx';
 const req=(csrf='test')=>fetch(url,{method:'POST',headers:{'content-type':'application/json','x-csrf-token':csrf},body:JSON.stringify({key})});
 assert.equal((await req()).status,403);unlocked=true;role='employee';assert.equal((await req()).status,403);role='admin';assert.equal((await req('bad')).status,403);
 const r=await req();assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');const result=await r.json();assert.equal(result.count,1);assert.equal(result.filename,'Calendrier_Render_chiffre.xlsx');assert.equal(Buffer.from(result.workbook,'base64').readUInt32LE(0),0x04034b50);
});
