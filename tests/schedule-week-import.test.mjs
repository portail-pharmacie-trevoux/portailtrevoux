import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {normalizeWeekImport,registerScheduleWeekImport} from '../schedule-week-import.mjs';
const fail=(status,message)=>Object.assign(Error(message),{status});
const people=[{id:101,name:'Personne Fictive',first_name:'Personne',last_name:'Fictive'}],posts=[{id:701,name:'Comptoir'}];
const week='2026-12-28',entry={person:'Personne Fictive',day:week,kind:'travail',slots:[['08:30','12:30']],posts:['COMPTOIR'],comments:['ignored'],mealTicket:true,actualMinutes:100};
const body={week,entries:[entry]};
test('name/post mapping, no HR notes or payroll, preserves times; all-or-nothing errors',()=>{
 const p=normalizeWeekImport(body,people,posts,fail);assert.equal(p.errors.length,0);assert.deepEqual(p.entries['101:'+week],{userId:101,day:week,kind:'travail',slots:[['08:30','12:30']],postIds:[701]});
 for(const rows of [[{...entry,person:'Inconnue'}],[{...entry,posts:['Absent']}],[entry,entry],[{...entry,day:'2027-01-04'}]])assert.ok(normalizeWeekImport({week,entries:rows},people,posts,fail).errors.length>0);
 const absence=normalizeWeekImport({week,entries:[{...entry,kind:'conge',posts:[null]}]},people,posts,fail);assert.equal(absence.errors.length,0);assert.deepEqual(absence.entries['101:'+week].slotKinds,['conge']);
});
test('preview is read only, requires admin and CSRF; commit only if empty and exact preview fingerprint, never publishes',async t=>{
 let row=null,writes=0,commits=0,rollback=0;
 const db={query:async(sql,args)=>{if(sql.startsWith('SELECT id,name,first_name'))return{rows:people};if(sql.startsWith('SELECT id,name FROM schedule_posts'))return{rows:posts};if(sql.startsWith('SELECT draft,published'))return{rows:row?[row]:[]};if(sql==='BEGIN')return{rows:[]};if(sql==='COMMIT'){commits++;return{rows:[]};}if(sql==='ROLLBACK'){rollback++;return{rows:[]};}if(sql.startsWith('INSERT INTO schedule_weeks')){if(!row)row={draft:{},published:null,revision:0,locked_days:{}};return{rows:[]};}if(sql.startsWith('UPDATE schedule_weeks SET draft=')){assert.equal(args[0],week);assert.match(sql,/AND draft='\{\}'::jsonb/);row={...row,draft:JSON.parse(args[1]),revision:1};writes++;return{rows:[{revision:1}]};}assert.fail(sql);},connect:async()=>({...db,release(){}})};
 const app=express();app.use(express.json());const auth=(q,s,n)=>{if(q.header('x-role')){q.auth={id:1,role:q.header('x-role')};n();}else n(fail(401,'login'));};
 const pass=(q,s,n)=>n();registerScheduleWeekImport({app,db,auth,ready:pass,admin:(q,s,n)=>q.auth.role==='admin'?n():n(fail(403,'admin')),csrf:(q,s,n)=>q.header('x-csrf-token')==='ok'?n():n(fail(403,'csrf')),viewUniverse:()=>pass,fail,uploadParser:pass});
 app.use((e,q,s,n)=>s.status(e.status||500).json({error:e.message}));const server=app.listen(0);t.after(()=>server.close());const base='http://127.0.0.1:'+server.address().port+'/api/schedule/import-week/';
 const post=(path,b,role='admin',csrf='ok')=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json','x-role':role,'x-csrf-token':csrf},body:JSON.stringify(b)});
 assert.equal((await post('preview',body,'employee')).status,403);assert.equal((await post('preview',body,'admin','bad')).status,403);assert.equal(writes,0);
 const p=await(await post('preview',body)).json();assert.equal(p.matched,1);assert.equal(p.errors.length,0);assert.equal(row,null);
 const changed=await post('commit',{...body,entries:[{...entry,slots:[['09:00','12:30']]}],fingerprint:p.fingerprint});assert.equal(changed.status,409);assert.equal(writes,0);assert.equal(rollback,1);
 const r=await post('commit',{...body,fingerprint:p.fingerprint});assert.equal(r.status,200);assert.equal((await r.json()).published,false);assert.equal(writes,1);assert.equal(commits,1);assert.equal(row.published,null);
 const occupied=await(await post('preview',body)).json();assert.equal(occupied.fingerprint,null);assert.ok(occupied.errors.length);
 assert.equal((await post('commit',{...body,fingerprint:p.fingerprint})).status,409);assert.equal(writes,1);
});
