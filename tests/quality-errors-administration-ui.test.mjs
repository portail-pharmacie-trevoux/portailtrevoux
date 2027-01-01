import test from 'node:test';
import assert from 'node:assert/strict';
import {renderQualityErrors} from '../public/quality-errors.js';
class Element{
 constructor(tag){this.tagName=tag;this.children=[];this.attributes={};this._text='';this.dataset={};}
 set textContent(value){this._text=String(value);this.children=[];}
 get textContent(){return this._text+this.children.map(child=>child.textContent).join('');}
 append(...children){this.children.push(...children);}
 replaceChildren(...children){this.children=[];this._text='';this.append(...children);}
 setAttribute(name,value){this.attributes[name]=String(value);}
 contains(element){return this===element||this.children.some(child=>child.contains(element));}
}
const find=(root,predicate)=>predicate(root)?root:root.children.map(child=>find(child,predicate)).find(Boolean);
test('Erreurs de délivrance : export Excel placé dans Administration, sans import Render, et réservé aux administrateurs',async t=>{
 const oldDoc=globalThis.document,oldOption=globalThis.Option;
 globalThis.document={createElement:tag=>new Element(tag),querySelector:()=>true};
 globalThis.Option=class extends Element{constructor(text,value){super('option');this.textContent=text;this.value=value;}};
 t.after(()=>{globalThis.document=oldDoc;globalThis.Option=oldOption;});
 const root=new Element('main');let admin=true;
 const api=async(path)=>{assert.equal(path,'/api/quality/errors');return {isAdmin:admin,errors:[],people:[]};};
 const show=()=>renderQualityErrors({container:root,api,onBack(){}});
 await show();
 const menu=find(root,e=>e.tagName==='details'&&e.className==='admin-menu');
 assert.ok(menu);assert.equal(menu.children[0].textContent,'Administration');assert.ok(!menu.open);
 const link=find(root,e=>e.tagName==='a');
 assert.equal(link.href,'/api/quality/errors/export.xlsx');assert.ok(menu.contains(link));
 assert.doesNotMatch(root.textContent,/Importer le registre Render/);
 assert.match(root.textContent,/Déclarer une erreur/);
 admin=false;await show();assert.ok(!find(root,e=>e.tagName==='details'));assert.ok(!find(root,e=>e.tagName==='a'));
 assert.match(root.textContent,/Déclarer une erreur/);
});
