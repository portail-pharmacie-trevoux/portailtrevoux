import test from 'node:test';
import assert from 'node:assert/strict';
import {workMinutes} from '../public/schedule-model.js';
import {weekComparisonChoices,defaultWeekComparisonId,templateWorkTotals,formatWeeklyDifference,mountWeeklyComparison} from '../public/schedule-week-comparison.js';
import {readFileSync} from 'node:fs';

const templates=[{id:15,name:'Semaine B'},{id:12,name:'Semaine A'},{id:20,name:'Congés été'},{id:30,name:'Semaine type C'}];
const reference={id:12,people:[{id:1},{id:2},{id:3}],entries:[
 {userId:1,weekday:0,kind:'mixte',slots:[['08:30','12:30'],['13:00','16:00']],slotKinds:['travail','reunion'],postIds:[11,null]},
 {userId:1,weekday:1,kind:'travail',slots:[['08:30','16:30']],postIds:[25]},
 {userId:1,weekday:2,kind:'formation',slots:[['08:30','12:30']]},
 {userId:1,weekday:3,kind:'ecole_cfa',slots:[['08:30','12:30']]},
 {userId:2,weekday:0,kind:'repos',slots:[]},
 {userId:99,weekday:0,kind:'travail',slots:[['08:30','11:30']]}
]};
test('A/B models are selected explicitly by name, not by their order or other named templates',()=>{
 assert.deepEqual(weekComparisonChoices(templates),[{id:'12',letter:'A',label:'Sem. A'},{id:'15',letter:'B',label:'Sem. B'}]);
 assert.deepEqual(weekComparisonChoices([{id:2,name:' sem. A '},{id:3,name:'SEMAINE TYPE B'},{id:4,name:'A'}]).map(c=>c.label),['Sem. A · #2','Sem. A · #4','Sem. B']);
 assert.deepEqual(weekComparisonChoices([{id:1,name:'Congés'}]),[]);
});
test('Odd ISO week numbers default to A and even week numbers to B, with no arbitrary fallback',()=>{
 const choices=weekComparisonChoices(templates);
 for(let week=1;week<=53;week++)assert.equal(defaultWeekComparisonId(choices,week),week%2?'12':'15');
 assert.equal(defaultWeekComparisonId(choices,53,'2026-12-28'),'15');
 assert.equal(defaultWeekComparisonId(choices,1,'2027-01-04'),'12');
 assert.equal(defaultWeekComparisonId(choices,2,'2027-01-11'),'15');
 assert.equal(defaultWeekComparisonId(choices,53,'2032-12-27'),'12');
 assert.equal(defaultWeekComparisonId(choices,0),'');
 assert.equal(defaultWeekComparisonId(choices,54),'');
 assert.equal(defaultWeekComparisonId(choices,undefined),'');
 assert.equal(defaultWeekComparisonId(weekComparisonChoices([{id:1,name:'Semaine B'}]),1),'');
 assert.equal(defaultWeekComparisonId(weekComparisonChoices([{id:1,name:'Semaine A'},{id:2,name:'A'}]),1),'');
});
test('Reference vs current work minutes count all posts, training, CFA, meetings; exclude every absence and ignore old manually stored totals',()=>{
 const actual=[
  {kind:'mixte',slots:[['08:30','12:30'],['13:00','16:00']],slotKinds:['maladie','travail'],actualMinutes:420,postIds:[null,2]},
  {kind:'mixte',slots:[['08:30','11:00'],['11:00','12:30'],['14:00','17:00']],slotKinds:['absence_injustifiee','travail','reunion'],durations:[{kind:'maladie',minutes:30}]},
  {kind:'formation',slots:[['08:30','12:30']]},
  {kind:'ecole_cfa',slots:[['08:30','12:30']]},
  ...['conge','recuperation','repos','absence','absence_injustifiee','maladie'].map(kind=>({kind,slots:[['08:30','12:30']],durations:[{kind,minutes:60}]}))
 ];
 const totals=templateWorkTotals(reference);
 assert.equal(totals.get('1'),23*60);
 assert.equal(totals.get('2'),0);
 assert.equal(totals.has('3'),false);
 assert.equal(totals.has('99'),false);
 const worked=actual.reduce((total,e)=>total+workMinutes(e),0);
 assert.equal(worked,15.5*60);
 assert.equal(formatWeeklyDifference(worked-totals.get('1')),'− 7 h 30');
 assert.equal(formatWeeklyDifference(90),'+ 1 h 30');
 assert.equal(formatWeeklyDifference(0),'0 h');
 assert.equal(formatWeeklyDifference(-45),'− 0 h 45');
});

class FakeElement{
 constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.attributes={};this.value='';this.hidden=false;this.textContent='';}
 append(...nodes){this.children.push(...nodes);}
 setAttribute(key,value){this.attributes[key]=value;}
 removeAttribute(key){delete this.attributes[key];if(key==='data-difference')delete this.dataset.difference;}
}
test('Selector under weekly total updates only comparisons; missing references, rapid switches and read failures are safe',async t=>{
 const old=globalThis.document;globalThis.document={createElement:tag=>new FakeElement(tag)};t.after(()=>{globalThis.document=old;});
 const header=new FakeElement('th'),cells=[1,2,3].map(()=>new FakeElement('td')),calls=[],pending=new Map(),selections=[];
 let current=true;
 const select=mountWeeklyComparison({header,rows:[
  {cell:cells[0],userId:1,total:18*60+45},{cell:cells[1],userId:2,total:30},{cell:cells[2],userId:3,total:0}
 ],templates,api:(...args)=>{calls.push(args);return new Promise((resolve,reject)=>pending.set(args[0],{resolve,reject}));},isCurrent:()=>current,onSelection:id=>selections.push(id)});
 assert.equal(header.children[0],select);assert.deepEqual(select.children.map(o=>o.textContent),['Comparer à…','Sem. A','Sem. B']);
 assert.ok(cells.every(cell=>cell.children[0].hidden));
 select.value='12';const a=select.onchange();
 assert.deepEqual(calls,[['/api/schedule-templates/12']]);
 pending.get(calls[0][0]).resolve(reference);await a;
 const [alice,bob,other]=cells.map(cell=>cell.children[0]);
 assert.equal(alice.children[0].textContent,'Écart : − 4 h 15');assert.equal(alice.children[1].textContent,'Prévu : 23 h');assert.equal(alice.dataset.difference,'negative');
 assert.equal(bob.children[0].textContent,'Écart : + 0 h 30');assert.equal(bob.dataset.difference,'positive');
 assert.equal(other.children[0].textContent,'Non renseigné');
 select.value='15';const slow=select.onchange();
 select.value='12';const fast=select.onchange();
 pending.get('/api/schedule-templates/12').resolve(reference);await fast;
 pending.get('/api/schedule-templates/15').resolve({...reference,id:15,entries:[]});await slow;
 assert.equal(alice.children[0].textContent,'Écart : − 4 h 15');
 select.value='15';const bad=select.onchange();pending.get('/api/schedule-templates/15').reject(Error('Network'));await bad;
 assert.equal(alice.children[0].textContent,'Indisponible');assert.equal(alice.dataset.difference,undefined);
 select.value='';await select.onchange();assert.ok(cells.every(cell=>cell.children[0].hidden));
 select.value='12';const stale=select.onchange();current=false;pending.get('/api/schedule-templates/12').resolve(reference);await stale;
 assert.equal(alice.children[0].textContent,'Calcul…');
 assert.ok(calls.every(call=>call.length===1&&call[0].startsWith('/api/schedule-templates/')));
 assert.deepEqual(selections,['12','15','12','15','','12']);
});
test('Automatic comparison loads immediately and manual selection (including no comparison) takes precedence per week',async t=>{
 const old=globalThis.document;globalThis.document={createElement:tag=>new FakeElement(tag)};t.after(()=>{globalThis.document=old;});
 const byWeek=new Map(),calls=[];
 const mount=(week,weekNumber)=>{
  const cell=new FakeElement('td');
  return mountWeeklyComparison({header:new FakeElement('th'),rows:[{cell,userId:1,total:18*60+45}],templates,
   api:async path=>{calls.push(path);return {...reference,id:Number(path.split('/').pop())};},
   isCurrent:()=>true,weekNumber,weekStart:week,selectedId:byWeek.get(week),onSelection:id=>byWeek.set(week,id)});
 };
 const week53=mount('2026-12-28',53);
 assert.equal(week53.value,'15');
 assert.equal(calls.at(-1),'/api/schedule-templates/15');
 const week1=mount('2027-01-04',1);
 assert.equal(week1.value,'12');
 week1.value='15';await week1.onchange();
 assert.equal(mount('2027-01-04',1).value,'15');
 assert.equal(mount('2027-01-11',2).value,'15');
 assert.equal(mount('2027-01-18',3).value,'12');
 week1.value='';await week1.onchange();
 assert.equal(mount('2027-01-04',1).value,'');
 assert.equal(mount('2026-12-28',53).value,'15');
});
test('Weekly grid keeps the independent template paste action and restricts comparison to admins',()=>{
 const source=readFileSync(new URL('../public/schedule-review.js',import.meta.url),'utf8');
 assert.match(source,/const comparisonByWeek=new Map\(\)/);
 assert.match(source,/total\+=workMinutes\(entry\)/);
 assert.match(source,/if\(user\.role==='admin'\)mountWeeklyComparison\(\{/);
 assert.match(source,/header:grid\.tHead\.rows\[0\]\.cells\[8\]/);
 assert.ok(source.includes("weekNumber:Number(isoWeek(monday).split('-W')[1]),weekStart:week"));
 assert.match(source,/selectedId:comparisonByWeek\.get\(week\)/);
 assert.match(source,/onSelection:id=>comparisonByWeek\.set\(week,id\)/);
 assert.match(source,/save\('\/apply-template'/);
});
