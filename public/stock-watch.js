export async function renderStockWatch({container,api,isAdmin,isCurrent}){
 const css='/stock-watch.css?v=1';if(!document.querySelector('link[data-stock-watch]')){const link=document.createElement('link');link.rel='stylesheet';link.href=css;link.setAttribute('data-stock-watch','');document.head.append(link);}
 const el=(tag,text='',cls='')=>{const node=document.createElement(tag);node.textContent=text;if(cls)node.className=cls;return node;};
 const button=(text,action,cls='btn')=>{const b=el('button',text,cls);b.type='button';b.onclick=action;return b;};
 const status=el('p','','status-line');status.setAttribute('role','status');
 const controls=el('div','','stock-watch-controls');
 const tableWrap=el('div','','stock-watch-table');
 const summary=el('p','','stock-watch-summary');
 container.replaceChildren(controls,summary,status,tableWrap);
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
   content.replaceChildren(el('p','Contrôle prévu toutes les '+data.intervalMinutes+' minutes. Connexions automatiques à raccorder.','field-note'),el('p','Les informations de connexion sont chiffrées dans la base Scalingo. Le mot de passe et l’identifiant enregistrés ne sont jamais affichés. Laissez les champs vides pour les conserver.','field-note'));
   for(const [id,supplier] of Object.entries(data.suppliers)){
    const section=el('form','','stock-watch-supplier');section.autocomplete='off';
    const heading=el('h3',supplier.label),url=el('input');url.type='url';url.required=true;url.maxLength=500;url.placeholder='https://…';url.value=supplier.url||'';
    const username=el('input');username.type='text';username.autocomplete='off';username.maxLength=250;username.placeholder=supplier.usernameConfigured?'Identifiant enregistré (laisser vide pour conserver)':'Saisir l’identifiant';username.required=!supplier.usernameConfigured;
    const password=el('input');password.type='password';password.autocomplete='new-password';password.maxLength=1000;password.required=!supplier.passwordConfigured;password.placeholder=supplier.passwordConfigured?'Mot de passe enregistré (laisser vide pour conserver)':'Saisir le mot de passe';
    const field=(title,input)=>{const label=el('label',title);label.append(input);return label;};
    const configured=el('p',supplier.passwordConfigured&&supplier.usernameConfigured?'Accès enregistrés — connexion non raccordée':'Accès non renseignés','field-note');
    const message=el('p','','status-line');message.setAttribute('role','status');
    const save=el('button','Enregistrer les accès','btn primary');save.type='submit';
    const clear=button('Effacer les accès',async()=>{
      if(!confirm('Supprimer les informations de connexion de ce grossiste ?'))return;
      clear.disabled=save.disabled=true;
      try{await api('/api/stock-watch/admin/'+id,'DELETE');if(!dialog.isConnected)return;url.value=username.value=password.value='';username.required=password.required=true;username.placeholder='Saisir l’identifiant';password.placeholder='Saisir le mot de passe';configured.textContent='Accès non renseignés';message.textContent='Accès supprimés.';}
      catch(error){if(dialog.isConnected)message.textContent=error.message;}finally{clear.disabled=save.disabled=false;}
    });
    section.append(heading,configured,field('Adresse de l’espace professionnel',url),field('Identifiant',username),field('Mot de passe',password),message,save,clear);
    section.onsubmit=async event=>{
     event.preventDefault();save.disabled=clear.disabled=true;message.textContent='';
     try{
      const updated=await api('/api/stock-watch/admin/'+id,'PUT',{url:url.value,username:username.value,password:password.value});
      if(!dialog.isConnected)return;url.value=updated.url;username.value=password.value='';username.required=password.required=false;username.placeholder='Identifiant enregistré (laisser vide pour conserver)';password.placeholder='Mot de passe enregistré (laisser vide pour conserver)';configured.textContent='Accès enregistrés — connexion non raccordée';message.textContent='Accès enregistrés.';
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
  summary.textContent=data.items.length+' produit'+(data.items.length!==1?'s':'')+' suivi'+(data.items.length!==1?'s':'')+' · Veille prévue toutes les '+data.intervalMinutes+' min (non activée)';
  const table=el('table');const headers=table.createTHead().insertRow();
  for(const title of ['Code EAN / CIP','Médicament','OCP','CERP Astera',...(data.canEdit?['Actions']:[])]){
   const th=el('th',title);th.scope='col';headers.append(th);
  }
  const body=table.createTBody();
  for(const item of data.items){
   const row=body.insertRow();row.insertCell().textContent=item.ean;row.insertCell().textContent=item.label||'—';
   for(const key of ['ocp','cerp']){
    const td=row.insertCell(),result=item[key];const states={available:'Disponible',unavailable:'Indisponible',error:'Vérification impossible',not_checked:'Non vérifié'};td.append(el('span',states[result?.status]||states.not_checked,'stock-watch-status '+(result?.status||'not_checked')));
    if(result?.checkedAt)td.append(el('small',new Date(result.checkedAt).toLocaleString('fr-FR',{timeZone:'Europe/Paris'})));
   }
   if(data.canEdit){
    const remove=button('Supprimer',()=>{if(confirm('Retirer '+(item.label||item.ean)+' de la liste de suivi ?'))void run(async()=>{await api('/api/stock-watch/items/'+encodeURIComponent(item.ean),'DELETE');await load();status.textContent='Produit retiré du suivi.';});},'btn small');
    remove.setAttribute('aria-label','Supprimer '+(item.label||item.ean));row.insertCell().append(remove);
   }
  }
  if(!data.items.length){const cell=body.insertRow().insertCell();cell.colSpan=data.canEdit?5:4;cell.textContent='Aucun produit suivi pour le moment.';}
  tableWrap.replaceChildren(table);
 }
 async function load(){const data=await api('/api/stock-watch');if(isCurrent())draw(data);}
 addForm.hidden=true;status.textContent='Chargement…';
 try{await load();if(isCurrent())status.textContent='';}catch(error){if(isCurrent())status.textContent=error.message;}
}
