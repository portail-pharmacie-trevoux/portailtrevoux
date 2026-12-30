const el=(tag,text='',cls='')=>{const e=document.createElement(tag);e.textContent=text;e.className=cls;return e;};
const button=(text,action,cls='btn small')=>{const e=el('button',text,cls);e.type='button';e.onclick=action;return e;};
const frequencies={once:'Une seule fois',daily:'Tous les jours',weekly:'Toutes les semaines',monthly:'Tous les mois',quarterly:'Tous les trimestres',yearly:'Tous les ans'};
const defaultLabels={rh:'Référent RH',temperature:'Référent chaîne du froid',tierspayant:'Référent tiers payant','merch-validation':'Référent merchandising','merch-free':'Toute l’équipe',orders:'Référent commandes programmées',annual:'Chaque référent, un message par service',training:'Pharmaciens et préparateurs sans formation validée',challenges:'Participants aux challenges du mois',custom:'Toute l’équipe','market-watch':'À configurer (collaborateurs sélectionnés)'};
const notes={'market-watch':'Rapport par e-mail uniquement, via Gmail de la pharmacie. Sélectionnez les destinataires et le jour du mois. Si la veille datée du mois n’est pas disponible, aucun ancien rapport n’est envoyé. Le texte ci-dessous est l’introduction du rapport, pas les données de veille.',challenges:'Chaque destinataire reçoit uniquement ses challenges du mois, regroupés en un message.',training:'Seuls les pharmaciens et préparateurs sans formation validée pour le trimestre reçoivent ce rappel, parmi les destinataires choisis.',annual:'Un message distinct est envoyé pour chaque service rattaché au référent choisi.', 'merch-free':'L’envoi a lieu uniquement si des zones restent libres pour le mois suivant. Les zones remplies mais non validées sont occupées.'};
const wallLabel=value=>value?value.slice(0,10).split('-').reverse().join('/')+' à '+value.slice(11,16):'—';
export async function renderNewsAutomations({container,api,isCurrent=()=>true,readOnly=false}){
 async function fetchData(){
  const result=await api('/api/news/automations');
  if(result.runtime){
   try{const event=await api('/api/stock-watch/automation');if(event?.job?.kind!=='stock-return'||!event.job.config)throw Error('Programmation stock indisponible');result.jobs.push({...event.job,stockVariables:event.variables,monitoringActive:event.monitoringActive,intervalMinutes:event.intervalMinutes});}
   catch{result.stockAutomationUnavailable=true;}
  }
  return result;
 }
 let data=await fetchData();if(!isCurrent())return;
 const styleUrl='/news-automations.css?v=20261230-switches';
 const oldStyle=document.querySelector('link[data-news-automations]');
 if(oldStyle){if(oldStyle.getAttribute('href')!==styleUrl)oldStyle.href=styleUrl;}
 else{const link=el('link');link.rel='stylesheet';link.href=styleUrl;link.setAttribute('data-news-automations','');document.head.append(link);}
 const status=el('p','','status-line'),runtimeBox=el('div','','news-automation-runtime'),newEditor=el('section','','news-automation-new-editor'),list=el('div','','news-automation-list');
 status.setAttribute('role','status');newEditor.hidden=true;
 const pendingToggles=new Set();let editing=null;
 const add=button('Ajouter une programmation',()=>openEditor(null,newEditor,null),'btn primary');
 container.replaceChildren(el('h3','Envois automatisés'),runtimeBox,...(readOnly?[]:[add]),status,newEditor,list);
 const targetLabel=job=>{const a=job.config.audience;if(a.mode==='default')return defaultLabels[job.kind];if(a.mode==='all')return 'Toute l’équipe';return a.mode==='users'?a.userIds.map(id=>data.people.find(p=>p.id===id)?.name||'Collaborateur inactif').join(', '):a.serviceIds.map(id=>data.services.find(s=>s.id===id)?.service||'Service indisponible').join(', ');};
 function setExpanded(control,open){
  if(!control)return;control.textContent=open?'−':'+';control.setAttribute('aria-expanded',String(open));
 }
 function closeEditor({discard=false,force=false}={}){
  if(!editing)return true;
  if(editing.busy&&!force)return false;
  if(editing.dirty&&!discard&&!window.confirm('Fermer ces détails sans enregistrer les modifications ?'))return false;
  setExpanded(editing.control,false);editing.host.replaceChildren();editing.host.hidden=true;editing=null;return true;
 }
 function openEditor(job,host,control){
  if(editing?.host===host){closeEditor();return;}
  if(!closeEditor())return;
  editing={job,host,control,dirty:false,busy:false};host.hidden=false;setExpanded(control,true);if(job?.kind==='stock-return')editStock(job,host,editing);else edit(job,host,editing);
 }
 function draw(){
  runtimeBox.replaceChildren();
  if(data.runtime){
   runtimeBox.append(el('h4',data.runtime.enabled?'Moteur d’envoi : actif':'Moteur d’envoi : en pause'),el('p','Contrôle toutes les 15 minutes, en heure de Paris. Les échéances antérieures à l’activation ou à la reprise ne sont pas renvoyées.','field-note'),el('p','Archivage automatique à l’expiration des messages (15 jours maximum, ou date prévue). Les messages sont conservés dans les archives, sans suppression.','field-note'));
   if(data.runtime.lastCheck)runtimeBox.append(el('p','Dernier contrôle : '+new Date(data.runtime.lastCheck).toLocaleString('fr-FR',{timeZone:'Europe/Paris'}),'field-note'));
   // No global pause button in normal operation. If the engine was previously paused,
   // keep a recovery action so that individual switches cannot misleadingly appear to send.
   if(!readOnly&&!data.runtime.enabled){const resume=button('Réactiver le moteur d’envoi',async()=>{if(!closeEditor()||pendingToggles.size)return;resume.disabled=true;try{await api('/api/news/automations/runtime','POST',{enabled:true});await reload();status.textContent='Moteur d’envoi réactivé.';}catch(error){status.textContent=error.message;}finally{resume.disabled=false;}});runtimeBox.append(resume);}
  }else runtimeBox.append(el('p','Les horaires sont en heure de Paris.','field-note'));
  list.replaceChildren();if(data.stockAutomationUnavailable)list.append(el('p','Programmation Retours en stock : module indisponible.','field-note'));if(!data.jobs.length)list.append(el('p','Aucune programmation enregistrée.','field-note'));
  for(const [index,job] of data.jobs.entries()){
   const row=el('article','','news-automation-row'),header=el('div','','news-automation-row-header'),info=el('div','','news-automation-row-info'),actions=el('div','','news-automation-actions'),detail=el('section','','news-automation-detail');
   detail.id='news-automation-detail-'+index;detail.hidden=true;
   const event=job.kind==='stock-return';
   const stateLine=el('div','','news-automation-state-line'),stateLabel=el('span','','news-automation-state-label'),timing=el('span',event?'Sur détection d’un retour en stock · contrôle prévu toutes les '+job.intervalMinutes+' min':frequencies[job.config.frequency]+' · '+job.config.time+' · '+(job.config.monthEnd?'dernier jour du mois':'à partir du '+job.config.startDate.split('-').reverse().join('/')),'news-automation-timing');
   const next=el('p','','field-note'),feedback=el('p','','status-line');feedback.setAttribute('role','status');feedback.hidden=true;
   const toggle=button('',async()=>{
    if(pendingToggles.has(job.id)||editing?.busy)return;
    pendingToggles.add(job.id);toggle.disabled=true;feedback.hidden=true;
    try{
     const result=await api(event?'/api/stock-watch/automation/status':'/api/news/automations/'+encodeURIComponent(job.id)+'/status','PATCH',{enabled:!job.enabled,revision:job.revision});
     if(!isCurrent())return;Object.assign(job,result);updateState();
    }catch(error){if(isCurrent()){feedback.textContent=error.message;feedback.hidden=false;}}
    finally{pendingToggles.delete(job.id);toggle.disabled=false;}
   },'news-automation-switch');
   toggle.setAttribute('role','switch');toggle.setAttribute('aria-label','Envoi automatique : '+job.name);
   function updateState(){
    stateLabel.textContent=job.enabled?'Actif':'Suspendu';stateLabel.classList.toggle('is-active',job.enabled);
    toggle.textContent=job.enabled?'ON':'OFF';toggle.setAttribute('aria-checked',String(job.enabled));toggle.title=job.enabled?'Suspendre cet envoi':'Activer cet envoi';
    next.textContent=event?(job.monitoringActive?'Prochain envoi : au prochain retour en stock confirmé':'Veille automatique non raccordée.'):'Prochain envoi : '+wallLabel(job.next)+(job.kind==='market-watch'?' · e-mail':'');
   }
   updateState();stateLine.append(stateLabel);if(!readOnly)stateLine.append(toggle);stateLine.append(timing);
   info.append(el('h4',job.name),stateLine,el('p','Destinataires : '+targetLabel(job)),next);
   const last=data.history.find(r=>r.automation_id===job.id);if(last)info.append(el('p','Dernière échéance : '+String(last.occurrence).slice(0,10).split('-').reverse().join('/')+' · '+({sent:'Envoyé à '+last.recipient_count+' destinataire(s)',skipped:'Aucun destinataire ou aucune action à rappeler',failed:last.error||'Échec de l’envoi'}[last.status]),last.status==='failed'?'error':'field-note'));
   if(!readOnly){
    const expand=button('+',()=>openEditor(job,detail,expand),'btn small news-automation-expand');expand.setAttribute('aria-label','Détails et modification : '+job.name);expand.setAttribute('aria-controls',detail.id);expand.setAttribute('aria-expanded','false');actions.append(expand);
   }
   header.append(info,actions);row.append(header,feedback,detail);list.append(row);
  }
 }
 async function reload(){data=await fetchData();if(isCurrent())draw();}
 function editStock(job,host,session){
  const form=el('form','','news-automation-form'),name=el('input'),text=el('textarea'),priority=el('select'),archive=el('input'),feedback=el('p','','status-line'),preview=el('pre','','news-automation-preview');
  name.required=true;name.maxLength=120;name.value=job.name;text.rows=7;text.maxLength=500;text.required=true;text.value=job.config.text;archive.type='checkbox';archive.checked=job.config.canArchive;
  for(const [value,label] of [['normal','Normale'],['important','Important']]){const option=el('option',label);option.value=value;priority.append(option);}priority.value=job.config.priority;
  const field=(title,input)=>{const label=el('label',title,'field');label.append(input);form.append(label);};
  field('Nom de la programmation',name);
  form.append(el('p','Déclenchement : uniquement après un retour en stock confirmé, jamais à échéance fixe. Contrôle prévu toutes les '+job.intervalMinutes+' minutes.','field-note'),el('p','Destinataires : toute l’équipe active. Aucun message si aucun produit n’est disponible.','field-note'));
  field('Texte du message — 500 caractères maximum',text);
  const vars=el('details');vars.append(el('summary','Variables disponibles'),el('p',job.stockVariables.map(v=>'{'+v+'}').join(' · ')));form.append(vars);
  field('Priorité',priority);field('Autoriser l’archivage du message',archive);
  const payload=()=>({name:name.value,enabled:job.enabled,revision:job.revision,config:{...job.config,text:text.value,priority:priority.value,canArchive:archive.checked}});
  const save=el('button','Enregistrer','btn primary');save.type='submit';const cancel=button('Annuler',()=>closeEditor({discard:true})),show=button('Aperçu du texte',async()=>{try{const result=await api('/api/stock-watch/automation/preview','POST',payload());preview.textContent=result.text;preview.hidden=false;}catch(error){feedback.textContent=error.message;}});
  preview.hidden=true;feedback.setAttribute('role','status');form.append(preview,feedback,show,cancel,save);host.replaceChildren(form);form.addEventListener('input',()=>{session.dirty=true;});form.addEventListener('change',()=>{session.dirty=true;});name.focus();
  form.onsubmit=async e=>{e.preventDefault();if(save.disabled||pendingToggles.size)return;session.busy=true;save.disabled=cancel.disabled=show.disabled=true;feedback.textContent='Enregistrement…';try{await api('/api/stock-watch/automation','PUT',payload());if(!isCurrent())return;closeEditor({discard:true,force:true});status.textContent='Programmation enregistrée.';await reload();}catch(error){feedback.textContent=error.message;}finally{session.busy=false;save.disabled=cancel.disabled=show.disabled=false;}};
 }
 function edit(job,host,session){
  const fresh=!job,config=job?.config||{frequency:'monthly',startDate:new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Paris'}),time:'08:00',monthEnd:false,text:'',priority:'normal',canArchive:true,audience:{mode:'users',userIds:[],serviceIds:[]}};
  const form=el('form','','news-automation-form'),heading=el('h4',fresh?'Nouvelle programmation':job.name),name=el('input'),enabled=el('input'),frequency=el('select'),start=el('input'),time=el('input'),end=el('input'),audience=el('select'),people=el('fieldset'),services=el('fieldset'),text=el('textarea'),priority=el('select'),archive=el('input'),feedback=el('p','','status-line'),preview=el('pre','','news-automation-preview');
  name.required=true;name.maxLength=120;name.value=job?.name||'';enabled.type=end.type=archive.type='checkbox';enabled.checked=job?.enabled??false;end.checked=config.monthEnd;archive.checked=config.canArchive;
  start.type='date';start.required=true;start.value=config.startDate;time.type='time';time.required=true;time.value=config.time;text.rows=8;text.maxLength=500;text.required=true;text.value=config.text;
  const field=(title,input)=>{const label=el('label',title,'field');label.append(input);form.append(label);};
  for(const [value,label]of Object.entries(frequencies)){const option=el('option',label);option.value=value;option.disabled=job?.kind==='market-watch'&&value!=='monthly';frequency.append(option);}frequency.value=config.frequency;
  for(const [value,label]of [['default','Destinataires habituels de ce rappel'],['users','Collaborateurs sélectionnés'],['services','Référents des services sélectionnés'],['all','Toute l’équipe active']]){const o=el('option',label);o.value=value;o.disabled=job?.kind==='market-watch'?value!=='users':value==='default'&&(fresh||job.kind==='custom');audience.append(o);}audience.value=job?.kind==='market-watch'?'users':config.audience.mode;
  people.append(el('legend','Collaborateurs actifs'));services.append(el('legend','Services — référent actuel'));
  const selectedUsers=new Set(config.audience.userIds),selectedServices=new Set(config.audience.serviceIds);
  for(const [items,box,selected]of [[data.people,people,selectedUsers],[data.services,services,selectedServices]])for(const item of items){const check=el('input'),label=el('label');check.type='checkbox';check.value=String(item.id);check.checked=selected.has(item.id);check.onchange=()=>check.checked?selected.add(item.id):selected.delete(item.id);label.append(check,el('span',item.service?item.service+' — '+(item.active?item.collaborator_name:'aucun référent actif'):item.name));box.append(label);}
  audience.onchange=()=>{people.hidden=audience.value!=='users';services.hidden=audience.value!=='services';};audience.onchange();
  for(const [value,label]of [['normal','Normale'],['important','Important']]){const o=el('option',label);o.value=value;priority.append(o);}priority.value=config.priority;
  if(fresh)form.append(heading);field('Nom de la programmation',name);if(fresh)field('Programmation active',enabled);field('Fréquence',frequency);field('Date de départ / jour d’envoi',start);field('Heure de Paris',time);field('Utiliser le dernier jour du mois (mensuel, trimestriel ou annuel)',end);form.append(el('p','Si le jour choisi n’existe pas dans un mois, l’envoi a lieu le dernier jour de ce mois. Pour une seule fois, choisissez une date et une heure futures.','field-note'));field('Destinataires',audience);form.append(people,services);
  if(notes[job?.kind])form.append(el('p',notes[job.kind],'field-note'));field('Texte du message — 500 caractères maximum',text);
  const variables=el('details');variables.append(el('summary','Variables disponibles'),el('p',data.variables.map(v=>'{'+v+'}').join(' · ')),el('p','{service} est renseigné pour les évaluations annuelles ; {emplacements} pour les zones merchandising libres.','field-note'));form.append(variables);field('Priorité',priority);field('Autoriser l’archivage du message',archive);
  const payload=()=>({name:name.value,enabled:job?job.enabled:enabled.checked,revision:job?.revision,config:{frequency:frequency.value,startDate:start.value,time:time.value,monthEnd:end.checked,text:text.value,priority:priority.value,canArchive:archive.checked,audience:{mode:audience.value,userIds:[...selectedUsers],serviceIds:[...selectedServices]}}});
  const save=el('button','Enregistrer','btn primary');save.type='submit';const cancel=button('Annuler',()=>closeEditor({discard:true})),show=button('Aperçu du texte',async()=>{feedback.textContent='';try{const result=await api('/api/news/automations/preview','POST',payload());preview.textContent=result.text;preview.hidden=false;}catch(error){feedback.textContent=error.message;}});preview.hidden=true;feedback.setAttribute('role','status');form.append(preview,feedback,show,cancel,save);host.replaceChildren(form);form.addEventListener('input',()=>{session.dirty=true;});form.addEventListener('change',()=>{session.dirty=true;});name.focus();
  form.onsubmit=async e=>{e.preventDefault();if(save.disabled||pendingToggles.size)return;session.busy=true;save.disabled=true;cancel.disabled=true;show.disabled=true;feedback.textContent='Enregistrement…';try{await api('/api/news/automations'+(job?'/'+encodeURIComponent(job.id):''),job?'PUT':'POST',payload());if(!isCurrent())return;closeEditor({discard:true,force:true});status.textContent='Programmation enregistrée.';await reload();}catch(error){feedback.textContent=error.message;}finally{session.busy=false;save.disabled=cancel.disabled=show.disabled=false;}};
 }
 draw();
}
