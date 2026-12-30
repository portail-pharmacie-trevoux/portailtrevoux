import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createScheduleDayNavigator} from '../public/schedule-review.js';

const chromium='/usr/bin/chromium';
const browserInstalled=existsSync(chromium)&&existsSync('/usr/lib/chromium/chromium');
test('Navigation du jour : le clic conserve la référence du champ déplacé, y compris au changement d’année',()=>{
 const changes=[],calls=[];let active='Semaine',moved=false,focusCount=0,queries=0;
 const picker={value:'2026-12-30',dispatchEvent(event){
   assert.equal(event.type,'change');assert.equal(active,'Jour');changes.push(this.value);
 },focus(){focusCount++;}};
 const panel={querySelector(selector){
   assert.equal(selector,'[data-field="Date"]');queries++;return moved?null:picker;
 }};
 const open=createScheduleDayNavigator([{name:'Jour',panel,button:{click(){active='Jour';calls.push(picker.value);}}}]);
 // The toolbar now owns the input, so panel.querySelector would return null.
 moved=true;
 for(const day of ['2026-12-30','2027-01-01','2027-01-03','2027-01-04']){
   active='Semaine';open(day);assert.equal(picker.value,day);
 }
 assert.equal(queries,1);assert.deepEqual(changes,calls);assert.equal(focusCount,4);
 assert.deepEqual(changes,['2026-12-30','2027-01-01','2027-01-03','2027-01-04']);
});

test('Scalingo : les en-têtes de semaine ouvrent la date exacte après déplacement du sélecteur dans la navigation',{skip:!browserInstalled},async t=>{
 const app=express();
 const driver=String.raw`<!doctype html><meta charset="utf-8"><main id="content"></main><script type="module">
 import {renderModuleReview} from '/module-review.js';
 const check=(ok,message)=>{if(!ok)throw Error(message);};
 const until=async predicate=>{for(let i=0;i<200;i++){if(predicate())return;await new Promise(r=>setTimeout(r,20));}throw Error('Délai dépassé : '+document.body.textContent.slice(0,250));};
 const requests=[],people=[{id:1,name:'Admin fixture',job:'Pharmacien'},{id:2,name:'Collaborateur fixture',job:'Préparateur'}];
 const api=async path=>{
   // Reproduce network delivery: the date inputs have been reparented by the time the table renders.
   await new Promise(resolve=>setTimeout(resolve,5));
   if(path.startsWith('/api/schedule?')){
     requests.push(path);const week=new URL(path,location.href).searchParams.get('week');
     return {week,people,entries:people.map(p=>({userId:p.id,day:'2027-01-01',kind:'travail',slots:[['08:30','12:30']],postIds:[null],comments:[]})),lockedDays:{},revision:1,canEdit:true,draftEntryCount:2,publishedAt:null};
   }
   return [];
 };
 try{
  renderModuleReview(document.querySelector('#content'),'Emplois du temps',{api,user:{id:1,role:'admin',name:'Admin fixture'},editScheduleDay(){},paintSchedulePost(){},scheduleLabels:{travail:'Travail'}});
  const tab=name=>[...document.querySelectorAll('nav[aria-label="Rubriques du module"] button')].find(button=>button.textContent===name);
  const weekPicker=()=>document.querySelector('nav input[data-field="Semaine"]');
  const dayPicker=()=>document.querySelector('nav input[data-field="Date"]');
  const weekly=()=>[...document.querySelectorAll('.schedule-table')].find(table=>!table.closest('.module-review-panel > div').hidden&&table.tHead?.rows[0]?.cells.length===9);
  await until(()=>weekPicker()&&dayPicker());check(dayPicker().closest('nav'),'Date non déplacée dans la navigation');
  async function open(week,index,expected){
    tab('Semaine').click();
    weekPicker().value=week;weekPicker().dispatchEvent(new Event('change'));
    await until(()=>weekly()?.tHead.rows[0].cells[index+1]?.querySelector('button'));
    const control=weekly().tHead.rows[0].cells[index+1].querySelector('button');
    if(!control)throw Error('En-tête de jour manquant');
    check(control.type==='button','Le jour doit être un bouton');
    control.click();
    await until(()=>tab('Jour').getAttribute('aria-pressed')==='true'&&dayPicker().value===expected&&[...document.querySelectorAll('.schedule-timeline')].some(t=>!t.closest('.module-review-panel > div').hidden));
    check(dayPicker().value===expected,'Date incorrecte : '+dayPicker().value+' au lieu de '+expected);
    const heading=[...document.querySelectorAll('.module-review-panel > div')].find(p=>!p.hidden).querySelector('h3').textContent;
    check(heading===new Intl.DateTimeFormat('fr-FR',{dateStyle:'full',timeZone:'UTC'}).format(new Date(expected+'T12:00:00Z')),'Titre de journée incorrect : '+heading);
  }
  await open('2026-W53',4,'2027-01-01');
  check(requests.some(p=>p.includes('week=2026-12-28')),'Semaine ISO 53 non chargée');
  await open('2026-W53',6,'2027-01-03');
  await open('2027-W01',0,'2027-01-04');
  check(requests.some(p=>p.includes('week=2027-01-04')),'Semaine ISO 1 non chargée');
  document.body.dataset.result='passed';
 }catch(error){document.body.dataset.result='failed';document.body.dataset.error=error.message;}
 </script>`;
 app.get('/',(req,res)=>res.type('html').send(driver));
 app.use(express.static(new URL('../public',import.meta.url).pathname));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));t.after(()=>server.close());
 const profile=await mkdtemp(join(tmpdir(),'portail-day-navigation-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const child=spawn(chromium,['--headless','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--disable-sync','--user-data-dir='+profile,'--remote-debugging-port=0'],{stdio:['ignore','ignore','pipe']});t.after(()=>child.kill());
 const debuggerUrl=await new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(Error('Chromium debugger did not start')),10000);child.stderr.on('data',chunk=>{log+=chunk;const match=log.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(match){clearTimeout(timer);resolve(match[1]);}});child.on('error',reject);});
 const ws=new WebSocket(debuggerUrl);await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});t.after(()=>ws.close());
 let sequence=0;const pending=new Map();ws.onmessage=e=>{const message=JSON.parse(e.data);const waiter=pending.get(message.id);if(waiter){pending.delete(message.id);message.error?waiter.reject(Error(message.error.message)):waiter.resolve(message.result);}};
 const command=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params,sessionId}));});
 const {targetId}=await command('Target.createTarget',{url:'http://127.0.0.1:'+server.address().port+'/'});
 const {sessionId}=await command('Target.attachToTarget',{targetId,flatten:true});
 let result;for(let attempt=0;attempt<5;attempt++){try{result=await command('Runtime.evaluate',{expression:`new Promise(resolve=>{const start=Date.now();const timer=setInterval(()=>{if(document.body?.dataset.result||Date.now()-start>10000){clearInterval(timer);resolve({result:document.body?.dataset.result,error:document.body?.dataset.error});}},50);})`,awaitPromise:true,returnByValue:true},sessionId);break;}catch(error){if(!/navigated|context|closed/i.test(error.message))throw error;await new Promise(resolve=>setTimeout(resolve,100));}}
 assert.equal(result.result?.value?.result,'passed',JSON.stringify(result.result?.value));
});
