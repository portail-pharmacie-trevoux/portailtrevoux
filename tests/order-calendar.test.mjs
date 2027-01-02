import test from 'node:test';
import assert from 'node:assert/strict';
import {scalingoHomepage} from '../scripts/scalingo-retired-calculations-preview.mjs';
import {defaultOrderCalendarPeriod,groupOrderCalendar,openOrderCalendar} from '../public/order-calendar.js';

const row=(id,nextOrder,lastName,firstName='Exemple',extra={})=>({id,nextOrder,lastName,firstName,treatment:'Produit fictif '+id,...extra});
const rows=[
 row(1,'2027-01-05','Zèbre'),row(2,'2027-01-05','Arbre'),row(3,'2026-12-31','Bêta'),
 row(4,'2027-01-04','Alpha'),row(5,'2027-01-04','Suspendu','Fictif',{suspended:true}),
 row(6,'2027-01-06','Déjà commandé','Fictif',{confirmation:{date:'2027-01-02'}}),
 row(7,'2027-01-06','Déjà délivré','Fictif',{delivery:{date:'2027-01-02'}}),
 row(8,'2027-01-09','Sans modification','Fictif',{previousCycle:{confirmation:{date:'2026-12-01'},delivery:{date:'2026-12-02'}}}),
 row(9,'2027-01-10','Hors période'),row(10,'','Sans échéance'),row(11,'2027-02-30','Date invalide')
];
test('Calendrier ISO : échéances enregistrées, période inclusive et tri par date puis identité',()=>{
 const snapshot=structuredClone(rows),model=groupOrderCalendar(rows,'2026-12-31','2027-01-09');
 assert.equal(model.count,5);
 assert.deepEqual(model.weeks.map(({week,year,start,end})=>({week,year,start,end})),[
  {week:53,year:2026,start:'2026-12-28',end:'2027-01-03'},{week:1,year:2027,start:'2027-01-04',end:'2027-01-10'}
 ]);
 assert.deepEqual(model.weeks[1].entries.map(r=>r.lastName),['Alpha','Arbre','Zèbre','Sans modification']);
 assert.equal(model.weeks[1].entries[2].treatment,'Produit fictif 1');
 assert.deepEqual(rows,snapshot);
 assert.equal(groupOrderCalendar(rows,'2027-01-10','2027-01-10').count,1);
 assert.deepEqual(groupOrderCalendar(rows,'2028-01-01','2028-01-31'),{weeks:[],count:0});
 for(const range of [['2027-02-30','2027-03-01'],['2027-01-02','2027-01-01'],['','2027-01-02']])assert.throws(()=>groupOrderCalendar(rows,...range),/période valide/);
 const rollover=groupOrderCalendar([row(12,'2027-01-01','Fictif')],'2027-01-01','2027-01-01');assert.equal(rollover.weeks[0].year,2026);assert.equal(rollover.weeks[0].week,53);
 assert.deepEqual(defaultOrderCalendarPeriod(new Date('2027-01-01T23:30:00Z')),{start:'2027-01-02',end:'2027-01-24'});
});

class Element{
 constructor(tag){this.tagName=tag;this.textContent='';this.children=[];this.parent=null;this.listeners={};this.attributes={};this.open=false;this.disabled=false;this.className='';this.value='';}
 append(...nodes){for(const node of nodes){node.remove();node.parent=this;this.children.push(node);}}
 replaceChildren(...nodes){for(const node of [...this.children])node.remove();this.append(...nodes);}
 remove(){if(this.parent){this.parent.children.splice(this.parent.children.indexOf(this),1);this.parent=null;}}
 setAttribute(k,v){this.attributes[k]=v;}
 addEventListener(k,fn){(this.listeners[k]??=[]).push(fn);}
 dispatch(k){for(const fn of this.listeners[k]??[])fn();}
 showModal(){this.open=true;}
 close(){this.open=false;this.dispatch('close');}
 get isConnected(){return this.tagName==='body'||!!this.parent?.isConnected;}
 all(){return this.children.flatMap(n=>[n,...n.all()]);}
 querySelector(selector){return this.all().find(n=>selector.startsWith('.')&&n.className.split(/\s+/).includes(selector.slice(1)))||null;}
 get text(){return [this.textContent,...this.children.map(n=>n.text)].join(' ');}
}
test('Fenêtre de consultation et impression de la période choisie, après nouvelle vérification MFA',async t=>{
 const oldDoc=globalThis.document,oldWin=globalThis.window;
 const body=new Element('body'),container=new Element('div');body.append(container);
 globalThis.document={body,createElement:tag=>new Element(tag)};
 const printed=[],calls=[];globalThis.window={print(){const sheet=body.querySelector('.order-calendar-print');assert.ok(sheet);printed.push(sheet.text);}};
 t.after(()=>{globalThis.document=oldDoc;globalThis.window=oldWin;});
 let current=true,failure=false,currentRecords=rows;
 const api=async(...args)=>{calls.push(args);if(failure)throw Object.assign(Error('Ente Auth requis'),{code:'MFA_REQUIRED'});return currentRecords;};
 await openOrderCalendar({container,api,isCurrent:()=>current,now:()=>new Date('2027-01-02T10:00:00Z')});
 const dialog=container.querySelector('.order-calendar-dialog');assert.ok(dialog.open);assert.equal(dialog.isConnected,true);
 assert.match(dialog.text,/Semaine 01 · 2027/);assert.doesNotMatch(dialog.text,/Déjà commandé|Suspendu/);
 const [start,end]=dialog.all().filter(n=>n.tagName==='input');
 const print=dialog.all().find(n=>n.tagName==='button'&&n.textContent==='Imprimer la période');assert.ok(!print.disabled);
 start.value='2027-01-05';end.value='2027-01-04';end.dispatch('change');assert.ok(print.disabled);assert.match(dialog.text,/période valide/);
 end.value='2027-01-05';end.dispatch('change');assert.ok(!print.disabled);
 assert.match(dialog.text,/Arbre/);assert.doesNotMatch(dialog.text,/Alpha|Hors période|Sans modification/);
 await print.onclick();assert.equal(printed.length,1);assert.match(printed[0],/Du 05\/01\/2027 au 05\/01\/2027/);assert.match(printed[0],/Arbre.*Zèbre/);assert.doesNotMatch(printed[0],/Alpha|Fermer|Suspendu|Commentaires/);assert.equal(body.querySelector('.order-calendar-print'),null);
 currentRecords=[row(13,'2027-01-05','Nouveau')];await print.onclick();assert.match(printed[1],/Nouveau/);assert.doesNotMatch(printed[1],/Arbre/);
 failure=true;await print.onclick();assert.equal(printed.length,2);assert.match(dialog.text,/Ente Auth requis/);
 assert.equal(calls.length,4);assert.ok(calls.every(c=>c.length===1&&c[0]==='/api/order-planning'));
 dialog.close();assert.equal(container.querySelector('.order-calendar-dialog'),null);assert.equal(dialog.children.length,0);current=false;
 await openOrderCalendar({container,api,isCurrent:()=>current});assert.equal(calls.length,4);
});

test('La page HDS charge la feuille du calendrier et la nouvelle version du script',()=>{
 const home=scalingoHomepage({bento:true});
 assert.match(home,/href="\/order-calendar\.css\?v=20270102-order-calendar"/);
 assert.match(home,/src="\/app\.js\?v=20270102-order-calendar"/);
 assert.doesNotMatch(scalingoHomepage(),/order-calendar\.css/);
});
