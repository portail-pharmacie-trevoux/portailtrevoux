const base='/api/quality/cold-chain';
const el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;};
const button=(text,action,cls='btn')=>{const b=el('button',text,cls);b.type='button';b.onclick=action;return b;};
const localFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const displayFormatter=new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',dateStyle:'short',timeStyle:'short'});
const nowFields=()=>{const p=Object.fromEntries(localFormatter.formatToParts(new Date()).map(x=>[x.type,x.value]));return {date:p.year+'-'+p.month+'-'+p.day,time:p.hour+':'+p.minute};};
const displayTime=value=>displayFormatter.format(new Date(value));
const sourceLabel=value=>value==='grossiste'?'Grossiste':'Laboratoire';
const displayDelay=(from,to)=>{
 const n=Math.max(0,Math.floor((new Date(to)-new Date(from))/60000)),h=Math.floor(n/60),m=n%60;
 return h?h+' h '+String(m).padStart(2,'0')+' min':m+' min';
};
// Decorative pictograms match the line icons used by the quality hub.
const stepIcons={
 receive:'<path d="M3 7l9-4 9 4v10l-9 4-9-4V7Z"/><path d="m3 7 9 4 9-4M12 11v10M7.5 5l9 4"/>',
 transfer:'<rect x="5.5" y="2" width="13" height="20" rx="2"/><path d="M5.5 9h13M9 5v1.5M9 12v4"/>'
};
function stepHeading(text,kind){
 const heading=el('h4','','cold-chain-step-title');
 const icon=el('span','','cold-chain-step-icon cold-chain-step-icon-'+kind);icon.setAttribute('aria-hidden','true');
 icon.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" focusable="false">'+stepIcons[kind]+'</svg>';
 const label=el('span',text,'cold-chain-step-label');heading.append(icon,label);
 return {heading,label};
}
function field(label,input){
 const wrap=el('label',label,'cold-chain-field');wrap.append(input);return wrap;
}
function dateTimeFields(){
 const date=el('input'),time=el('input');date.type='date';time.type='time';date.required=time.required=true;time.step='60';
 const reset=()=>{const now=nowFields();date.value=now.date;time.value=now.time;};reset();
 const row=el('div','','cold-chain-datetime');row.append(field('Date',date),field('Heure',time));
 return {row,date,time,reset,values:()=>({date:date.value,time:time.value})};
}
export function renderColdChain({container,api,isCurrent=()=>true,onBack}){
 const page=el('div','','cold-chain-page'),back=button('← Démarche qualité',onBack),title=el('h3','Suivi de la chaîne du froid');
 const operator=el('p','','field-note'),feedback=el('p','','cold-chain-feedback');feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');
 const toolbar=el('div','','cold-chain-toolbar'),refresh=button('Actualiser',()=>void load());toolbar.append(title,refresh);
 const body=el('div','','cold-chain-grid'),receive=el('section','','cold-chain-section'),transfer=el('section','','cold-chain-section');
 receive.append(stepHeading('1. Réception back office','receive').heading);
 const receiveForm=el('form','','cold-chain-form'),source=el('select');source.required=true;
 for(const [value,name]of [['','Choisir le type de commande'],['grossiste','Grossiste'],['laboratoire','Laboratoire']]){const opt=el('option',name);opt.value=value;source.append(opt);}
 const note=el('textarea');note.rows=2;note.maxLength=500;note.placeholder='Ex. fournisseur, référence du colis… (sans données patient)';
 const receptionTime=dateTimeFields(),submit=el('button','Enregistrer la réception','btn primary');submit.type='submit';submit.disabled=true;
 receiveForm.append(field('Type de commande',source),field('Précision sur la commande (facultatif)',note),receptionTime.row,button('Date et heure actuelles',receptionTime.reset,'btn small'),submit);receive.append(receiveForm);
 const {heading:pendingTitle,label:pendingLabel}=stepHeading('2. Transfert au frigo','transfer'),pendingList=el('div','','cold-chain-pending');transfer.append(pendingTitle,pendingList);
 body.append(receive,transfer);
 const history=el('section','','cold-chain-section cold-chain-history'),historyHeader=el('div','','cold-chain-toolbar'),month=el('input');month.type='month';month.value=nowFields().date.slice(0,7);month.required=true;month.onchange=()=>void load();
 historyHeader.append(el('h4','Historique des transferts'),field('Mois du transfert',month));const records=el('div','','cold-chain-table-scroll');history.append(historyHeader,records);
 page.append(back,toolbar,operator,feedback,body,history);container.replaceChildren(page);
 const current=()=>isCurrent()&&container.contains(page);
 let requestSequence=0,requestId=crypto.randomUUID(),receiving=false,loaded=false;
 function report(message,error=false){if(!current())return;feedback.className=error?'cold-chain-feedback error':'cold-chain-feedback';feedback.textContent=message;}
 async function load(){
  const seq=++requestSequence;refresh.disabled=true;
  try{
   const data=await api(base+'?month='+encodeURIComponent(month.value));if(!current()||seq!==requestSequence)return;
   loaded=true;operator.textContent='Collaborateur connecté : '+data.operator;
   drawPending(data.pending,data.operator);drawHistory(data.completed);
  }catch(e){if(current()&&seq===requestSequence)report('Impossible d’actualiser le registre : '+e.message,true);}
  finally{if(current()&&seq===requestSequence){refresh.disabled=false;submit.disabled=!loaded||receiving;}}
 }
 receiveForm.onsubmit=async e=>{
  e.preventDefault();if(!current()||!loaded||receiving||!source.value)return;
  receiving=true;submit.disabled=true;source.disabled=note.disabled=receptionTime.date.disabled=receptionTime.time.disabled=true;report('');
  const body={requestId,source:source.value,note:note.value,...receptionTime.values()};
  try{
   await api(base,'POST',body);
   if(!current())return;
   requestId=crypto.randomUUID();source.value='';note.value='';receptionTime.reset();
   report('Réception enregistrée. Elle est désormais en attente de transfert au frigo.');
   await load();
  }catch(error){report(error.message,true);}
  finally{receiving=false;if(current()){submit.disabled=!loaded;source.disabled=note.disabled=receptionTime.date.disabled=receptionTime.time.disabled=false;}}
 };
 function drawPending(rows,name){
  pendingLabel.textContent='2. Transfert au frigo ('+rows.length+' en attente)';
  pendingList.replaceChildren();
  if(!rows.length){pendingList.append(el('p','Aucune réception en attente.','empty'));return;}
  for(const record of rows){
   const item=el('article','','cold-chain-pending-card');
   const head=el('div','','cold-chain-pending-heading');head.append(el('strong',sourceLabel(record.order_source)+' · Réception n° '+record.id),el('span','En attente','cold-chain-state'));
   item.append(head,el('p','Reçue le '+displayTime(record.received_at)+' par '+record.received_by_name,'field-note'));
   if(record.order_note)item.append(el('p','Précision : '+record.order_note,'cold-chain-order-note'));
   const fields=dateTimeFields(),form=el('form','','cold-chain-form'),save=el('button','Confirmer le transfert au frigo','btn primary');save.type='submit';
   form.append(fields.row,el('p','Transfert enregistré par : '+name,'field-note'),save);let sending=false;
   form.onsubmit=async e=>{
    e.preventDefault();if(sending||!current())return;sending=true;save.disabled=fields.date.disabled=fields.time.disabled=true;report('');
    const values=fields.values();
    try{
     const saved=await api(base+'/'+record.id+'/transfer','POST',values);
     if(!current())return;
     // Switch history to the recorded transfer month, including a backdated transfer.
     month.value=values.date.slice(0,7);
     report('Transfert au frigo enregistré · Délai : '+displayDelay(saved.received_at,saved.transferred_at)+'.');
     await load();
    }catch(error){report(error.message,true);if(/déjà été transférée/.test(error.message))await load();}
    finally{sending=false;if(current())save.disabled=fields.date.disabled=fields.time.disabled=false;}
   };
   item.append(form);pendingList.append(item);
  }
 }
 function drawHistory(rows){
  records.replaceChildren();
  if(!rows.length){records.append(el('p','Aucun transfert enregistré pour ce mois.','empty'));return;}
  const table=el('table','','cold-chain-table'),thead=el('thead'),header=el('tr');
  for(const label of ['Commande','Réception back office','Collaborateur','Transfert au frigo','Collaborateur','Délai']){const th=el('th',label);th.scope='col';header.append(th);}
  thead.append(header);const tbody=el('tbody');
  for(const record of rows){
   const row=el('tr');
   const command=el('td',sourceLabel(record.order_source)+' · n° '+record.id);
   if(record.order_note)command.append(el('div','Précision : '+record.order_note,'cold-chain-order-note'));
   row.append(command);
   for(const value of [displayTime(record.received_at),record.received_by_name,displayTime(record.transferred_at),record.transferred_by_name,displayDelay(record.received_at,record.transferred_at)])row.append(el('td',value));
   tbody.append(row);
  }
  table.append(thead,tbody);records.append(table);
 }
 void load();
}
