import test from 'node:test';
import assert from 'node:assert/strict';
import {renderNews} from '../public/news.js';

// Small DOM fixture tests the actual renderNews click handlers when Chromium is unavailable.
class Element{
  constructor(tag){this.tagName=tag;this.children=[];this.attributes={};this.handlers={};this.value='';this._text='';this.className='';this.isConnected=true;this.classList={add:(name)=>{this.className+=' '+name;}};}
  set textContent(value){this._text=String(value);this.children=[];}
  get textContent(){return this._text+this.children.map(c=>c.textContent).join('');}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;this._text='';}
  setAttribute(key,value){this.attributes[key]=String(value);}
  addEventListener(event,handler){this.handlers[event]=handler;}
  get childElementCount(){return this.children.length;}
  setCustomValidity(){}
}
const find=(root,predicate)=>predicate(root)?root:root.children.map(child=>find(child,predicate)).find(Boolean);
test('Bouton Supprimer : uniquement sur les envois personnels, confirmation puis actualisation',async t=>{
  const previousDocument=globalThis.document,previousConfirm=globalThis.confirm;
  globalThis.document={createElement:tag=>new Element(tag)};
  t.after(()=>{globalThis.document=previousDocument;globalThis.confirm=previousConfirm;});
  const now=new Date().toISOString(),expiry=new Date(Date.now()+86400000).toISOString();
  const outgoing={id:1,sender_id:2,sender:'Moi',title:'Envoi test',text:'Pour l’équipe',created_at:now,expires_at:expiry,recipients:[{id:3,name:'Collègue',seen:true}]};
  const incoming={id:2,sender_id:3,sender:'Collègue',title:'Reçu test',text:'Réponse',created_at:now,expires_at:expiry,seen:false,archived:false,can_archive:true};
  let hidden=false,confirmed=false,changes=0;const writes=[],container=new Element('main');
  globalThis.confirm=()=>confirmed;
  const api=async(path,method='GET')=>{
    if(method==='DELETE'){
      writes.push(path);assert.equal(path,'/api/news/sent/1');hidden=true;return {ok:true};
    }
    if(path==='/api/news/recipients')return [{id:3,name:'Collègue'}];
    if(path==='/api/news/sent')return hidden?[]:[outgoing];
    if(path==='/api/news')return [incoming];
    throw Error('Unexpected request '+path);
  };
  await renderNews({container,api,onChanged:()=>{changes++;}});
  const filter=find(container,e=>e.id==='news-filter');
  const select=value=>{filter.value=value;filter.onchange();};
  const expand=()=>{const item=find(container,e=>e.className==='news-conversation');item.open=true;item.handlers.toggle();};
  const remove=()=>find(container,e=>e.tagName==='button'&&e.attributes['aria-label']?.startsWith('Supprimer de mes messages envoyés'));
  expand();assert.equal(remove(),undefined);assert.ok(find(container,e=>e.tagName==='button'&&e.textContent==='Supprimer'));
  select('sent');expand();
  assert.ok(remove());await remove().onclick();assert.deepEqual(writes,[]);assert.ok(remove());
  confirmed=true;await remove().onclick();assert.deepEqual(writes,['/api/news/sent/1']);assert.equal(changes,1);
  assert.match(container.textContent,/Aucun message dans cette sélection/);
  select('unseen');expand();assert.match(container.textContent,/Réponse/);
  select('sent');assert.match(container.textContent,/Aucun message dans cette sélection/);
});
