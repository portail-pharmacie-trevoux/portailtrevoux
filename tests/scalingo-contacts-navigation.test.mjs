import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const start=source.indexOf('async function openUniverse('),end=source.indexOf('\nfunction button(',start);
assert.ok(start>=0&&end>start);
const navigate=source.slice(start,end).replaceAll('await import(','await loadModule(');

for(const [role,allowed,canEdit] of [['admin',true,true],['collaborator',true,false],['collaborator',true,true],['collaborator',false,false]]){
 test('Contacts HDS : '+role+' / accès '+allowed+' / édition '+canEdit,async()=>{
  const elements=new Map(),calls=[],renders=[],imports=[];
  const q=selector=>{
   if(['#hr-import-action','#universe-publications'].includes(selector))return null;
   if(!elements.has(selector))elements.set(selector,{classList:{add(){},remove(){}},textContent:'',replaceChildren(...children){this.children=children;}});
   return elements.get(selector);
  };
  const ctx={
   session:{user:{id:1,role},features:{menuOnly:true}},tileAllowed:()=>allowed,universeViewRequest:0,currentUniverse:null,q,
   portalNavigation:{setUniverse(){}},setPeopleAddActions(){},setUniverseHeading(){},descriptions:{'Contacts utiles':'Annuaire'},node:(tag,text)=>({tag,text}),canEditUniverse:()=>canEdit,
   api:async path=>{calls.push(path);return [{name:'Contact fictif',phone:'0000000000'}];},
   loadModule:async path=>{imports.push(path);return {renderContacts:async({container,api,isAdmin})=>{
    const rows=await api('/api/contacts');renders.push({isAdmin,rows});container.replaceChildren(...rows);
   }};},renderPublications(){},
  };
  const open=vm.runInNewContext('('+navigate+')',ctx);
  await open('Contacts utiles');
  assert.deepEqual(imports,allowed?['/contacts.js']:[]);
  assert.deepEqual(calls,allowed?['/api/contacts']:[]);
  assert.deepEqual(renders,allowed?[{isAdmin:canEdit,rows:[{name:'Contact fictif',phone:'0000000000'}]}]:[]);
  if(allowed)assert.equal(q('#global-message').textContent,'');
 });
}
