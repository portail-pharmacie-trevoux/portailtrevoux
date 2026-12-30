import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createMarketWatchReader,validateMarketWatchReport,marketWatchFresh,marketWatchFeed,marketWatchEmail,deliverMarketWatchEmails} from '../market-watch.mjs';
import {renderEconomicIndicators} from '../public/economic-indicators.js';
const original=JSON.parse(await readFile(new URL('../public/market-watch-report.json',import.meta.url),'utf8'));
const report=validateMarketWatchReport(original);
const now=new Date('2027-01-05T07:00:00Z');
const jan={...report,edition:'2027-01',asOf:'2027-01-02'};
const job={id:'fixture-watch',config:{audience:{mode:'users',userIds:[100,200]}}};
const people=[{id:100,email:'fixture1@example.invalid'},{id:200,email:'fixture2@example.invalid'}];
function dbFixture(people){const claims=new Map();return {claims,async query(sql,args){if(sql.startsWith('SELECT id,email'))return{rows:people};if(sql.startsWith('INSERT INTO settings')){const old=claims.get(args[0]);if(old&&old!=='failed')return{rows:[]};claims.set(args[0],'sending');return {rows:[{key:args[0]}]};}if(sql.startsWith('SELECT value'))return{rows:[{value:claims.get(args[0])}]};if(sql.startsWith('UPDATE settings')){claims.set(args[0],args[1]??'sent');return{rows:[]};}throw Error(sql);}};}
const mailer=(sendText)=>({status:async()=>({configured:true,connected:true,sender:'fixture-sender@example.invalid'}),sendText});
test('Veille : sources vérifiées et liens HTTPS uniquement, pas de rapport futur, édition du mois obligatoire',async()=>{
 assert.equal(report.categories['550'].items.length,6);assert.equal(report.categories['2000'].items.length,5);
 const invalid=structuredClone(original);invalid.categories['550'].items[0].sources=['missing'];assert.throws(()=>validateMarketWatchReport(invalid));
 invalid.categories['550'].items[0].sources=['iqvia-cpal'];invalid.categories['550'].sources[0].url='javascript:alert(1)';assert.throws(()=>validateMarketWatchReport(invalid));
 assert(!marketWatchFresh(report,'2027-01-05',now));assert(marketWatchFresh(jan,'2027-01-05',now));assert(!marketWatchFresh({...jan,asOf:'2027-01-06'},'2027-01-05',now));
 let calls=0;const reader=createMarketWatchReader({now:()=>now,fetchImpl:async(url,config)=>{assert.equal(url,marketWatchFeed);assert.equal(config.method,'GET');assert(!config.body);calls++;return{ok:true,text:async()=>JSON.stringify(jan)};}});
 assert.equal((await reader()).edition,'2027-01');assert.equal((await reader()).edition,'2027-01');assert.equal(calls,1);
 const fallback=createMarketWatchReader({now:()=>now,fetchImpl:async()=>{throw Error('offline');}});assert.equal((await fallback()).edition,'2026-12');
 const email=marketWatchEmail(jan,'Bonjour');assert.match(email.text,/Nutergia/);assert.match(email.text,/Medicube/);assert.match(email.text,/https:\/\//);assert.match(email.subject,/2027-01/);
});
test('Veille : seuls les destinataires choisis et actifs reçoivent, une fois par mois, aucune édition périmée',async()=>{
 const db=dbFixture(people),sent=[];const m=mailer(async p=>{sent.push(p);return 'test';});
 const old=await deliverMarketWatchEmails(db,{job,occurrence:'2027-01-05',report,mailer:m,now});assert.equal(old.status,'failed');assert.equal(sent.length,0);
 const result=await deliverMarketWatchEmails(db,{job,occurrence:'2027-01-05',report:jan,mailer:m,now,heading:'Bonjour'});assert.equal(result.recipientCount,2,JSON.stringify(result));assert.equal(result.status,'sent');assert.deepEqual(sent.map(x=>x.email),people.map(p=>p.email));
 await deliverMarketWatchEmails(db,{job,occurrence:'2027-01-06',report:jan,mailer:m,now,heading:'Bonjour'});assert.equal(sent.length,2);
 const blocked=await deliverMarketWatchEmails(db,{job,occurrence:'2027-01-05',report:jan,mailer:m,now,allowRecipient:p=>p.id===100});assert.equal(blocked.status,'failed');assert.equal(sent.length,2);
});
test('Veille : envoi incertain non réémis, autre destinataire livré, erreur d’autorisation réessayable',async()=>{
 const db=dbFixture(people),attempts=[];const m=mailer(async p=>{attempts.push(p.email);if(p.email===people[0].email)throw Object.assign(Error('unknown'),{status:502});return 'test';});
 const args={job,occurrence:'2027-01-05',report:jan,mailer:m,now,heading:'Bonjour'};
 const result=await deliverMarketWatchEmails(db,args);assert.equal(result.status,'failed');assert.equal(result.recipientCount,1,JSON.stringify(result));assert.match(result.error,/non confirmé/);await deliverMarketWatchEmails(db,args);assert.equal(attempts.length,2);
 const retry=dbFixture(people);let block=true;const m2=mailer(async()=>{if(block)throw Object.assign(Error('auth'),{status:409});return 'ok';});assert.equal((await deliverMarketWatchEmails(retry,{...args,mailer:m2})).status,'failed');block=false;assert.equal((await deliverMarketWatchEmails(retry,{...args,mailer:m2})).status,'sent');
});
class Element{constructor(tag){this.tagName=tag;this.textContent='';this.children=[];this.attrs={};this.style={};this.options=[];this.value='';this.open=false;this.classList={add:()=>{}};}append(...nodes){this.children.push(...nodes);}replaceChildren(...nodes){this.children=nodes;if(this.tagName==='select')this.value=nodes[0]?.value||'';}setAttribute(k,v){this.attrs[k]=String(v);}createTHead(){const e=new Element('thead');this.append(e);return e;}createTBody(){const e=new Element('tbody');this.append(e);return e;}insertRow(){const e=new Element('tr');this.append(e);return e;}insertCell(){const e=new Element('td');this.append(e);return e;}add(o){this.children.push(o);if(!this.value)this.value=o.value;}showModal(){this.open=true;}close(){this.open=false;}focus(){}}
const all=e=>[e,...(e.children||[]).flatMap(all)];
test('UI du chiffre : ampoules seulement sur les taux en baisse, détail daté, montant calculé et période partielle',async()=>{
 const saved=globalThis.document,oldOption=globalThis.Option;globalThis.document={createElement:t=>new Element(t)};globalThis.Option=class {constructor(text,value){this.textContent=text;this.value=value;this.children=[];}};
 const container=new Element('div');const data=[{month:'2026-12',rates:[{rate:550,cents:10000},{rate:2000,cents:8000},{rate:1000,cents:6000},{rate:210,cents:4000}],period:{from:'2026-12-01',to:'2026-12-30'},includesOpenDays:true},{month:'2025-12',rates:[{rate:550,cents:12000},{rate:2000,cents:11000},{rate:1000,cents:6500},{rate:210,cents:3000}]}];
 try{await renderEconomicIndicators({container,api:async path=>path.endsWith('market-watch')?report:path.includes('detail=mdl')?{}:path.includes('reference=')?null:data,isAdmin:false,isCurrent:()=>true});
 const comparison=all(container).filter(e=>e.tagName==='select')[1];comparison.value='-12';comparison.onchange();const ideas=all(container).filter(e=>e.className==='btn small economic-market-watch');assert.equal(ideas.length,3);assert(ideas.every(e=>e.attrs['aria-haspopup']==='dialog'));const dialog=all(container).find(e=>e.tagName==='dialog');
 ideas.find(e=>e.title.includes('5,5')).onclick();assert(dialog.open);assert(all(dialog).some(e=>e.textContent.includes('Nutergia')));assert(all(dialog).some(e=>e.textContent.includes('période partielle')));assert(all(dialog).some(e=>e.textContent.includes('30/12/2026')));assert(all(dialog).some(e=>e.tagName==='a'&&e.rel==='noopener noreferrer'));
 dialog.close();ideas.find(e=>e.title.includes('20 %')).onclick();assert(all(dialog).some(e=>e.textContent.includes('Respire')));dialog.close();ideas.find(e=>e.title.includes('10 %')).onclick();assert(all(dialog).some(e=>e.textContent.includes('Pas de recommandation de marques')));
 }finally{globalThis.document=saved;globalThis.Option=oldOption;}
});

test('API de veille : même droit de lecture que les indicateurs, aucun accès aux chiffres ni écriture',async t=>{
 const {registerEconomicIndicators}=await import('../economic-indicators.mjs');const express=(await import('express')).default;const app=express();let current={role:'employee',rights:[]},calls=0;
 const pass=(req,res,next)=>next(),fail=(status,message)=>Object.assign(Error(message),{status});
 registerEconomicIndicators({app,db:{query(){throw Error('unexpected finance query');}},auth:(req,res,next)=>{if(!current)return next(fail(401,'Connexion requise'));req.auth=current;next();},ready:pass,admin:pass,csrf:pass,fail,uploadParser:express.json(),marketWatchReader:async()=>{calls++;return report;}});
 app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));const server=app.listen(0,'127.0.0.1');t.after(()=>server.close());await new Promise(r=>server.once('listening',r));const url='http://127.0.0.1:'+server.address().port+'/api/economic-indicators/market-watch';
 current=null;assert.equal((await fetch(url)).status,401);current={role:'employee',rights:[]};assert.equal((await fetch(url)).status,403);assert.equal(calls,0);current={role:'employee',rights:['Indicateurs économiques']};const res=await fetch(url);assert.equal(res.status,200);assert.equal((await res.json()).edition,'2026-12');assert.equal(calls,1);assert.equal((await fetch(url,{method:'POST'})).status,404);
});
