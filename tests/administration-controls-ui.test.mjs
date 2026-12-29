import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {spawn,spawnSync} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const chromium='/usr/bin/chromium';
const hasChromium=existsSync(chromium)&&spawnSync(chromium,['--version'],{stdio:'ignore'}).status===0;
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const helper=source.slice(0,source.indexOf('function mealIcon'));
assert.match(helper,/installAdministrationControls\(\)/);
for(const [width,height] of [[1280,800],[390,844]])test('Administration : boutons et dialogues '+width+'×'+height,{skip:hasChromium?false:'Chromium executable unavailable'},async t=>{
  const app=express();
  app.use(express.static(new URL('../public',import.meta.url).pathname));
  app.get('/fixture',(req,res)=>res.type('html').send(`<!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/bento-menu.css"></head><body>
  <main><section id="home"><details class="quick-links-admin admin-menu"><summary>Modifier les liens</summary><p>Liens</p></details></section>
  <section id="detail"><div class="panel"><div id="content"></div></div></section></main>
  <script>${helper}</script><script type="module">
  import {renderEmployeeRecord} from '/employee-record.js';
  const check=(ok,message)=>{if(!ok)throw Error(message);};
  const until=async predicate=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,20));}throw Error('UI timeout');};
  const content=document.querySelector('#content');
  const menu=(cls,label)=>{const details=document.createElement('details');details.className='admin-menu '+cls;const summary=document.createElement('summary');summary.textContent=label;const action=document.createElement('button');action.type='button';action.className='btn';action.textContent='Action existante';details.append(summary,action);return {details,action};};
  const btnFor=details=>details.closest('.admin-control-slot').querySelector('.admin-menu-trigger');
  try{
    const cases=[
      ['calendar-tools','Administration'],
      ['hr-settings','Administration'],
      ['order-management','Administration et référent du service'],
      ['news-automation-menu','Administration'],
      ['schedule-admin-panel','Administration'],
      ['calendar-tools','Administration — Sondes']
    ].map(args=>menu(...args));
    cases.forEach(({details})=>content.append(details));
    const review=document.createElement('section');review.className='module-review-panel';const panel=document.createElement('div');const title=document.createElement('h3');title.textContent='Semaine';const reviewCase=menu('module-review-admin','Administration');panel.append(title,reviewCase.details);review.append(panel);content.append(review);
    const direct=document.createElement('button');direct.className='btn small admin-menu-trigger';direct.textContent='Administration';content.append(direct);
    await until(()=>content.querySelectorAll('.admin-control-slot').length===7);
    const triggers=[...content.querySelectorAll('.admin-menu-trigger')];
    const expected=getComputedStyle(direct);
    for(const trigger of triggers){
      const style=getComputedStyle(trigger);
      for(const prop of ['backgroundColor','borderRadius','fontSize','fontWeight','lineHeight','paddingTop','paddingRight'])check(style[prop]===expected[prop],prop+' differs: '+style[prop]+' / '+expected[prop]);
      check(trigger.getBoundingClientRect().height>=44,'Target too small');
      check(trigger.getBoundingClientRect().right<=innerWidth,'Button overflows viewport');
    }
    const home=document.querySelector('#home details');home.querySelector('summary').click();check(home.open&&!home.closest('.admin-control-slot'),'Home disclosure changed');
    for(const {details,action} of [...cases,reviewCase]){
      let actions=0;action.onclick=()=>actions++;
      const trigger=btnFor(details),dialog=details.closest('dialog');
      const before=trigger.getBoundingClientRect();
      trigger.click();check(dialog.open&&details.open,'Dialog did not open');
      check(trigger.getAttribute('aria-expanded')==='true','Expanded state missing');
      action.click();check(actions===1,'Original listener lost');
      check(dialog.getBoundingClientRect().left>=0&&dialog.getBoundingClientRect().right<=innerWidth,'Dialog overflows screen');
      dialog.querySelector('header button').click();
      await until(()=>!dialog.open&&!details.open);
      const after=trigger.getBoundingClientRect();check(Math.abs(before.right-after.right)<1&&Math.abs(before.top-after.top)<1,'Trigger moved');
    }
    const hr=cases[1].details;hr.open=true;
    await until(()=>hr.closest('dialog').open);
    hr.open=false;await until(()=>!hr.closest('dialog').open);
    btnFor(reviewCase.details).click();panel.hidden=true;
    await until(()=>!reviewCase.details.closest('dialog').open);
    // Real employee record: retain the rights-navigation action, without writing any data.
    const person={id:7,firstName:'Test',lastName:'Fictif',job:'Préparateur',active:true,role:'employee',rights:[],editRights:[],permissionsConfigured:true};
    const api=async()=>({person,details:{},detailsRevision:1});
    await renderEmployeeRecord({container:content,api,person,isAdmin:true,onClose(){},onSaved(){},onPayroll(){},universes:['Agenda']});
    await until(()=>content.querySelector('.admin-control-record'));
    const recordMenu=content.querySelector('.employee-record-admin');
    btnFor(recordMenu).click();check(recordMenu.closest('dialog').open,'Record modal did not open');
    [...recordMenu.querySelectorAll('button')].find(button=>button.textContent==='Gérer les droits').click();
    check(!recordMenu.closest('dialog').open&&document.activeElement.id==='employee-permissions','Rights navigation lost');
    await renderEmployeeRecord({container:content,api,person,isAdmin:false,onClose(){},onSaved(){},onPayroll(){},universes:['Agenda']});
    await new Promise(r=>setTimeout(r,0));
    check(!content.querySelector('.admin-menu-trigger'),'Admin control created for non-admin');
    document.body.dataset.result='passed';
  }catch(error){document.body.dataset.result='failed';document.body.dataset.error=error.message;}
  </script></body></html>`));
  const server=app.listen(0);t.after(()=>server.close());
  const profile=await mkdtemp(join(tmpdir(),'portail-admin-chrome-'));t.after(()=>rm(profile,{recursive:true,force:true}));
  const child=spawn(chromium,['--headless','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--disable-sync','--user-data-dir='+profile,'--remote-debugging-port=0'],{stdio:['ignore','ignore','pipe']});t.after(()=>child.kill());
  const debuggerUrl=await new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(Error('Chromium debugger did not start')),10000);child.stderr.on('data',chunk=>{log+=chunk;const match=log.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(match){clearTimeout(timer);resolve(match[1]);}});child.on('error',reject);});
  const ws=new WebSocket(debuggerUrl);await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});t.after(()=>ws.close());
  let sequence=0;const pending=new Map();ws.onmessage=e=>{const message=JSON.parse(e.data);const waiter=pending.get(message.id);if(waiter){pending.delete(message.id);message.error?waiter.reject(Error(message.error.message)):waiter.resolve(message.result);}};
  const command=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params,sessionId}));});
  const {targetId}=await command('Target.createTarget',{url:'about:blank'});
  const {sessionId}=await command('Target.attachToTarget',{targetId,flatten:true});
  await command('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false},sessionId);
  await command('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/fixture'},sessionId);
  const result=await command('Runtime.evaluate',{expression:`new Promise(resolve=>{const start=Date.now();const timer=setInterval(()=>{if(document.body?.dataset.result||Date.now()-start>10000){clearInterval(timer);resolve({result:document.body?.dataset.result,error:document.body?.dataset.error});}},50);})`,awaitPromise:true,returnByValue:true},sessionId);
  assert.equal(result.result?.value?.result,'passed',JSON.stringify(result.result?.value));
});
