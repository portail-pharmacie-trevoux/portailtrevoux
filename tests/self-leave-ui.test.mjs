import test from 'node:test';
import assert from 'node:assert/strict';
import {openLeaveRequests} from '../public/schedule-tools.js';
class Element {
 constructor(tag){this.tagName=tag;this.textContent='';this.children=[];this.isConnected=true;}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(){}
 showModal(){}
 close(){}
}
const descendants=e=>[e,...e.children.flatMap(descendants)];
const button=(dialog,text)=>descendants(dialog).find(e=>e.tagName==='button'&&e.textContent===text);
test('The personal and team interfaces show an administrator their own validation controls, never an employee',async()=>{
 const originalDocument=globalThis.document;globalThis.document={createElement:tag=>new Element(tag)};
 try{
  for(const [role,team] of [['admin',false],['admin',true],['employee',false]]){
   const dialog=new Element('dialog'),user={id:1,name:'Fixture',role};let reviewed=false,refreshed=false;
   const pending={id:7,user_id:1,name:'Fixture',leave_type:'Congés payés',start_date:'2027-01-04',end_date:'2027-01-04',start_part:'full',end_part:'full',status:'pending',revision:1};
   const api=async(path,method,body)=>{
    if(path.includes('/preview'))return {days:[],weekRevisions:{'2027-01-04':1}};
    if(path.endsWith('/review')){assert.equal(method,'POST');assert.equal(body.status,'approved');assert.equal(body.revision,1);reviewed=true;return{};}
    assert.equal(path,'/api/leave-requests?scope='+(team?'team':'mine'));return [{...pending,...(reviewed?{status:'approved',planning_applied:true}:{} )}];
   };
   await openLeaveRequests({api,user,team,dialogFactory:()=>dialog,onChanged:async()=>{refreshed=true;}});
   assert(button(dialog,'Annuler ma demande'));
   const preview=button(dialog,'Prévisualiser la validation');
   if(role==='employee'){assert.equal(preview,undefined);continue;}
   assert(preview);
   if(team)assert(descendants(dialog).some(e=>e.textContent.includes('Ma demande')));
   await preview.onclick();
   await button(dialog,'Valider et intégrer au planning').onclick();
   assert(reviewed);assert(refreshed);assert(!button(dialog,'Prévisualiser la validation'));
   assert(descendants(dialog).some(e=>e.textContent==='Validée'));
  }
 }finally{if(originalDocument===undefined)delete globalThis.document;else globalThis.document=originalDocument;}
});
