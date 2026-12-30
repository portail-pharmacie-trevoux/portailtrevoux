import test from 'node:test';
import assert from 'node:assert/strict';
import {renderNewsAutomations} from '../public/news-automations.js';
class Element{
 constructor(tag){this.tagName=tag;this.textContent='';this.children=[];this.attrs={};this.hidden=false;this.disabled=false;this.handlers={};this.classList={toggle:()=>{}};}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(key,value){this.attrs[key]=String(value);}
 getAttribute(key){return this.attrs[key]??null;}
 addEventListener(key,handler){this.handlers[key]=handler;}
 focus(){}
}
const all=e=>[e,...(e.children||[]).flatMap(all)];
const find=(e,fn)=>all(e).find(fn);
const config={frequency:'monthly',time:'08:00',startDate:'2026-11-01',monthEnd:false,text:'Rappel fixture',canArchive:true,priority:'normal',audience:{mode:'all',userIds:[],serviceIds:[]}};
test('Each automation has its own persistent switch and inline expandable editor; adding stays above the list',async()=>{
 const originalDocument=globalThis.document,originalWindow=globalThis.window;
 const head=new Element('head');globalThis.document={head,querySelector:()=>null,createElement:tag=>new Element(tag)};globalThis.window={confirm:()=>true};
 const container=new Element('div');
 const jobs=[{id:'one',name:'Challenges',kind:'challenges',enabled:true,revision:1,config:structuredClone(config),next:'2027-01-01T08:00:00'},{id:'two',name:'Merchandising',kind:'merch-free',enabled:true,revision:1,config:structuredClone(config),next:'2027-01-25T08:00:00'}];
 const calls=[];
 const api=async(path,method,body)=>{
  calls.push({path,method,body});
  if(!method)return structuredClone({jobs,people:[],services:[],history:[],variables:[],runtime:{enabled:true,lastCheck:'2026-12-30T09:00:00Z'}});
  if(method==='PATCH'){const job=jobs.find(j=>path.endsWith('/'+j.id+'/status'));assert(job);assert.equal(body.revision,job.revision);job.enabled=body.enabled;job.revision++;job.next=job.enabled?'2027-01-01T08:00:00':null;return {id:job.id,enabled:job.enabled,revision:job.revision,next:job.next};}
  if(method==='PUT'){const job=jobs.find(j=>path.endsWith('/'+j.id));assert.equal(body.revision,job.revision);assert.equal(body.enabled,job.enabled);job.config=body.config;job.name=body.name;job.revision++;return {id:job.id,revision:job.revision};}
  throw Error(path);
 };
 try{
  await renderNewsAutomations({container,api});
  const rows=()=>all(container).filter(e=>e.className==='news-automation-row');
  const getSwitch=row=>find(row,e=>e.attrs?.role==='switch');
  const expand=row=>find(row,e=>e.className==='btn small news-automation-expand');
  const [one,two]=rows();assert(one&&two);
  assert(find(container,e=>e.textContent==='Ajouter une programmation'));assert(!find(container,e=>e.textContent==='Mettre en pause'));assert(!find(container,e=>e.textContent==='Modifier'));
  const first=getSwitch(one),second=getSwitch(two);assert.equal(first.textContent,'ON');assert.equal(second.textContent,'ON');
  assert.equal(expand(one).textContent,'+');await expand(one).onclick();assert.equal(expand(one).textContent,'−');assert.equal(expand(one).attrs['aria-expanded'],'true');
  const form=find(one,e=>e.tagName==='form');assert(form);assert(!find(two,e=>e.tagName==='form'));
  const nameInput=find(form,e=>e.tagName==='input'&&e.maxLength===120);nameInput.value='Challenges modifiés';form.handlers.input();
  await first.onclick();assert.equal(first.textContent,'OFF');assert.equal(first.attrs['aria-checked'],'false');assert.equal(second.textContent,'ON');assert.equal(nameInput.value,'Challenges modifiés');assert.equal(jobs[0].revision,2);
  assert.equal(calls.find(c=>c.method==='PATCH').path,'/api/news/automations/one/status');
  await form.onsubmit({preventDefault(){}});assert.equal(jobs[0].name,'Challenges modifiés');assert.equal(jobs[0].enabled,false);assert.equal(jobs[1].enabled,true);
  assert.equal(expand(rows()[0]).textContent,'+');assert.equal(getSwitch(rows()[0]).textContent,'OFF');
  await find(container,e=>e.textContent==='Ajouter une programmation').onclick();assert(find(container,e=>e.className==='news-automation-new-editor'&&!e.hidden));assert(find(container,e=>e.textContent==='Nouvelle programmation'));
 }finally{
  if(originalDocument===undefined)delete globalThis.document;else globalThis.document=originalDocument;
  if(originalWindow===undefined)delete globalThis.window;else globalThis.window=originalWindow;
 }
});

test('Veille mensuelle : ligne e-mail, sélection de destinataires et options limitées',async()=>{
 const originalDocument=globalThis.document,originalWindow=globalThis.window;
 globalThis.document={head:new Element('head'),querySelector:()=>null,createElement:tag=>new Element(tag)};globalThis.window={confirm:()=>true};
 const container=new Element('div'),job={id:'builtin-market-watch',kind:'market-watch',name:'Veille e-mail',enabled:false,revision:1,config:{...structuredClone(config),audience:{mode:'default',userIds:[],serviceIds:[]}},next:null};
 try{
 await renderNewsAutomations({container,api:async(path)=>{if(path==='/api/stock-watch/automation')throw Error('indisponible');return {jobs:[job],runtime:{enabled:true},history:[],people:[{id:10,name:'A'},{id:11,name:'B'}],services:[],variables:[]};}});
 assert(find(container,e=>e.textContent==='Destinataires : À configurer (collaborateurs sélectionnés)'));
 assert(find(container,e=>e.textContent==='Prochain envoi : — · e-mail'));
 await find(container,e=>e.className==='btn small news-automation-expand').onclick();
 assert(find(container,e=>e.textContent.startsWith('Rapport par e-mail uniquement')));const options=all(container).filter(e=>e.tagName==='option');assert(options.find(e=>e.value==='daily').disabled);assert(options.find(e=>e.value==='all').disabled);assert(!options.find(e=>e.value==='users').disabled);
 }finally{globalThis.document=originalDocument;globalThis.window=originalWindow;}
});
