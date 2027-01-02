import test from 'node:test';
import assert from 'node:assert/strict';
import {renderOrderTable} from '../public/order-planning.js';

class Element {
 constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.attributes={};this.value='';this.className='';this.textContent='';this.disabled=false;this.required=false;this.parent=null;this.listeners={};this.classList={
  contains:name=>this.className.split(/\s+/).includes(name),
  add:(...names)=>{this.className=[...new Set([...this.className.split(/\s+/).filter(Boolean),...names])].join(' ');},
  remove:(...names)=>{this.className=this.className.split(/\s+/).filter(n=>!names.includes(n)).join(' ');},
  toggle:(name,force)=>{if(force??!this.classList.contains(name))this.classList.add(name);else this.classList.remove(name);}
 };}
 append(...nodes){for(const node of nodes){node.remove();node.parent=this;this.children.push(node);if(this.tagName==='select'&&this.children.length===1)this.value=node.value;}}
 remove(){if(this.parent){this.parent.children.splice(this.parent.children.indexOf(this),1);this.parent=null;}}
 replaceChildren(...nodes){for(const node of [...this.children])node.remove();this.append(...nodes);}
 setAttribute(name,value){this.attributes[name]=String(value);}
 addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);}
 dispatch(type){for(const fn of this.listeners[type]??[])fn();}
 focus(){this.focused=true;}
 reportValidity(){return this.disabled||!this.required||!!this.value;}
 querySelector(selector){
  const prefix=selector.match(/^\[aria-label\^="(.*)"\]$/)?.[1];
  return this.all().find(n=>prefix!==undefined?(n.attributes['aria-label']||'').startsWith(prefix):selector.startsWith('.')&&n.classList.contains(selector.slice(1)))||null;
 }
 all(){return this.children.flatMap(n=>[n,...n.all()]);}
}
test('Bouton en tête, création complète en HDS, classement après enregistrement et aucune création en consultation seule',async t=>{
 const previousDocument=globalThis.document,previousWindow=globalThis.window;
 globalThis.document={createElement:tag=>new Element(tag),querySelector:()=>null};globalThis.window={};
 t.after(()=>{globalThis.document=previousDocument;globalThis.window=previousWindow;});
 const existing={id:1,revision:1,lastName:'Abc',firstName:'Exemple',mode:'grossiste',treatment:'Fictif',frequency:28,nextOrder:'2027-01-03'};
 const writes=[];
 const mount=async (allowed,canManage=false)=>{
  const container=new Element('div'),records=[{...existing}];
  const api=async(path,method,payload)=>{
   if(path==='/api/order-planning/options')return {canTrack:true,canCreate:allowed,canEditDetails:allowed,canManage,...(canManage?{calendarTransfer:'import'}:{})};
   if(path==='/api/order-planning'&&!method)return records;
   writes.push({path,method,payload});if(method==='POST'){const created={...payload,id:2,revision:1};records.push(created);return created;}const id=Number(path.split('/')[3]),index=records.findIndex(r=>r.id===id);records[index]={...records[index],...payload,revision:payload.revision+1};return records[index];
  };
  await renderOrderTable({container,api,isCurrent:()=>true,excelOnly:true,canEdit:false,canManageRecords:allowed});
  return container;
 };
 const noCreate=await mount(false);assert.equal(noCreate.all().some(n=>n.tagName==='button'&&n.textContent==='Ajouter une commande programmée'),false);for(const field of ['NOM','PRÉNOM','TRAITEMENT','COMMENTAIRES'])assert.equal(noCreate.querySelector('[aria-label^="'+field+'"]').disabled,true);assert.equal(noCreate.querySelector('[aria-label^="MODE DE COMMANDE"]').disabled,false);
 const admin=await mount(true,true);
 const adminActions=admin.querySelector('.order-management-actions');
 assert.deepEqual(adminActions.children.filter(n=>n.tagName==='button').map(n=>n.textContent),['Importer depuis Excel','Exporter en Excel']);
 assert.equal(admin.all().some(n=>n.tagName==='button'&&n.textContent.includes('calendrier Render')),false);
 const container=await mount(true),root=container.children[0];
 const add=root.all().find(n=>n.tagName==='button'&&n.textContent==='Ajouter une commande programmée');
 assert.ok(root.children[0].all().includes(add));
 const topActions=root.children[0].all().filter(n=>n.tagName==='button');
 assert.deepEqual(topActions.map(n=>n.textContent),['Ajouter une commande programmée','Passer en mode calendrier']);
 assert.equal(noCreate.all().some(n=>n.tagName==='button'&&n.textContent==='Passer en mode calendrier'),true);
 const list=root.querySelector('.order-plan-list');assert.equal(list.children[0].dataset.orderId,'1');
 add.onclick();const draft=list.children[0];assert.equal(draft.dataset.orderId,'');
 const fields=[['NOM','Zorro'],['PRÉNOM','Exemple'],['TRAITEMENT','Fictif'],['COMMENTAIRES','Note'],['MODE DE COMMANDE','grossiste'],['FRÉQUENCE','28'],['DATE PROCHAINE','2027-02-04']];
 for(const [label,value] of fields){const field=draft.querySelector('[aria-label^="'+label+'"]');assert.equal(field.disabled,false,label);field.value=value;}
 assert.equal(draft.querySelector('[aria-label^="NOM"]').focused,true);
 const save=draft.all().find(n=>n.tagName==='button'&&n.textContent==='Enregistrer');assert.equal(await save.onclick(),true);
 assert.equal(writes.length,1);assert.equal(writes[0].path,'/api/order-planning');assert.equal(writes[0].method,'POST');assert.equal(writes[0].payload.lastName,'Zorro');assert.equal(writes[0].payload.treatment,'Fictif');assert.equal(writes[0].payload.frequency,28);
 assert.deepEqual(list.children.map(n=>n.dataset.orderId),['1','2']);
 assert.equal(draft.querySelector('[aria-label^="DATE PROCHAINE"]').disabled,false);
 // An existing HDS record remains editable after creation for authorized editors.
 for(const [label,value] of [['NOM','Aaron'],['PRÉNOM','Corrigé'],['TRAITEMENT','Fictif corrigé'],['COMMENTAIRES','']]){
  const field=draft.querySelector('[aria-label^="'+label+'"]');assert.equal(field.disabled,false,label);field.value=value;field.dispatch('input');
 }
 assert.equal(save.disabled,false);assert.equal(await save.onclick(),true);
 assert.equal(writes.length,2);assert.equal(writes[1].path,'/api/order-planning/2/schedule');assert.equal(writes[1].method,'PUT');assert.deepEqual(writes[1].payload,{revision:1,lastName:'Aaron',firstName:'Corrigé',treatment:'Fictif corrigé',comments:''});
 assert.deepEqual(list.children.map(n=>n.dataset.orderId),['2','1']);
 assert.equal(draft.querySelector('[aria-label^="NOM · Aaron Corrigé"]').value,'Aaron');assert.equal(draft.querySelector('[aria-label^="PREC DEL · Commande passée · Aaron Corrigé"]').disabled,true);
 assert.equal(draft.querySelector('[aria-label^="DATE PROCHAINE"]').value,'2027-02-04');
});
