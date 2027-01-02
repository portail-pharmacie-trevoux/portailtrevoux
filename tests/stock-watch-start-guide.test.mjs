import test from 'node:test';
import assert from 'node:assert/strict';
import {renderStockWatch} from '../public/stock-watch.js';

class Element {
 constructor(tag){this.tagName=tag;this.textContent='';this.children=[];this.attributes={};}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(key,value){this.attributes[key]=value;}
 querySelector(){return null;}
 createTHead(){const head=new Element('thead');this.append(head);return head;}
 createTBody(){const body=new Element('tbody');this.append(body);return body;}
 insertRow(){const row=new Element('tr');this.append(row);return row;}
 insertCell(){const cell=new Element('td');this.append(cell);return cell;}
}
for(const isAdmin of [false,true])test('Guide de démarrage visible avant les contrôles, admin='+isAdmin,async t=>{
 const oldDoc=globalThis.document;globalThis.document={createElement:tag=>new Element(tag),querySelector:()=>null,head:new Element('head')};
 t.after(()=>{globalThis.document=oldDoc;});
 t.mock.method(globalThis,'setTimeout',()=>0);
 const container=new Element('div'),calls=[];
 await renderStockWatch({container,isAdmin,isCurrent:()=>true,api:async(...args)=>{calls.push(args);return {items:[],canEdit:isAdmin,intervalMinutes:10};}});
 const [guide,controls]=container.children;
 assert.equal(guide.className,'stock-watch-start-guide');
 assert.equal(guide.tagName,'section');
 assert.equal(guide.children[1].tagName,'ol');
 assert.equal(guide.children[1].children.length,4);
 assert.match(guide.children[1].children[1].textContent,/Portail\+ — Veille produits en tension/);
 assert.match(guide.children[1].children[2].textContent,/Ouvrir OCP.*Ouvrir CERP Astera/);
 assert.match(guide.children[1].children[3].textContent,/Activer les contrôles sur ce poste/);
 assert.match(guide.children[2].textContent,/toutes les 10 minutes/);
 assert.equal(controls.className,'stock-watch-controls');
 assert.deepEqual(calls,[['/api/stock-watch']]);
 assert.equal(controls.children[0].hidden,!isAdmin);
 assert.equal(controls.children[1].children.length,isAdmin?2:1);
});
