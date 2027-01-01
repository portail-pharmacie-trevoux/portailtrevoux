import test from 'node:test';
import assert from 'node:assert/strict';
import {renderQuality} from '../public/quality.js';

class Element{
 constructor(tag){this.tagName=tag;this.children=[];this.attributes={};this._text='';this.className='';this.style={};}
 set textContent(value){this._text=String(value);this.children=[];}
 get textContent(){return this._text+this.children.map(child=>child.textContent).join('');}
 append(...children){this.children.push(...children);}
 replaceChildren(...children){this.children=children;this._text='';}
 setAttribute(name,value){this.attributes[name]=String(value);}
 contains(element){return this===element||this.children.some(child=>child.contains(element));}
}
const names=grid=>grid.children.map(button=>button.textContent);
test('Démarche qualité : ressources avant bilan, suivis du froid en première ligne et icônes distinctes',async t=>{
 const previous=globalThis.document;globalThis.document={createElement:tag=>new Element(tag)};t.after(()=>{globalThis.document=previous;});
 const container=new Element('main'),calls=[];let procedures=0;
 const api=async(path,method='GET')=>{calls.push([path,method]);if(path.startsWith('/api/quality/cold-chain?month='))return {operator:'Compte de test',pending:[],completed:[]};assert.equal(path,'/api/quality/services');return {services:[],people:[],isAdmin:false,year:2027};};
 const options={container,api,onOpenProcedures:()=>{procedures++;}};
 renderQuality(options);
 const [resources,bilan,followups]=container.children;
 assert.equal(resources.className,'quality-hub quality-hub-resources');
 assert.deepEqual(names(resources),['Procédures','Référents services']);
 assert.match(bilan.textContent,/Bilan qualité de l’officine/);
 assert.equal(bilan.children[2].children.length,5);
 assert.equal(followups.className,'quality-hub');
 assert.deepEqual(names(followups),[
  'Suivi de la chaîne du froid','Suivi des relevés de température',
  'Suivi des alertes sanitaires et retraits de lots','Suivi des erreurs de délivrance',
  'Suivi des appels aux prescripteurs','Suivi des rejets tiers payant',
  'Suivi des entretiens officinaux','Suivi des formations'
 ]);
 const buttons=[...resources.children,...followups.children];
 const icons=buttons.map(button=>{assert.equal(button.tagName,'button');assert.equal(button.type,'button');assert.equal(button.children[0].attributes['aria-hidden'],'true');assert.match(button.children[0].innerHTML,/<svg /);assert.ok(button.children[1].textContent);return button.children[0].innerHTML;});
 assert.equal(new Set(icons).size,buttons.length);
 resources.children[0].onclick();assert.equal(procedures,1);
 followups.children[0].onclick();
 for(let i=0;i<50&&!container.textContent.includes('Collaborateur connecté');i++)await new Promise(r=>setTimeout(r,10));
 assert.match(container.textContent,/Suivi de la chaîne du froid/);assert.match(container.textContent,/Réception back office/);assert.match(container.textContent,/Transfert au frigo/);
 assert.equal(calls.length,1);assert.match(calls[0][0],/^\/api\/quality\/cold-chain\?month=/);
 container.children[0].children[0].onclick();assert.deepEqual(names(container.children[0]),['Procédures','Référents services']);
 calls.length=0;
 container.children[0].children[1].onclick();await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(calls,[['/api/quality/services','GET']]);assert.match(container.textContent,/Référents services/);
 container.children[0].onclick();assert.equal(container.children[1].className,'quality-snapshot');
 renderQuality({...options,canAccessProcedures:false});
 assert.deepEqual(names(container.children[0]),['Référents services']);
});
