import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {answerChuck,chuckSummary,coverage,registerChuckAssistant,staffingTargets} from '../chuck-assistant.mjs';
import {dailyQuotes,quoteForDate,replyTitle,ordinaryReplyTitle,replyTitlePrefix} from '../public/chuck-model.js';
import {scalingoHomepage} from '../scripts/scalingo-retired-calculations-preview.mjs';
const employee={id:12,role:'employee',permissions_configured:true,rights:['Emplois du temps','Procédures','Formations','Laboratoires','Contacts utiles']};
const noDb={query:async()=>assert.fail('Forbidden or unknown question must not query database')};
test('quote is identical during the day, changes the next day; explicit reply marker survives and is stripped on normal reply',()=>{
 assert.equal(quoteForDate('2026-12-27'),quoteForDate('2026-12-27'));
 assert.notEqual(quoteForDate('2026-12-27'),quoteForDate('2026-12-28'));
 assert.equal(new Set(dailyQuotes).size,dailyQuotes.length);
 assert.equal(replyTitle('Sujet',true),replyTitlePrefix+' Sujet');assert.equal(ordinaryReplyTitle(replyTitle('Sujet',true)),'Sujet');assert.equal(replyTitle('Sujet',false),'Sujet');
});
test('summary uses only the signed-in recipient and personal pending tasks; badge does not double count replies',async()=>{
 const queries=[];const db={query:async(sql,args)=>{queries.push({sql,args});return{rows:[sql.includes('WITH inbox')?{unread:3,replies:2,attention:4}:{pending:2}]};}};
 const s=await chuckSummary(db,employee,'2026-12-27');assert.equal(s.attention,6);assert.equal(s.unread,3);assert.equal(s.replies,2);assert.equal(s.tasks,2);
 assert.equal(queries.length,2);assert.deepEqual(queries[0].args,[12,replyTitlePrefix+'%']);assert.match(queries[0].sql,/reply.reply_to_id=m.id AND reply.sender_id=\$1/);
 assert.deepEqual(queries[1].args,[12,'2026-12-27']);assert.match(queries[1].sql,/calendar_task_done:/);
 for(const {sql} of queries){assert.doesNotMatch(sql,/INSERT|UPDATE|DELETE|order_planning|employee_details|hr_documents/i);}
});
test('protected questions, employee staffing and economic analysis, unauthorized procedures and unauthorized contacts do not read data',async()=>{
 for(const question of ['liste des commandes patients','fiche collaborateur','salaire','Quels sont les effectifs ?','chiffre d’affaires','efface les horaires patient']){
 const r=await answerChuck(noDb,employee,{question},'2026-12-27');assert.equal(r.source,null);}
 assert.equal((await answerChuck(noDb,{...employee,rights:[]},{question:'procédure hygiène'})).source,null);
 assert.match((await answerChuck(noDb,{...employee,rights:[]},{question:'contact assurance'},'2026-12-27',{menuOnly:true})).text,/pas le droit/);
});
test('questions use allowlisted read-only sources, only user’s published schedule and no private fields',async()=>{
 const db={query:async(sql,args)=>{assert.match(sql,/SELECT/);assert.doesNotMatch(sql,/draft|employee_details|hr_documents|order_planning|comment/i);
 if(sql.includes('schedule_weeks')){assert.deepEqual(args,['2026-12-28',12]);return{rows:[{day:'2026-12-28',slots:[['08:30','12:00']]}]};}
 if(sql.includes('procedure_documents'))return{rows:[{title:'Hygiène des mains',category:'Hygiène'}]};
 assert.fail(sql);
 }};
 const schedule=await answerChuck(db,employee,{question:'Mes horaires'},'2026-12-28');assert.deepEqual(schedule.items,['2026-12-28 · 08:30–12:00']);
 const procedures=await answerChuck(db,employee,{question:'procédures hygiène'},'2026-12-28');assert.deepEqual(procedures.items,['Hygiène des mains · Hygiène']);assert.equal(procedures.source,'Procédures');
});
test('staffing counts unique people on the counter and excludes formation / absences and gaps',()=>{
 const rows=[{day:'2026-12-28',person:1,job:'Pharmacien',kind:'travail',slots:[['08:00','12:00'],['14:00','18:00']],posts:['Comptoir 1','Comptoir 1']},{day:'2026-12-28',person:2,job:'Préparatrice',kind:'travail',slots:[['09:00','12:00']],posts:['Comptoir']},{day:'2026-12-28',person:3,job:'Pharmacien',kind:'formation',slots:[['08:00','18:00']],posts:['Comptoir']},{day:'2026-12-28',person:4,job:'Pharmacien',kind:'travail',slots:[['08:00','12:00']],posts:['Bureau']}];
 assert.deepEqual(coverage(rows),[{day:'2026-12-28',parts:[{start:'08:00',end:'09:00',counter:1,pharmacists:1},{start:'09:00',end:'12:00',counter:2,pharmacists:1},{start:'14:00',end:'18:00',counter:1,pharmacists:1}]}]);
});
test('routes require authentication, changed password and CSRF; no mutation endpoints',async t=>{
 const app=express();app.use(express.json());let count=0;
 app.use((req,res,next)=>{if(req.header('x-user')==='yes')req.auth={...employee,must_change:req.header('x-provisional')==='yes'};next();});
 const fail=(status,message)=>Object.assign(Error(message),{status});
 registerChuckAssistant({app,db:{query:async(sql,args)=>{count++;assert.equal(args[0],12);return{rows:[{unread:0,replies:0,attention:0,pending:0}]};}},auth:(q,s,n)=>q.auth?n():n(fail(401,'login')),ready:(q,s,n)=>q.auth.must_change?n(fail(403,'password')):n(),csrf:(q,s,n)=>q.header('x-csrf-token')==='ok'?n():n(fail(403,'csrf')),fail});
 app.use((e,q,s,n)=>s.status(e.status||500).json({error:e.message}));const server=app.listen(0);t.after(()=>server.close());const base='http://127.0.0.1:'+server.address().port+'/api/chuck';
 assert.equal((await fetch(base+'/summary')).status,401);assert.equal((await fetch(base+'/summary',{headers:{'x-user':'yes','x-provisional':'yes'}})).status,403);assert.equal(count,0);
 assert.equal((await fetch(base+'/summary',{headers:{'x-user':'yes'}})).status,200);assert.equal(count,2);
 const send=(question,csrf)=>fetch(base+'/question',{method:'POST',headers:{'content-type':'application/json','x-user':'yes','x-csrf-token':csrf},body:JSON.stringify({question})});
 assert.equal((await send('citation','bad')).status,403);assert.equal((await send('','ok')).status,400);
 const r=await send('citation','ok');assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.match((await r.json()).text,/Chuck Nourrice/);
 assert.equal((await fetch(base+'/summary',{method:'DELETE',headers:{'x-user':'yes'}})).status,404);assert.equal(count,2);
});
test('Bento entrypoint loads assistant stylesheet and versioned app without adding a tile',()=>{
 const home=scalingoHomepage({bento:true});assert.match(home,/chuck-assistant\.css/);assert.match(home,/app\.js\?v=20261227-chuck-planning-resume/);assert.doesNotMatch(home,/data-universe="Chuck/);
});

test('staffing accepts thresholds from the free question without numeric controls',()=>{assert.deepEqual(staffingTargets({question:'Analyse des effectifs, 5 personnes au comptoir et 1 pharmacien au comptoir'}),{counterTarget:5,pharmacistTarget:1}); assert.deepEqual(staffingTargets({question:'Analyse des effectifs'}),{counterTarget:null,pharmacistTarget:null});assert.equal(staffingTargets({question:'99 personnes au comptoir'}).counterTarget,null);});
