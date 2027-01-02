import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {scheduleTimeIssues} from '../public/schedule-model.js';

const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
// Exercise the shared editor without mounting unrelated portal modules or accessing real data.
const start=source.indexOf('async function editScheduleDay(');
const end=source.indexOf('\nfunction renderCelebrations(',start);
assert.ok(start>=0&&end>start);
const editorSource=source.slice(start,end).replace(" const {scheduleTimeIssues}=await import('/schedule-model.js');","");
class Element {
 constructor(tag,text='',cls=''){this.tagName=tag;this.textContent=text;this.className=cls;this.children=[];this.value='';this.disabled=false;this.style={};this.classList={toggle(){}};}
 append(...nodes){for(const node of nodes){node.parentElement=this;this.children.push(node);}}
 replaceChildren(...nodes){this.children=[];this.append(...nodes);}
 setAttribute(){}
 addEventListener(){}
 focus(){}
 remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(n=>n!==this);}
 showModal(){this.open=true;}
 close(){this.open=false;}
}
const descendants=e=>[e,...e.children.flatMap(descendants)];
const node=(...args)=>new Element(...args);
const button=(text,action,cls)=>Object.assign(node('button',text,cls),{type:'button',onclick:action});
const person={id:7,name:'Collaborateur test'},day='2027-01-05',week='2027-01-04';
const entry={userId:7,day,kind:'travail',slots:[['08:30','12:30']],postIds:[null],mealTicket:true};
async function fixture({reviewDay=true,templateId,existing=entry,fail=false}={}){
 let dialog,redraws=0;const calls=[];
 const editor=new Function('node','button','scheduleDialog','scheduleDate','scheduleLabels','formatHours','paintSchedulePost','session','api','renderSchedule','q','scheduleTimeIssues',editorSource+'\nreturn editScheduleDay;')(
  node,button,()=>dialog=node('dialog'),()=>day,{travail:'Travail',repos:'Repos'},n=>String(n),()=>{}, {user:{role:'admin'}},
  async(...args)=>{calls.push(args);if(fail)throw Error('Conflit de révision');},()=>{throw Error('Unexpected fallback redraw');},()=>node('p'),scheduleTimeIssues
 );
 const data={week,revision:9,reviewDay,templateId,posts:[],onChanged:async()=>{redraws++;}};
 await editor(person,day,existing,data);
 const clear=descendants(dialog).find(e=>e.tagName==='button'&&e.textContent==='Vider cette journée');
 return {dialog,clear,calls,redraws:()=>redraws};
}
test('Vider cette journée est visible dans la vue Jour et efface uniquement le collaborateur et la date sélectionnés',async()=>{
 const f=await fixture();assert.ok(f.dialog.open);assert.ok(f.clear);assert.equal(f.clear.disabled,false);await f.clear.onclick();
 assert.deepEqual(f.calls,[['/api/schedule/'+week+'/clear-day','POST',{userId:7,day,weekday:1,revision:9}]]);
 assert.equal(f.dialog.open,false);assert.equal(f.redraws(),1);
});
test('Vider cette journée reste disponible dans un modèle, désactivé si la journée est vide, et réessayable après un refus',async()=>{
 const model=await fixture({reviewDay:false,templateId:5});await model.clear.onclick();
 assert.equal(model.calls[0][0],'/api/schedule-templates/5/clear-day');
 const empty=await fixture({existing:null});assert.ok(empty.clear);assert.equal(empty.clear.disabled,true);assert.equal(empty.calls.length,0);
 const failure=await fixture({fail:true});await failure.clear.onclick();assert.equal(failure.dialog.open,true);assert.equal(failure.redraws(),0);assert.equal(failure.clear.disabled,false);
 assert.ok(descendants(failure.dialog).some(e=>e.textContent==='Conflit de révision'));
});
