import test from 'node:test';
import assert from 'node:assert/strict';
import {renderQuality} from '../public/quality.js';
class Element{
 constructor(tag){this.tagName=tag;this.children=[];this.handlers={};this.attributes={};this._text='';this.className='';this.style={};this.files=[];this.value='';}
 set textContent(value){this._text=String(value);this.children=[];}
 get textContent(){return this._text+this.children.map(child=>child.textContent).join('');}
 append(...children){for(const c of children){c.parent=this;this.children.push(c);}}
 replaceChildren(...children){this.children=[];this._text='';this.append(...children);}
 setAttribute(name,value){this.attributes[name]=String(value);}
 contains(element){return this===element||this.children.some(child=>child.contains(element));}
 addEventListener(event,handler){this.handlers[event]=handler;}
 showModal(){this.open=true;}
 close(){this.open=false;this.handlers.close?.();}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);}
}
const find=(root,predicate)=>predicate(root)?root:root.children.map(child=>find(child,predicate)).find(Boolean);
const wait=async predicate=>{for(let i=0;i<50;i++){if(predicate())return;await new Promise(r=>setTimeout(r,5));}throw Error('UI timeout');};
test('Écran administrateur : aperçu puis confirmation explicite, sans écrasement',async t=>{
 const oldDoc=globalThis.document,oldConfirm=globalThis.confirm;globalThis.document={createElement:tag=>new Element(tag)};t.after(()=>{globalThis.document=oldDoc;globalThis.confirm=oldConfirm;});
 const root=new Element('main'),bundle={format:'portailplus-referents-render-2026-v1',records:[]},calls=[];
 let admin=true,confirmed=false;
 globalThis.confirm=()=>confirmed;
 const api=async(path,method='GET',body)=>{
  if(path==='/api/quality/services')return {isAdmin:admin,services:[],people:[],year:2027};
  assert.equal(path,'/api/quality/services/import-render-history');assert.equal(method,'POST');calls.push(body);
  if(body.action==='preview')return {fingerprint:'test-fingerprint',counts:{icons:1,evaluations:1,preservedIcons:1,preservedEvaluations:0,unmatched:1},rows:[{service:'Service test',collaborator:'Référent test',icon:'add',evaluation:'add',evaluatorMatched:true}]};
  return {ok:true,icons:1,evaluations:1,unmatched:1};
 };
 const button=name=>find(root,e=>e.tagName==='button'&&e.textContent===name);
 const showServices=async()=>{renderQuality({container:root,api});button('Référents services').onclick();await wait(()=>root.textContent.includes('Aucune fiche'));};
 await showServices();button('Importer les icônes et évaluations 2026').onclick();
 let file=find(root,e=>e.type==='file');file.files=[{size:200,text:async()=>JSON.stringify(bundle)}];file.onchange();
 assert.equal(button('Importer les éléments manquants').disabled,true);
 await button('Vérifier les correspondances').onclick();assert.equal(calls.length,1);assert.equal(calls[0].action,'preview');assert.match(root.textContent,/Aucune donnée n’a été modifiée/);
 assert.equal(button('Importer les éléments manquants').disabled,false);
 await button('Importer les éléments manquants').onclick();assert.equal(calls.length,1);
 confirmed=true;await button('Importer les éléments manquants').onclick();assert.equal(calls.length,2);assert.equal(calls[1].fingerprint,'test-fingerprint');assert.equal(calls[1].action,'apply');assert.match(root.textContent,/1 icône\(s\) et 1 évaluation\(s\) importées/);
 button('Fermer').onclick();await wait(()=>!find(root,e=>e.tagName==='dialog'));
 admin=false;await showServices();assert.equal(button('Importer les icônes et évaluations 2026'),undefined);
});
