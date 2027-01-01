import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {registerQualityColdChain,parseColdChainTime,parisLocalTime} from '../quality-cold-chain.mjs';
import {ensureScalingoColdChainSchema} from '../scripts/ensure-scalingo-cold-chain-schema.mjs';
import {scalingoUniverseBoundary} from '../scripts/scalingo-universal-rights.mjs';

const fail=(status,message)=>Object.assign(Error(message),{status});
const clock=()=>new Date('2027-07-01T12:00:00Z');
test('Chaîne du froid : dates civiles Paris en hiver et en été, dates invalides et futur refusés',()=>{
 assert.equal(parseColdChainTime('2027-01-04','08:30',fail,clock()),'2027-01-04T07:30:00.000Z');
 assert.equal(parseColdChainTime('2027-06-30','08:30',fail,clock()),'2027-06-30T06:30:00.000Z');
 assert.equal(parisLocalTime(new Date('2027-06-30T06:30:00Z')),'2027-06-30T08:30');
 for(const [date,time]of [['2027-02-31','08:30'],['2027-03-28','02:30'],['2027-10-31','02:30'],['2027-06-30','25:00'],['2027-07-02','08:30'],['','08:30']])
  assert.throws(()=>parseColdChainTime(date,time,fail,clock()),e=>e.status===400);
});
test('Registre : réception puis transfert par une autre session, identité non falsifiable et transfert unique',async t=>{
 const app=express();app.use(express.json());
 const people={alice:{id:2,name:'Alice',role:'employee'},bob:{id:3,name:'Bob',role:'employee'},blocked:{id:4,name:'Bloqué',role:'employee',blocked:true},provisional:{id:5,name:'Provisoire',must_change:true}};
 const auth=(req,res,next)=>{const user=people[req.get('x-user')];if(!user)return next(fail(401,'Connexion'));req.auth=user;next();};
 const ready=(req,res,next)=>req.auth.must_change?next(fail(403,'Mot de passe')):next();
 const access=universe=>(req,res,next)=>{assert.equal(universe,"Outils d'aide à la démarche qualité");req.auth.blocked?next(fail(403,'Droits')):next();};
 const csrf=(req,res,next)=>req.get('x-csrf-token')==='valid'?next():next(fail(403,'CSRF'));
 const rows=[];let writes=0;
 const db={query:async(sql,args=[])=>{
  if(sql.startsWith('INSERT INTO quality_cold_chain')){
   writes++;assert.match(sql,/received_by,received_by_name/);assert.match(sql,/ON CONFLICT\(request_id\) DO NOTHING/);
   if(rows.some(r=>r.request_id===args[0]))return {rows:[]};
   const row={id:rows.length+1,request_id:args[0],order_source:args[1],received_at:args[2],received_by:args[3],received_by_name:args[4],order_note:args[5],transferred_at:null};rows.push(row);return {rows:[row]};
  }
  if(sql.includes('WHERE request_id=$1')){
   assert.match(sql,/received_by=\$2 AND order_source=\$3 AND received_at=\$4/);
   return {rows:rows.filter(r=>r.request_id===args[0]&&r.received_by===args[1]&&r.order_source===args[2]&&r.received_at===args[3]&&r.order_note===args[4])};
  }
  if(sql.startsWith('UPDATE quality_cold_chain')){
   writes++;assert.match(sql,/WHERE id=\$1 AND transferred_at IS NULL AND received_at<=\$2/);
   const r=rows.find(r=>r.id===args[0]&&!r.transferred_at&&r.received_at<=args[1]);if(!r)return {rows:[]};
   Object.assign(r,{transferred_at:args[1],transferred_by:args[2],transferred_by_name:args[3]});return {rows:[r]};
  }
  if(sql.startsWith('SELECT received_at,transferred_at'))return {rows:rows.filter(r=>r.id===args[0])};
  if(sql.includes('WHERE transferred_at IS NULL'))return {rows:rows.filter(r=>!r.transferred_at)};
  if(sql.includes('WHERE transferred_at>= '))throw Error('Unexpected whitespace');
  if(sql.includes('WHERE transferred_at>=(')){assert.match(sql,/Europe\/Paris/);return {rows:rows.filter(r=>r.transferred_at?.slice(0,7)===args[0].slice(0,7))};}
  throw Error('Unexpected SQL '+sql);
 }};
 registerQualityColdChain({app,db,auth,ready,csrf,viewUniverse:access,fail,clock});
 app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const root='http://127.0.0.1:'+server.address().port+'/api/quality/cold-chain';
 const ask=(path='',method='GET',user='alice',body,token='valid')=>fetch(root+path,{method,headers:{'content-type':'application/json','x-user':user,'x-csrf-token':token},...(body?{body:JSON.stringify(body)}:{})});
 const body={source:'grossiste',requestId:'00000000-0000-4000-8000-000000000001',date:'2027-06-30',time:'08:30',note:'  Colis OCP, réf. 123  '};
 assert.equal((await ask('','POST','',body)).status,401);
 assert.equal((await ask('','POST','blocked',body)).status,403);
 assert.equal((await ask('','POST','provisional',body)).status,403);
 assert.equal((await ask('','POST','alice',body,'bad')).status,403);
 assert.equal((await ask('','POST','alice',{...body,received_by_name:'Bob'})).status,400);
 assert.equal((await ask('','POST','alice',{...body,source:'autre'})).status,400);
 for(const note of [123,null,{},'x'.repeat(501)])assert.equal((await ask('','POST','alice',{...body,note})).status,400);assert.equal(writes,0);
 const reception=await ask('','POST','alice',body);assert.equal(reception.status,201);const first=await reception.json();assert.equal(first.received_by_name,'Alice');assert.equal(first.order_note,'Colis OCP, réf. 123');
 assert.equal((await ask('','POST','alice',body)).status,200);assert.equal(rows.length,1);
 assert.equal((await ask('','POST','bob',body)).status,409);assert.equal((await ask('','POST','alice',{...body,note:'Autre colis'})).status,409);assert.equal(rows[0].order_note,'Colis OCP, réf. 123');
 const pending=await (await ask('?month=2027-06','GET','bob')).json();assert.equal(pending.operator,'Bob');assert.deepEqual(pending.pending.map(r=>r.id),[1]);assert.equal(pending.pending[0].order_note,'Colis OCP, réf. 123');
 assert.equal((await ask('/1/transfer','POST','bob',{date:body.date,time:'08:29'})).status,400);
 assert.equal((await ask('/1/transfer','POST','bob',{date:body.date,time:'08:38',transferred_by_name:'Alice'})).status,400);
 const outcomes=await Promise.all([ask('/1/transfer','POST','bob',{date:body.date,time:'08:38'}),ask('/1/transfer','POST','alice',{date:body.date,time:'08:39'})]);
 assert.deepEqual(outcomes.map(r=>r.status).sort(),[200,409]);
 const complete=await (await ask('?month=2027-06','GET','alice')).json();assert.equal(complete.pending.length,0);assert.equal(complete.completed.length,1);
 assert.equal(complete.completed[0].received_by_name,'Alice');assert.equal(complete.completed[0].order_note,'Colis OCP, réf. 123');assert.ok(['Alice','Bob'].includes(complete.completed[0].transferred_by_name));
 assert.equal((await ask('/1/transfer','POST','bob',{date:body.date,time:'08:40'})).status,409);
 assert.equal((await ask('/999/transfer','POST','bob',{date:body.date,time:'08:40'})).status,404);
 assert.equal((await ask('?month=invalide')).status,400);
 const next={...body,note:'  ',source:'laboratoire',requestId:'00000000-0000-4000-8000-000000000002'};
 assert.equal((await ask('','POST','bob',next)).status,201);
 const same=await ask('/2/transfer','POST','bob',{date:body.date,time:'08:45'});assert.equal(same.status,200);const second=await same.json();assert.equal(second.received_by_name,'Bob');assert.equal(second.transferred_by_name,'Bob');assert.equal(second.order_note,'');
 const third=await ask('','POST','alice',{source:'laboratoire',date:body.date,time:body.time,requestId:'00000000-0000-4000-8000-000000000003'});assert.equal(third.status,201);
 const other=await ask('/3/transfer','POST','bob',{date:body.date,time:'08:46'});assert.equal(other.status,200);const thirdRow=await other.json();assert.equal(thirdRow.received_by_name,'Alice');assert.equal(thirdRow.transferred_by_name,'Bob');assert.equal(thirdRow.order_note,'');
});
test('Droits Scalingo : la consultation autorise les deux déclarations, pas des écritures administratives arbitraires',async()=>{
 const user={id:2,role:'employee',active:true,permissions_configured:true,rights:["Outils d'aide à la démarche qualité"],edit_rights:[]};
 const gate=scalingoUniverseBoundary({query:async()=>({rows:[user]})});
 const run=(method,path)=>new Promise(resolve=>gate({method,path,headers:{cookie:'trevoux_session='+'a'.repeat(43)}},{},e=>resolve(e?.status??200)));
 assert.equal(await run('GET','/api/quality/cold-chain'),200);
 assert.equal(await run('POST','/api/quality/cold-chain'),200);
 assert.equal(await run('POST','/api/quality/cold-chain/10/transfer'),200);
 assert.equal(await run('DELETE','/api/quality/cold-chain/10'),403);
});
test('Migration additive idempotente et cohérence du schéma complet',async()=>{
 const ddl=await readFile(new URL('../scripts/scalingo-cold-chain-schema.sql',import.meta.url),'utf8'),schema=await readFile(new URL('../schema.sql',import.meta.url),'utf8');assert.ok(schema.includes(ddl));assert.match(ddl,/request_id UUID NOT NULL UNIQUE/);assert.match(ddl,/transferred_at>=received_at/);assert.match(ddl,/order_note TEXT NOT NULL DEFAULT '' CHECK\(char_length\(order_note\)<=500\)/);
 let present=false,hasNote=false,releases=0;const calls=[];
 const db={connect:async()=>({query:async sql=>{calls.push(sql);if(sql.includes('to_regclass'))return {rows:[{present}]};if(sql.includes('information_schema.columns'))return {rows:[{present:hasNote}]};if(sql.includes('CREATE TABLE IF NOT EXISTS quality_cold_chain')){present=true;hasNote=true;}if(sql.includes('ALTER TABLE public.quality_cold_chain ADD COLUMN'))hasNote=true;return {rows:[]};},release(){releases++;}})};
 await ensureScalingoColdChainSchema(db);await ensureScalingoColdChainSchema(db);
 assert.equal(calls.filter(s=>s.includes('CREATE TABLE IF NOT EXISTS quality_cold_chain')).length,1);assert.equal(releases,2);assert.equal(calls.filter(s=>s==='COMMIT').length,2);
 assert.equal(calls.filter(s=>s.startsWith('ALTER TABLE')).length,0);
 // A deployed register already exists without the new optional column.
 hasNote=false;calls.length=0;await ensureScalingoColdChainSchema(db);await ensureScalingoColdChainSchema(db);
 assert.equal(calls.filter(s=>s.includes('CREATE TABLE IF NOT EXISTS quality_cold_chain')).length,0);
 const upgrades=calls.filter(s=>s.startsWith('ALTER TABLE'));
 assert.equal(upgrades.length,1);assert.match(upgrades[0],/ADD COLUMN IF NOT EXISTS order_note TEXT NOT NULL DEFAULT ''/);
 assert.equal(calls.filter(s=>s==='COMMIT').length,2);assert.equal(releases,4);
});
