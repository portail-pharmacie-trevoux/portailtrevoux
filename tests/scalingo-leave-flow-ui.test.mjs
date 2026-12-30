import test from 'node:test';
import assert from 'node:assert/strict';
import {mountLeaveReview} from '../public/leave-review-bento.js';

class Element {
 constructor(tag){this.tagName=tag;this.textContent='';this.className='';this.children=[];this.dataset={};this.style={};this.attributes={};this.isConnected=true;this.classList={add:c=>{this.className+=' '+c;}};}
 append(...nodes){for(const node of nodes){if(typeof node==='object')node.parent=this;this.children.push(node);}}
 replaceChildren(...nodes){this.children=[];this.append(...nodes);}
 replaceWith(node){const index=this.parent.children.indexOf(this);this.parent.children[index]=node;node.parent=this.parent;}
 get childElementCount(){return this.children.filter(n=>typeof n==='object').length;}
 setAttribute(key,value){this.attributes[key]=value;}
 querySelectorAll(selector){const matches=node=>selector[0]==='.'?node.className.split(' ').includes(selector.slice(1)):node.tagName===selector;return this.children.filter(n=>typeof n==='object').flatMap(n=>[...(matches(n)?[n]:[]),...n.querySelectorAll(selector)]);}
 querySelector(selector){return this.querySelectorAll(selector)[0];}
 addEventListener(){}
 dispatchEvent(){}
 focus(){}
 remove(){this.parent.children=this.parent.children.filter(n=>n!==this);}
}
test('Scalingo: les cartes suivent demande → validation → application → validation, et le refus envoie le commentaire',async()=>{
 const original={document:globalThis.document,fetch:globalThis.fetch,confirm:globalThis.confirm};
 globalThis.document={createElement:tag=>new Element(tag)};globalThis.confirm=()=>true;
 const panel=new Element('section');panel.dataset.leaveRequestDay='2027-01-04';
 const placeholder=new Element('form');placeholder.className='module-review-form';panel.append(placeholder);
 const rows=[{id:1,user_id:1,name:'Admin fixture',leave_type:'Congés payés',status:'pending',revision:1,planning_applied:false,start_date:'2027-01-04',end_date:'2027-01-05',start_part:'full',end_part:'full'},
 {id:2,user_id:2,name:'Collaborateur fixture',leave_type:'Congés payés',status:'pending',revision:1,planning_applied:false,start_date:'2027-01-04',end_date:'2027-01-04',start_part:'full',end_part:'full'}];
 const writes=[];
 globalThis.fetch=async(path,options={})=>{
  const result=value=>({ok:true,json:async()=>structuredClone(value)});
  if(path==='/api/me')return result({user:{id:1,role:'admin'},csrf:'csrf'});
  if(path==='/api/leave-requests?scope=team')return result(rows);
  const [,id,action]=path.match(/\/api\/leave-requests\/(\d+)\/([^?]+)/)||[];
  const row=rows.find(r=>r.id===Number(id));assert(row,path);
  if(action==='integration-preview')return result({revision:row.revision,weekRevisions:{'2027-01-04':1},days:[{day:row.start_date,changed:true}]});
  assert.equal(options.headers['X-CSRF-Token'],'csrf');const payload=JSON.parse(options.body);writes.push({id:Number(id),action,payload});
  assert.equal(payload.revision,row.revision);row.revision++;
  if(action==='review')row.status=payload.status;
  else if(action==='integrate')row.planning_applied=true;
  else if(action==='remove-integration')row.planning_applied=false;
  else if(action==='cancel-approved'){row.planning_applied=false;row.status='cancelled';}
  else assert.fail(action);
  return result(row);
 };
 try{
  const columns=()=>panel.querySelectorAll('.leave-review-column');
  const control=(col,label)=>columns()[col].querySelectorAll('button').find(b=>b.attributes['aria-label']?.includes(label));
  await mountLeaveReview(panel);
  const accept=control(0,'Valider la demande de Admin fixture');assert(accept);assert.equal(accept.textContent,'→');
  await accept.onclick();
  assert.equal(writes[0].action,'review');assert.equal(writes[0].payload.status,'approved');assert(control(1,'Intégrer le congé de Admin fixture'));
  await control(1,'Intégrer le congé de Admin fixture').onclick();
  assert.equal(writes[1].action,'integrate');assert.equal(control(2,'Retirer l’intégration').textContent,'←');
  control(2,'Retirer l’intégration').onclick();
  const choices=columns()[2].querySelector('.leave-flow-refusal');assert.equal(choices.hidden,false);
  await choices.querySelectorAll('button').find(b=>b.textContent==='Restaurer les créneaux seulement').onclick();
  assert.equal(writes[2].action,'remove-integration');assert.equal(rows[0].status,'approved');assert(control(1,'Intégrer le congé de Admin fixture'));
  const refuse=control(0,'Refuser la demande de Collaborateur fixture');assert.equal(refuse.textContent,'×');refuse.onclick();
  const form=columns()[0].querySelector('.leave-flow-refusal');assert.equal(form.hidden,false);
  form.querySelector('textarea').value='Motif du refus.';
  await form.onsubmit({preventDefault(){}});
  assert.equal(writes[3].payload.note,'Motif du refus.');assert.equal(writes[3].payload.status,'refused');
  assert.equal(rows[1].status,'refused');
  await control(1,'Intégrer le congé de Admin fixture').onclick();
  control(2,'Retirer l’intégration').onclick();
  const cancellation=columns()[2].querySelector('.leave-flow-refusal').querySelectorAll('button').find(b=>b.textContent==='Restaurer et annuler le congé');await cancellation.onclick();
  assert.equal(writes[5].action,'cancel-approved');assert.equal(rows[0].status,'cancelled');
 }finally{for(const key of Object.keys(original)){if(original[key]===undefined)delete globalThis[key];else globalThis[key]=original[key];}}
});
