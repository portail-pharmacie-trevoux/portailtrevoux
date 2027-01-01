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
test('Référents : le menu temporaire disparaît sans masquer les icônes et évaluations 2026',async t=>{
 const oldDoc=globalThis.document;globalThis.document={createElement:tag=>new Element(tag)};t.after(()=>{globalThis.document=oldDoc;});
 const root=new Element('main');let admin=true;
 const api=async(path,method='GET')=>{
  assert.equal(path,'/api/quality/services');assert.equal(method,'GET');
  return {isAdmin:admin,services:[{id:7,service:'Service test',collaborator_name:'Référent test',missions:'Mission test',has_icon:true,icon_version:2,evaluations:{2026:'2026-10-12T10:15:00Z'},evaluation_details:{2026:{missions:[{mission:'Mission historique',percent:75}]}}}],people:[],year:2027};
 };
 const button=name=>find(root,e=>e.tagName==='button'&&e.textContent===name);
 const showServices=async()=>{renderQuality({container:root,api});button('Référents services').onclick();await wait(()=>root.textContent.includes('Service test'));};
 await showServices();
 assert.ok(button('Créer une fiche service'));assert.ok(!button('Importer les icônes et évaluations 2026'));
 const image=find(root,e=>e.tagName==='img');assert.equal(image.src,'/api/quality/services/7/icon?v=2');
 const evaluation=find(root,e=>e.tagName==='button'&&e.textContent.startsWith('Évaluation 2026'));assert.ok(evaluation);evaluation.onclick();
 assert.match(root.textContent,/Mission historique/);assert.match(root.textContent,/75 %/);
 assert.ok(!button('Enregistrer l’évaluation'));
 button('Fermer').onclick();
 admin=false;await showServices();assert.ok(!button('Créer une fiche service'));assert.ok(!button('Importer les icônes et évaluations 2026'));assert.ok(find(root,e=>e.tagName==='button'&&e.textContent.startsWith('Évaluation 2026')));
});
