import test from 'node:test';
import assert from 'node:assert/strict';
import {renderColdChain} from '../public/quality-cold-chain.js';
class Element{
 constructor(tag){this.tagName=tag;this.children=[];this.attributes={};this._text='';this.value='';this.className='';}
 set textContent(value){this._text=String(value);this.children=[];}
 get textContent(){return this._text+this.children.map(child=>child.textContent).join('');}
 append(...children){this.children.push(...children);}
 replaceChildren(...children){this.children=children;this._text='';}
 setAttribute(name,value){this.attributes[name]=String(value);}
 contains(element){return this===element||this.children.some(child=>child.contains(element));}
}
const find=(root,predicate)=>predicate(root)?root:root.children.map(child=>find(child,predicate)).find(Boolean);
const all=(root,predicate)=>[...(predicate(root)?[root]:[]),...root.children.flatMap(child=>all(child,predicate))];
const wait=async predicate=>{for(let i=0;i<50;i++){if(predicate())return;await new Promise(r=>setTimeout(r,5));}throw Error('UI timeout');};
test('Écran chaîne du froid : saisie et historique entre deux collaborateurs',async t=>{
 const previous=globalThis.document;globalThis.document={createElement:tag=>new Element(tag)};t.after(()=>{globalThis.document=previous;});
 const root=new Element('main'),writes=[];let operator='Alice',pending=[],completed=[],back=0;
 const api=async(path,method='GET',body)=>{
  if(method==='GET')return {operator,pending,completed};
  writes.push({path,body,operator});
  if(path==='/api/quality/cold-chain'){pending=[{id:1,order_source:body.source,order_note:body.note,received_at:'2027-01-04T07:30:00Z',received_by_name:operator}];return pending[0];}
  assert.equal(path,'/api/quality/cold-chain/1/transfer');const row={...pending[0],transferred_at:'2027-01-04T07:42:00Z',transferred_by_name:operator};pending=[];completed=[row];return row;
 };
 const render=()=>renderColdChain({container:root,api,onBack:()=>{back++;}});render();
 await wait(()=>root.textContent.includes('Collaborateur connecté : Alice'));
 assert.match(root.textContent,/1\. Réception back office/);assert.match(root.textContent,/2\. Transfert au frigo/);
 const receiveIcon=find(root,e=>e.className==='cold-chain-step-icon cold-chain-step-icon-receive'),transferIcon=find(root,e=>e.className==='cold-chain-step-icon cold-chain-step-icon-transfer');
 assert.ok(receiveIcon&&transferIcon);assert.equal(receiveIcon.attributes['aria-hidden'],'true');assert.equal(transferIcon.attributes['aria-hidden'],'true');assert.match(receiveIcon.innerHTML,/<svg/);assert.match(transferIcon.innerHTML,/<svg/);assert.notEqual(receiveIcon.innerHTML,transferIcon.innerHTML);
 let form=find(root,e=>e.tagName==='form'),select=find(form,e=>e.tagName==='select'),date=find(form,e=>e.type==='date'),time=find(form,e=>e.type==='time');
 const note=find(form,e=>e.tagName==='textarea');assert.ok(note);assert.ok(!note.required);assert.equal(note.maxLength,500);
 assert.match(form.children[1].textContent,/Précision sur la commande \(facultatif\)/);
 assert.match(date.value,/^20\d{2}-\d{2}-\d{2}$/);assert.match(time.value,/^\d{2}:\d{2}$/);
 select.value='grossiste';note.value='Colis du grossiste — BL 456';date.value='2027-01-04';time.value='08:30';
 await form.onsubmit({preventDefault(){}});
 assert.equal(writes.length,1);assert.equal(writes[0].body.source,'grossiste');assert.equal(writes[0].body.note,'Colis du grossiste — BL 456');assert.equal(note.value,'');assert.equal(writes[0].body.date,'2027-01-04');assert.equal(writes[0].body.time,'08:30');assert.ok(writes[0].body.requestId);assert.ok(!('received_by_name' in writes[0].body));
 assert.match(root.textContent,/1 en attente/);assert.equal(find(root,e=>e.className==='cold-chain-step-icon cold-chain-step-icon-transfer'),transferIcon);assert.equal(all(root,e=>e.className.startsWith('cold-chain-step-icon ')).length,2);assert.match(root.textContent,/Reçue le .* par Alice/);
 operator='Bob';render();await wait(()=>root.textContent.includes('Collaborateur connecté : Bob')&&root.textContent.includes('1 en attente'));
 const card=find(root,e=>e.className==='cold-chain-pending-card');form=find(card,e=>e.tagName==='form');date=find(form,e=>e.type==='date');time=find(form,e=>e.type==='time');
 assert.match(card.textContent,/Transfert enregistré par : Bob/);assert.match(card.textContent,/Précision : Colis du grossiste — BL 456/);date.value='2027-01-04';time.value='08:42';
 await form.onsubmit({preventDefault(){}});
 assert.deepEqual(writes[1],{path:'/api/quality/cold-chain/1/transfer',body:{date:'2027-01-04',time:'08:42'},operator:'Bob'});
 assert.equal(all(root,e=>e.className.startsWith('cold-chain-step-icon ')).length,2);assert.match(root.textContent,/0 en attente/);assert.match(root.textContent,/Aucune réception en attente/);assert.match(root.textContent,/12 min/);
 const table=find(root,e=>e.className==='cold-chain-table');assert.ok(table);assert.match(table.textContent,/Alice/);assert.match(table.textContent,/Bob/);assert.match(table.textContent,/Précision : Colis du grossiste — BL 456/);
 assert.equal(all(table,e=>e.tagName==='th').length,6);
 find(root,e=>e.tagName==='button'&&e.textContent==='← Démarche qualité').onclick();assert.equal(back,1);
});
