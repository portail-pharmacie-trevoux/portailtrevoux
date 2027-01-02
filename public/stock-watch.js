export async function renderStockWatch({container,api,isAdmin,isCurrent}){
 const css='/stock-watch.css?v=20270102-start-guide';if(!document.querySelector('link[data-stock-watch]')){const link=document.createElement('link');link.rel='stylesheet';link.href=css;link.setAttribute('data-stock-watch','');document.head.append(link);}
 const el=(tag,text='',cls='')=>{const node=document.createElement(tag);node.textContent=text;if(cls)node.className=cls;return node;};
 const button=(text,action,cls='btn')=>{const b=el('button',text,cls);b.type='button';b.onclick=action;return b;};
 const formatDate=value=>value&&Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',dateStyle:'short',timeStyle:'short'}).format(new Date(value)):'—';
 const lastConsultation=(target,check)=>{
  const success=check?.lastSuccessAt;
  target.append(el('small',success?'Dernière consultation réussie : '+formatDate(success):'Dernière consultation : jamais vérifiée','stock-watch-check-time'));
  if(check?.status==='authentication_required'||check?.status==='error'){
   const label=check.status==='authentication_required'?'Reconnexion nécessaire':'Vérification impossible';
   target.append(el('small',label+(check.checkedAt?' · '+formatDate(check.checkedAt):''),'stock-watch-check-time stock-watch-check-error'));
  }
 };
 const guide=el('section','','stock-watch-start-guide');guide.setAttribute('aria-label','Mise en route de la veille');
 guide.append(el('h3','Comment démarrer la veille automatique ?'));
 const steps=el('ol');
 for(const step of [
  'Sur le poste de déballage, allumer l’ordinateur et ouvrir Chrome.',
  'Cliquer sur Extensions (icône puzzle), puis sur « Portail+ — Veille produits en tension ».',
  'Cliquer sur « Ouvrir OCP » et « Ouvrir CERP Astera », puis se connecter chez chaque grossiste si nécessaire.',
  'Cocher « Activer les contrôles sur ce poste ». Laisser Chrome et l’onglet de veille ouverts, ordinateur éveillé.'
 ])steps.append(el('li',step));
 guide.append(steps,el('p','Contrôle automatique toutes les 10 minutes, selon la règle affichée ci-dessous. Pas besoin d’ouvrir ChatGPT. En cas de problème de connexion ou de poste non associé, prévenir un administrateur.','field-note'));
 const status=el('p','','status-line');status.setAttribute('role','status');
 const controls=el('div','','stock-watch-controls');
 const tableWrap=el('div','','stock-watch-table');
 const summary=el('p','','stock-watch-summary');
 const activity=el('p','','field-note');activity.setAttribute('role','status');
 container.replaceChildren(guide,controls,summary,activity,status,tableWrap);
 let pending=false;
 const run=async(action)=>{
  if(pending||!isCurrent())return;pending=true;
  controls.querySelectorAll('button,input').forEach(b=>b.disabled=true);
  tableWrap.querySelectorAll('button').forEach(b=>b.disabled=true);
  status.textContent='';
  try{await action();}
  catch(error){if(isCurrent())status.textContent=error.message;}
  finally{pending=false;if(isCurrent())container.querySelectorAll('button,input').forEach(b=>b.disabled=false);}
 };
 const addForm=el('form','','stock-watch-add');
 const ean=el('input');ean.type='text';ean.inputMode='numeric';ean.pattern='[0-9]{13}';ean.maxLength=13;ean.required=true;ean.placeholder='13 chiffres';
 const label=el('input');label.type='text';label.maxLength=150;label.placeholder='Nom du médicament (facultatif)';
 const eanLabel=el('label','Code EAN / CIP');eanLabel.append(ean);
 const nameLabel=el('label','Médicament');nameLabel.append(label);
 const add=el('button','Ajouter','btn primary');add.type='submit';addForm.append(eanLabel,nameLabel,add);
 addForm.onsubmit=event=>{
  event.preventDefault();
  void run(async()=>{
   await api('/api/stock-watch/items','POST',{ean:ean.value.trim(),label:label.value.trim()});
   if(!isCurrent())return;addForm.reset();await load();status.textContent='Produit ajouté au suivi.';
  });
 };
 const openAdmin=async()=>{
  const existing=container.querySelector('dialog.stock-watch-admin');
  if(existing){existing.remove();}
  const dialog=el('dialog','','people-administration-dialog stock-watch-admin');
  dialog.setAttribute('aria-label','Administration des produits en tension');
  const header=el('header');header.append(el('h2','Administration'),button('Fermer',()=>dialog.close()));
  const content=el('div','Chargement…');dialog.append(header,content);container.append(dialog);dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.showModal();
  try{
   const data=await api('/api/stock-watch/admin');if(!isCurrent()||!dialog.isConnected)return;
   const worker=data.worker||{},workerBox=el('section','','stock-watch-supplier');
   workerBox.append(el('h3','Poste de surveillance Chrome'),el('p',worker.schedule||'Du lundi au vendredi, 07 h 00 – 17 h 00 (heure de Paris)','field-note'),
    el('p',(worker.online?'Poste connecté':worker.paired?'Poste hors ligne':'Poste non associé')+' · Dernier passage : '+formatDate(worker.lastSeenAt)+' · Dernier contrôle : '+formatDate(worker.lastCompletedAt),'field-note'),
    el('p','Dernier résultat reçu : '+formatDate(worker.lastReportAt)+(worker.lastCycle?' · '+worker.lastCycle.processed+'/'+worker.lastCycle.expected+' produit(s) enregistrés'+(worker.lastCycle.failed?' · '+worker.lastCycle.failed+' échec(s)':''):''),'field-note'));
   const keyMessage=el('p','','status-line');keyMessage.setAttribute('role','status');
   const keyArea=el('div');const keyInput=el('input');keyInput.type='password';keyInput.readOnly=true;keyInput.setAttribute('aria-label','Clé d’association du poste');keyArea.hidden=true;
   const showKey=button('Afficher / masquer',()=>{keyInput.type=keyInput.type==='password'?'text':'password';});
   const copyKey=button('Copier la clé',async()=>{try{await navigator.clipboard.writeText(keyInput.value);keyMessage.textContent='Clé copiée. Collez-la dans l’extension Chrome dédiée.';}catch{keyInput.type='text';keyInput.select();keyMessage.textContent='Copiez la clé sélectionnée.';}});
   keyArea.append(el('p','Clé affichée une seule fois. À saisir uniquement dans l’extension du poste dédié.','field-note'),keyInput,showKey,copyKey);
   const pair=button(worker.paired?'Renouveler la clé du poste':'Associer un poste',async()=>{
    if(worker.paired&&!confirm('L’ancienne clé sera immédiatement révoquée. Continuer ?'))return;
    pair.disabled=true;
    try{const response=await api('/api/stock-watch/admin/worker','POST');if(!dialog.isConnected)return;worker.paired=true;keyInput.value=response.pairingKey;keyArea.hidden=false;pair.textContent='Renouveler la clé du poste';keyMessage.textContent='Nouvelle clé créée. Le poste attend son association.';}
    catch(error){keyMessage.textContent=error.message;}finally{pair.disabled=false;}
   },'btn primary');
   const revoke=button('Dissocier le poste',async()=>{
    if(!confirm('Arrêter la surveillance et révoquer la clé de ce poste ?'))return;
    try{await api('/api/stock-watch/admin/worker','DELETE');worker.paired=false;keyInput.value='';keyArea.hidden=true;pair.textContent='Associer un poste';keyMessage.textContent='Poste dissocié.';}catch(error){keyMessage.textContent=error.message;}
   });
   const modeLabel=el('label','Règle de surveillance');const modeSelect=el('select');
   for(const [value,title] of [['tab','Onglet de veille ouvert (sans restriction horaire)'],['both','Onglet ouvert, du lundi au vendredi de 7 h à 17 h'],['hours','Chrome ouvert, du lundi au vendredi de 7 h à 17 h']]){
    const option=el('option',title);option.value=value;modeSelect.append(option);
   }
   modeSelect.value=worker.mode||'hours';modeLabel.append(modeSelect);
   const modeSave=button('Enregistrer la règle',async()=>{
    try{const saved=await api('/api/stock-watch/admin/worker','PATCH',{mode:modeSelect.value});keyMessage.textContent='Règle enregistrée : '+saved.schedule+'.';}catch(error){keyMessage.textContent=error.message;}
   });
   workerBox.append(modeLabel,modeSave,pair,revoke,keyArea,keyMessage);
   content.replaceChildren(el('p','Consultation toutes les '+data.intervalMinutes+' minutes. Les connexions se font dans le navigateur du poste dédié ; aucun mot de passe ne lui est transmis par Portail+.','field-note'),workerBox);
   for(const [id,supplier] of Object.entries(data.suppliers)){
    const section=el('form','','stock-watch-supplier');section.autocomplete='off';
    const heading=el('h3',supplier.label),url=el('input');url.type='url';url.required=true;url.maxLength=500;url.placeholder='https://…';url.value=supplier.url||'';
    const searchUrl=el('input');searchUrl.type='text';searchUrl.maxLength=500;searchUrl.placeholder='Adresse de recherche contenant {ean}';searchUrl.value=supplier.searchUrl||'';
    const username=el('input');username.type='text';username.autocomplete='off';username.maxLength=250;username.placeholder=supplier.usernameConfigured?'Identifiant enregistré (laisser vide pour conserver)':'Saisir l’identifiant';username.required=false;
    const password=el('input');password.type='password';password.autocomplete='new-password';password.maxLength=1000;password.required=false;password.placeholder=supplier.passwordConfigured?'Mot de passe enregistré (laisser vide pour conserver)':'Saisir le mot de passe';
    const field=(title,input)=>{const label=el('label',title);label.append(input);return label;};
    const connectionState={connected:'Dernier contrôle réussi',authentication_required:'Reconnexion nécessaire dans Chrome',error:'Vérification impossible',not_checked:'Pas encore vérifié'};
    const checkInfo=el('div','','stock-watch-supplier-check');lastConsultation(checkInfo,worker.suppliers?.[id]);
    const configured=el('p',supplier.searchUrl?(connectionState[worker.suppliers?.[id]?.status]||'Adresse enregistrée — en attente du poste'):'Adresse de recherche à renseigner','field-note');
    const message=el('p','','status-line');message.setAttribute('role','status');
    const save=el('button','Enregistrer les accès','btn primary');save.type='submit';
    const clear=button('Effacer les accès',async()=>{
      if(!confirm('Supprimer les informations de connexion de ce grossiste ?'))return;
      clear.disabled=save.disabled=true;
      try{await api('/api/stock-watch/admin/'+id,'DELETE');if(!dialog.isConnected)return;url.value=searchUrl.value=username.value=password.value='';username.required=password.required=false;username.placeholder='Saisir l’identifiant';password.placeholder='Saisir le mot de passe';configured.textContent='Adresse de recherche à renseigner';checkInfo.replaceChildren();lastConsultation(checkInfo,null);message.textContent='Accès supprimés.';}
      catch(error){if(dialog.isConnected)message.textContent=error.message;}finally{clear.disabled=save.disabled=false;}
    });
    section.append(heading,configured,checkInfo,field('Adresse de l’espace professionnel',url),field('Adresse de recherche (remplacer le code par {ean})',searchUrl),field('Identifiant (facultatif, conservé dans le coffre)',username),field('Mot de passe (facultatif, conservé dans le coffre)',password),message,save,clear);
    section.onsubmit=async event=>{
     event.preventDefault();save.disabled=clear.disabled=true;message.textContent='';
     try{
      const updated=await api('/api/stock-watch/admin/'+id,'PUT',{url:url.value,searchUrl:searchUrl.value,username:username.value,password:password.value});
      if(!dialog.isConnected)return;url.value=updated.url;searchUrl.value=updated.searchUrl||'';username.value=password.value='';username.required=password.required=false;username.placeholder='Identifiant enregistré (laisser vide pour conserver)';password.placeholder='Mot de passe enregistré (laisser vide pour conserver)';configured.textContent=updated.searchUrl?'Adresse enregistrée — en attente du prochain contrôle':'Adresse de recherche à renseigner';if(!updated.searchUrl||updated.url!==supplier.url||updated.searchUrl!==supplier.searchUrl){checkInfo.replaceChildren();lastConsultation(checkInfo,null);}message.textContent='Accès enregistrés.';
     }catch(error){if(dialog.isConnected)message.textContent=error.message;}
     finally{save.disabled=clear.disabled=false;}
    };
    content.append(section);
   }
  }catch(error){if(isCurrent())content.textContent=error.message;}
 };
 const listActions=el('div','','action-row');
 listActions.append(button('Actualiser la liste',()=>void run(load)));
 if(isAdmin)listActions.append(button('⚙ Administration',()=>void openAdmin(),'btn stock-watch-admin-button'));
 controls.append(addForm,listActions);
 function draw(data){
  if(!isCurrent())return;
  addForm.hidden=!data.canEdit;
  summary.textContent=data.items.length+' produit'+(data.items.length!==1?'s':'')+' suivi'+(data.items.length!==1?'s':'')+' · '+(data.monitoringActive?'Poste connecté · contrôle toutes les '+data.intervalMinutes+' min':data.workerOnline?'Poste connecté · veille en attente / en pause':'Veille en attente du poste Chrome')+' · '+(data.schedule||'Lundi–vendredi, 7 h–17 h');
  const lastResult=data.lastReportAt||data.lastCompletedAt;
  const stale=data.workerOnline&&data.withinSchedule&&(!lastResult||Date.now()-Date.parse(lastResult)>data.intervalMinutes*2*60000);
  activity.textContent='Dernier passage : '+formatDate(data.lastSeenAt)+' · Dernier résultat reçu : '+formatDate(lastResult)+(data.lastCycle?' · '+data.lastCycle.processed+'/'+data.lastCycle.expected+' produit(s) enregistrés'+(data.lastCycle.failed?' · '+data.lastCycle.failed+' échec(s)':''):'')+(stale?' · Attention : aucun résultat récent malgré le poste connecté.':'');
  const table=el('table');const headers=table.createTHead().insertRow();
  for(const title of ['Code EAN / CIP','Médicament','OCP','CERP Astera',...(data.canEdit?['Actions']:[])]){
   const th=el('th',title);th.scope='col';const id=title==='OCP'?'ocp':title==='CERP Astera'?'cerp':null;if(id)lastConsultation(th,data.supplierChecks?.[id]);headers.append(th);
  }
  const body=table.createTBody();
  for(const item of data.items){
   const row=body.insertRow();row.insertCell().textContent=item.ean;row.insertCell().textContent=item.label||'—';
   for(const key of ['ocp','cerp']){
    const td=row.insertCell(),result=item[key];const states={available:'Disponible',unavailable:'Indisponible',error:'Vérification impossible',not_checked:'Non vérifié'};td.append(el('span',states[result?.status]||states.not_checked,'stock-watch-status '+(result?.status||'not_checked')));
    if(result?.checkedAt)td.append(el('small',formatDate(result.checkedAt),'stock-watch-check-time'));
   }
   if(data.canEdit){
    const remove=button('Supprimer',()=>{if(confirm('Retirer '+(item.label||item.ean)+' de la liste de suivi ?'))void run(async()=>{await api('/api/stock-watch/items/'+encodeURIComponent(item.ean),'DELETE');await load();status.textContent='Produit retiré du suivi.';});},'btn small');
    remove.setAttribute('aria-label','Supprimer '+(item.label||item.ean));row.insertCell().append(remove);
   }
  }
  if(!data.items.length){const cell=body.insertRow().insertCell();cell.colSpan=data.canEdit?5:4;cell.textContent='Aucun produit suivi pour le moment.';}
  tableWrap.replaceChildren(table);
 }
 let loadRevision=0;
 async function load(){const revision=++loadRevision,data=await api('/api/stock-watch');if(isCurrent()&&revision===loadRevision)draw(data);}
 // The view refreshes itself without mutating tasks, submitted forms or admin settings.
 // Do not keep polling after navigation or while an admin dialog is open.
 function scheduleRefresh(){
  setTimeout(async()=>{
   if(!isCurrent())return;
   if(!pending&&!container.querySelector('dialog[open]')&&document.visibilityState!=='hidden'){
    try{await load();}catch{if(isCurrent())activity.textContent='Actualisation temporairement impossible. Réessai automatique dans 30 secondes.';}
   }
   if(isCurrent())scheduleRefresh();
  },30000);
 }
 addForm.hidden=true;status.textContent='Chargement…';
 try{await load();if(isCurrent())status.textContent='';}catch(error){if(isCurrent())status.textContent=error.message;}
 if(isCurrent())scheduleRefresh();
}

