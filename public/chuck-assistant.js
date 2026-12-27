const el=(tag,text='',cls='')=>{const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e};
const btn=(text,action,cls='chuck-action')=>{const b=el('button',text,cls);b.type='button';b.onclick=action;return b};
const icon=()=>{const img=el('img');img.src='/chuck-mascot.svg?v=20261227-portail-robot';img.alt='';img.width=56;img.height=56;return img};
export function mountChuck({api,user,isCurrent,navigate,canNavigate=()=>true}){
 const host=el('div','','chuck-host');host.id='chuck-assistant';
 const panel=el('aside','','chuck-panel');panel.id='chuck-panel';panel.hidden=true;panel.setAttribute('aria-label','Assistant Chuck Nourrice');
 const launcher=btn('',()=>setOpen(panel.hidden),'chuck-launcher');launcher.append(icon());launcher.setAttribute('aria-label','Ouvrir Chuck Nourrice');launcher.setAttribute('aria-expanded','false');launcher.setAttribute('aria-controls',panel.id);
 const badge=el('span','','chuck-badge');badge.hidden=true;launcher.append(badge);
 const header=el('header','','chuck-head'),title=el('div');title.append(el('strong','Chuck Nourrice'),el('small','Votre compagnon Portail+ · Local et lecture seule'));header.append(icon(),title,btn('×',()=>setOpen(false),'chuck-close'));
 header.lastChild.setAttribute('aria-label','Fermer Chuck Nourrice');
 const contents=el('div','','chuck-content'),greeting=el('h3','Bonjour '+String(user.name||'').trim().split(/\s+/)[0]+' !');
 const reminders=el('section','','chuck-reminders'),status=el('p','Chargement des rappels…','chuck-note');status.setAttribute('role','status');
 reminders.append(el('h4','🔔 Mes rappels'),status);
 const quote=el('details','','chuck-quote');quote.append(el('summary','🤖 La citation de Chuck du jour'),el('p','Chargement…'));
 const output=el('section','','chuck-conversation');output.setAttribute('aria-live','polite');output.setAttribute('aria-label','Réponses de Chuck');
 const form=el('form','','chuck-form');form.setAttribute('data-ux-ignore','');
 const input=el('input');input.type='text';input.placeholder='Posez votre question à Chuck…';input.maxLength=350;input.required=true;input.setAttribute('aria-label','Votre question');input.autocomplete='off';
 const send=el('button','Envoyer','chuck-send');send.type='submit';form.append(input,send);
 const foot=el('p','Assistant local · Aucune API payante. Ne saisissez pas de données patient ou RH. Les questions ne sont pas conservées.','chuck-note');
 contents.append(greeting,reminders,quote,output);
 panel.append(header,contents,form,foot);host.append(launcher,panel);document.body.append(host);
 let active=true,loading=false,asking=false,request=0,contextTopic=null;
 const current=()=>active&&isCurrent()&&host.isConnected;
 function openSource(source){if(current()&&canNavigate(source)){setOpen(false);navigate(source);}}
 function actionLink(text,source){return canNavigate(source)?btn(text,()=>openSource(source),'chuck-reminder-link'):el('span',text);}
 function renderSummary(data){
  reminders.replaceChildren(el('h4','🔔 Mes rappels'));
  const all=[];
  if(Number.isInteger(data.unread))all.push(actionLink(data.unread+' message'+(data.unread>1?'s':'')+' non lu'+(data.unread>1?'s':''),'Actualités'));
  if(Number.isInteger(data.replies))all.push(actionLink(data.replies+' réponse'+(data.replies>1?'s':'')+' attendue'+(data.replies>1?'s':'')+' · filtre Réponses attendues','Actualités'));
  if(Number.isInteger(data.tasks))all.push(actionLink(data.tasks+' action'+(data.tasks>1?'s':'')+' à réaliser (7 jours)','Agenda'));
  reminders.append(...all);
  if(!all.length)reminders.append(el('p','Aucun rappel accessible.','chuck-note'));
  const n=Number(data.attention)||0;badge.textContent=n>99?'99+':String(n);badge.hidden=n<=0;
  launcher.setAttribute('aria-label',n?'Ouvrir Chuck Nourrice : '+n+' élément(s) à traiter':'Ouvrir Chuck Nourrice');
  quote.querySelector('p').textContent=data.quote||'Citation momentanément indisponible.';
 }
 async function refresh(){
  if(!current()||loading||document.hidden)return;
  loading=true;
  try{const data=await api('/api/chuck/summary');if(current())renderSummary(data);}
  catch{if(current()){badge.hidden=true;reminders.replaceChildren(el('h4','🔔 Mes rappels'),el('p','Rappels momentanément indisponibles.','chuck-note'),btn('Réessayer',refresh));}}
  finally{loading=false;}
 }
 function setOpen(open){
  if(!current())return;panel.hidden=!open;launcher.setAttribute('aria-expanded',String(open));
  if(open){void refresh();input.focus();}
  else launcher.focus();
 }
 function display(question,data){
  const turn=el('article','','chuck-turn');turn.append(el('p',question,'chuck-user'),el('p',data.text||'Aucune réponse disponible.','chuck-reply'));
  if(Array.isArray(data.sections)&&data.sections.length){
   const review=el('div','','chuck-planning-review');
   for(const section of data.sections){const group=el('section','','chuck-planning-day');group.append(el('h4',String(section.title||'')));const list=el('ul','','chuck-results');for(const item of section.items||[]){const line=el('li',String(item));if(String(item).startsWith('PRIORITÉ'))line.className='chuck-priority';list.append(line);}group.append(list);review.append(group);}
   turn.append(review);
  }else if(Array.isArray(data.items)&&data.items.length){const list=el('ul','','chuck-results');for(const item of data.items)list.append(el('li',String(item)));turn.append(list);}
  if(data.planningConfig&&user.role==='admin'){
   const cfg=data.planningConfig,box=el('div','','chuck-planning-settings');
   const makeSelect=(caption,key)=>{const label=el('label',caption), select=el('select');select.setAttribute('aria-label',caption);
    const empty=el('option','Choisir…');empty.value='';select.append(empty);
    for(const p of cfg.people||[]){const o=el('option',p.name);o.value=String(p.id);select.append(o);}
    select.value=String(cfg[key]||'');label.append(select);box.append(label);return select;};
   const orders=makeSelect('Responsable des commandes programmées','ordersAssignee'),wholesale=makeSelect('Autre personne habilitée au déballage grossistes','wholesaleAssignee');
   const label=el('label','Horaires exceptionnels (une date par ligne)'),exceptions=el('textarea');exceptions.setAttribute('aria-label','Horaires exceptionnels');exceptions.rows=4;exceptions.placeholder='2027-01-01 fermé ou à confirmer\n2027-01-02 08:30-12:30, 14:30-18:30';exceptions.value=cfg.exceptionText||'';label.append(exceptions);box.append(label);
   const feedback=el('p','','chuck-note');feedback.setAttribute('role','status');
   const save=btn('Enregistrer les paramètres',async()=>{if(!current()||!orders.value||!wholesale.value){feedback.textContent='Sélectionnez les deux responsables.';return;}save.disabled=true;
    try{await api('/api/chuck/planning-settings','PUT',{ordersAssignee:Number(orders.value),wholesaleAssignee:Number(wholesale.value),exceptionText:exceptions.value});if(current())feedback.textContent='Paramètres enregistrés. Posez votre question sur le planning.';}
    catch(e){if(current())feedback.textContent=e.message||'Paramètres non enregistrés.';}finally{if(current())save.disabled=false;}
   });box.append(save,feedback);turn.append(box);
  }

  for(const source of [...new Set([...(Array.isArray(data.sources)?data.sources:[]),data.source].filter(s=>typeof s==='string'))])if(canNavigate(source))turn.append(btn('Ouvrir '+(source==='Actualités'?'Messagerie':source),()=>openSource(source)));
  output.append(turn);
  while(output.childElementCount>8)output.firstElementChild.remove();
  turn.scrollIntoView({block:'nearest'});
 }
 async function ask(question){
  if(!current()||asking||!String(question).trim())return;
  asking=true;send.disabled=true;const id=++request;
  try{const data=await api('/api/chuck/question','POST',{question:String(question).trim(),contextTopic});if(current()&&id===request){contextTopic=typeof data.topic==='string'?data.topic:null;display(question,data);}}
  catch{if(current()&&id===request)display(question,{text:'Je ne peux pas répondre pour le moment. Réessayez.'});}
  finally{asking=false;if(current())send.disabled=false;}
 }
 form.onsubmit=e=>{e.preventDefault();const question=input.value.trim();if(!question||asking)return;input.value='';void ask(question);};
 const escape=e=>{if(e.key==='Escape'&&!panel.hidden)setOpen(false)};
 const onFocus=()=>void refresh();
 document.addEventListener('keydown',escape);window.addEventListener('focus',onFocus);
 const interval=setInterval(refresh,60000);
 void refresh();
 return {refresh,destroy(){active=false;request++;clearInterval(interval);document.removeEventListener('keydown',escape);window.removeEventListener('focus',onFocus);host.remove();}};
}
