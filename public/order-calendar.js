import {compareOrderIdentity} from './order-sort.js?v=20270101-alphabetical';

const dateFormat=new Intl.DateTimeFormat('fr-FR',{timeZone:'UTC',day:'2-digit',month:'2-digit',year:'numeric'});
const parisDateFormat=new Intl.DateTimeFormat('fr-CA',{timeZone:'Europe/Paris',day:'2-digit',month:'2-digit',year:'numeric'});
const dayMs=86400000;
function dateFromISO(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000'))return null;
 const date=new Date(value+'T12:00:00Z');
 return Number.isFinite(+date)&&date.toISOString().slice(0,10)===value?date:null;
}
const iso=date=>date.toISOString().slice(0,10);
function shift(date,days){const d=new Date(date);d.setUTCDate(d.getUTCDate()+days);return d;}
const monday=date=>shift(date,-((date.getUTCDay()+6)%7));
const fmt=value=>dateFormat.format(dateFromISO(value));
export function defaultOrderCalendarPeriod(now=new Date()){
 const parts=Object.fromEntries(parisDateFormat.formatToParts(now).map(p=>[p.type,p.value]));
 const start=parts.year+'-'+parts.month+'-'+parts.day;
 return {start,end:iso(shift(monday(dateFromISO(start)),27))};
}
function isoWeek(date){
 const thursday=shift(date,3),year=thursday.getUTCFullYear(),jan4=new Date(String(year).padStart(4,'0')+'-01-04T12:00:00Z');
 return {year,week:1+Math.round((date-monday(jan4))/(7*dayMs))};
}

// The authoritative nextOrder from the already MFA-protected register is
// used once per patient record. Do not extrapolate further cycles or order
// again for a current cycle whose confirmation/delivery is already marked.
export function groupOrderCalendar(records,start,end){
 if(!dateFromISO(start)||!dateFromISO(end)||start>end)throw Error('Choisissez une période valide (date de début antérieure ou égale à la date de fin).');
 const entries=records.filter(r=>r&&!r.suspended&&!r.confirmation&&!r.delivery&&dateFromISO(r.nextOrder)&&r.nextOrder>=start&&r.nextOrder<=end)
  .sort((a,b)=>a.nextOrder.localeCompare(b.nextOrder)||compareOrderIdentity(a,b));
 const weeks=[];
 for(const r of entries){
  const first=monday(dateFromISO(r.nextOrder)),key=iso(first);
  let group=weeks.at(-1);
  if(!group||group.start!==key){group={start:key,end:iso(shift(first,6)),...isoWeek(first),entries:[]};weeks.push(group);}
  group.entries.push({date:r.nextOrder,lastName:r.lastName||'—',firstName:r.firstName||'—',treatment:r.treatment||'—'});
 }
 return {weeks,count:entries.length};
}

const el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;};
const button=(text,action,cls='btn')=>{const b=el('button',text,cls);b.type='button';b.onclick=action;return b;};
const countLabel=count=>count+' commande'+(count===1?'':'s')+' à venir';
function calendarTables({weeks,count}){
 const result=el('div','','order-calendar-weeks');
 if(!count){result.append(el('p','Aucune commande à passer sur cette période.','order-calendar-empty'));return result;}
 for(const week of weeks){
  const section=el('section','','order-calendar-week');
  section.append(el('h3','Semaine '+String(week.week).padStart(2,'0')+' · '+week.year+' — du '+fmt(week.start)+' au '+fmt(week.end)));
  const table=el('table'),head=el('thead'),header=el('tr');
  for(const name of ['Date','Nom','Prénom','Produit à commander']){const th=el('th',name);th.scope='col';header.append(th);}
  head.append(header);table.append(head);
  const body=el('tbody');
  for(const entry of week.entries){const tr=el('tr');for(const value of [fmt(entry.date),entry.lastName,entry.firstName,entry.treatment])tr.append(el('td',value));body.append(tr);}
  table.append(body);section.append(table);result.append(section);
 }
 return result;
}
const periodLabel=(start,end)=>'Du '+fmt(start)+' au '+fmt(end);
const printNote='Document interne confidentiel — à conserver et traiter de manière sécurisée.';

export async function openOrderCalendar({container,api,isCurrent,now=()=>new Date()}){
 if(!isCurrent()||container.querySelector('.order-calendar-dialog'))return;
 const dialog=el('dialog','','order-plan-dialog order-calendar-dialog');
 dialog.setAttribute('aria-label','Calendrier des commandes programmées');
 const heading=el('div','','order-calendar-heading'),close=button('Fermer',()=>dialog.close());
 heading.append(el('h2','Calendrier des commandes programmées'),close);
 const period=el('div','','order-calendar-period'),startLabel=el('label','Du'),endLabel=el('label','Au'),start=el('input'),end=el('input');
 const initial=defaultOrderCalendarPeriod(now());
 start.type=end.type='date';start.required=end.required=true;start.value=initial.start;end.value=initial.end;startLabel.append(start);endLabel.append(end);
 const status=el('p','','order-calendar-status');status.setAttribute('role','status');
 const info=el('p','Échéances enregistrées uniquement. Les commandes suspendues ou déjà passées/délivrées pour le cycle en cours sont exclues. Les semaines sans commande ne sont pas affichées.','field-note');
 const list=el('div','','order-calendar-results');
 let records=[],ready=false,busy=false,printSheet=null;
 const valid=()=>isCurrent()&&dialog.isConnected&&dialog.open;
 const print=button('Imprimer la période',()=>printPeriod(),'btn primary');
 print.disabled=true;
 period.append(startLabel,endLabel,print);
 dialog.append(heading,period,info,status,list);
 container.append(dialog);
 dialog.addEventListener('close',()=>{records=[];printSheet?.remove();printSheet=null;dialog.replaceChildren();dialog.remove();},{once:true});
 dialog.showModal();
 function draw(){
  if(!valid()||!ready)return null;
  try{
   const model=groupOrderCalendar(records,start.value,end.value);
   status.textContent=countLabel(model.count);
   list.replaceChildren(calendarTables(model));print.disabled=busy||!model.count;
   return model;
  }catch(error){status.textContent=error.message;list.replaceChildren();print.disabled=true;return null;}
 }
 start.addEventListener('change',draw);end.addEventListener('change',draw);
 async function printPeriod(){
  if(busy||!valid())return;
  let model=draw();if(!model?.count)return;
  busy=true;print.disabled=start.disabled=end.disabled=true;
  const from=start.value,to=end.value;
  try{
   // Refresh through the same protected API immediately before printing, so
   // neither an expired Ente session nor stale dates can produce the list.
   const latest=await api('/api/order-planning');
   if(!valid())return;
   records=latest;model=draw();if(!model?.count)return;
   printSheet=el('section','','order-calendar-print');
   printSheet.append(el('h1','PORTAIL+ — Commandes programmées'),el('p',periodLabel(from,to)+' · '+countLabel(model.count),'order-calendar-print-period'),calendarTables(model),el('p',printNote,'order-calendar-print-note'));
   document.body.append(printSheet);
   try{window.print();}finally{printSheet?.remove();printSheet=null;}
  }catch(error){if(valid()){status.textContent=error.message||'Impression impossible.';}}
  finally{busy=false;if(valid()){start.disabled=end.disabled=false;print.disabled=!model?.count;}}
 }
 status.textContent='Chargement du calendrier…';
 try{
  records=await api('/api/order-planning');if(!valid())return;ready=true;draw();
 }catch(error){if(valid())status.textContent=error.message||'Le calendrier n’a pas pu être chargé.';}
}
