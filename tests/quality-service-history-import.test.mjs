import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {registerServiceHistoryImport,validateServiceHistoryBundle,planServiceHistoryImport} from '../quality-service-history-import.mjs';
const fail=(status,message)=>Object.assign(Error(message),{status});
const png=Buffer.from([137,80,78,71,13,10,26,10,0,1,2,3]),icon={type:'image/png',data:png.toString('base64'),md5:createHash('md5').update(png).digest('hex')};
const evaluation={year:2026,evaluatedAt:'2026-10-12T10:15:00.000Z',evaluator:'Administrateur test',missionScores:[{mission:'Mission historique',percent:75}]};
const record=(service,collaborator)=>({service,collaborator,icon,evaluation});
const bundle={format:'portailplus-referents-render-2026-v1',records:[record('Service A','Aline Test'),record('Service B','Boris Test'),record('Service C','Chloé Test'),record('Service D','Diane Test')]};
test('Export : intégrité des icônes et évaluations limitées à 2026',()=>{
 const records=validateServiceHistoryBundle(bundle,fail);assert.deepEqual(records[0].icon.bytes,png);assert.deepEqual(records[0].evaluation.missionScores,evaluation.missionScores);
 for(const bad of [{...bundle.records[0],icon:{...icon,md5:'0'.repeat(32)}},{...bundle.records[0],icon:{...icon,type:'image/jpeg'}},{...bundle.records[0],evaluation:{...evaluation,year:2027}},{...bundle.records[0],evaluation:{...evaluation,missionScores:[{mission:'Mission',percent:101}]}}])assert.throws(()=>validateServiceHistoryBundle({...bundle,records:[bad]},fail),e=>e.status===400);
 assert.throws(()=>validateServiceHistoryBundle({...bundle,records:[bundle.records[0],bundle.records[0]]},fail),e=>e.status===400);
});
test('Import avec aperçu : historique exact, droits, modification concurrente et conservation des données',async t=>{
 const targets=[{id:15,service:'SERVICE A',person_name:'Aline Test',revision:2,has_icon:false,has_evaluation:false},{id:21,service:'Service B',person_name:'Boris Test',revision:5,has_icon:true,has_evaluation:true},{id:22,service:'Service C',person_name:'Autre personne',revision:1,has_icon:false,has_evaluation:false},{id:23,service:'Service D',person_name:'Diane Test',revision:1,has_icon:false,has_evaluation:false},{id:24,service:'Service D',person_name:'Diane Test',revision:1,has_icon:false,has_evaluation:false}];
 const historical=[],iconWrites=[],transactions=[];let writes=0,released=0;
 const query=async(sql,args=[])=>{
  if(sql.startsWith('SELECT s.id'))return{rows:structuredClone(targets)};
  if(sql.startsWith('SELECT id,name,active'))return {rows:[{id:90,name:'Administrateur test',active:true}]};
  if(sql.startsWith('UPDATE quality_services SET icon_content')){
   writes++;assert.match(sql,/icon_content IS NULL/);const row=targets.find(r=>r.id===args[0]&&!r.has_icon);if(!row)return{rows:[]};row.has_icon=true;row.revision++;iconWrites.push({id:args[0],bytes:args[1],type:args[2]});return{rows:[{id:row.id}]};
  }
  if(sql.startsWith('INSERT INTO quality_service_evaluations')){
   writes++;assert.match(sql,/VALUES\(\$1,2026,\$2,\$3,\$4::jsonb\)/);assert.match(sql,/ON CONFLICT\(service_id,year\) DO NOTHING/);const row=targets.find(r=>r.id===args[0]&&!r.has_evaluation);if(!row)return{rows:[]};row.has_evaluation=true;historical.push(args);return{rows:[{service_id:row.id}]};
  }
  if(sql.startsWith('UPDATE quality_services SET revision')){writes++;targets.find(r=>r.id===args[0]).revision++;return{rows:[]};}
  if(/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL|LOCK TABLE)/.test(sql)){transactions.push(sql);return{rows:[]};}
  throw Error('Unexpected query '+sql);
 };
 const db={query,connect:async()=>({query,release(){released++;}})},app=express();
 const admin=(req,res,next)=>req.get('x-user')==='admin'?next():next(fail(403,'Admin'));
 const csrf=(req,res,next)=>req.get('x-csrf-token')==='ok'?next():next(fail(403,'CSRF'));
 registerServiceHistoryImport({app,db,write:[admin,csrf],uploadParser:express.json({limit:'3mb'}),fail});
 app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const request=(body,user='admin',token='ok')=>fetch('http://127.0.0.1:'+server.address().port+'/api/quality/services/import-render-history',{method:'POST',headers:{'content-type':'application/json','x-user':user,'x-csrf-token':token},body:JSON.stringify(body)});
 assert.equal((await request({action:'preview',bundle},'employee')).status,403);
 assert.equal((await request({action:'preview',bundle},'admin','bad')).status,403);
 assert.equal((await request({action:'apply',bundle})).status,400);
 let plan=await (await request({action:'preview',bundle})).json();
 assert.equal(writes,0);assert.deepEqual(plan.counts,{icons:1,evaluations:1,preservedIcons:1,preservedEvaluations:1,unmatched:2});
 assert.deepEqual(plan.rows.map(r=>r.match),['matched','matched','unmatched','ambiguous']);
 targets[0].revision++;
 assert.equal((await request({action:'apply',bundle,fingerprint:plan.fingerprint})).status,409);assert.equal(writes,0);assert.ok(transactions.includes('ROLLBACK'));
 plan=await (await request({action:'preview',bundle})).json();
 const applied=await request({action:'apply',bundle,fingerprint:plan.fingerprint});assert.equal(applied.status,200);assert.deepEqual(await applied.json(),{ok:true,icons:1,evaluations:1,unmatched:2});
 assert.equal(iconWrites.length,1);assert.equal(iconWrites[0].id,15);assert.deepEqual(iconWrites[0].bytes,png);
 assert.deepEqual(historical[0],[15,evaluation.evaluatedAt,90,JSON.stringify(evaluation.missionScores)]);
 assert.equal(targets[1].revision,5);assert.equal(targets[2].has_icon,false);assert.equal(targets[3].has_icon,false);assert.equal(targets[4].has_icon,false);
 plan=await (await request({action:'preview',bundle})).json();assert.deepEqual(plan.counts,{icons:0,evaluations:0,preservedIcons:2,preservedEvaluations:2,unmatched:2});assert.equal(writes,2);
 assert.equal(released,2);
});
test('Évaluateur non rapproché : aucune attribution inventée',async()=>{
 const records=validateServiceHistoryBundle({...bundle,records:[bundle.records[0]]},fail);
 const db={query:async sql=>sql.startsWith('SELECT s.id')?{rows:[{id:1,service:'Service A',person_name:'Aline Test',revision:1,has_icon:false,has_evaluation:false}]}:{rows:[]}};
 const plan=await planServiceHistoryImport(db,records);assert.equal(plan.rows[0].evaluatorId,null);assert.equal(plan.rows[0].evaluatorMatched,false);
});
