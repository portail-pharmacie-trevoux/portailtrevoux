import {laboratoryConditions} from './laboratory-conditions.js';
import {whatsappNumber} from './whatsapp.js';
const node=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;n.className=cls;return n;};
const button=(text,action,cls='btn')=>{const b=node('button',text,cls);b.type='button';b.onclick=action;return b;};
const fields=[['conditions','Conditions commerciales','textarea',4000],['franco','Franco : montant et conditions','textarea',1000],['commercialName','Nom et prénom du commercial','text',160],['commercialEmail','E-mail du commercial','email',254],['commercialPhone','Téléphone du commercial','tel',50],['labAddress','Adresse du laboratoire','textarea',500],['labPhone','Téléphone du laboratoire','tel',50],['labEmail','E-mail du laboratoire','email',254],['labWebsite','Site internet du laboratoire','url',500],['orderEmail','E-mail du service commandes','email',254],['customerNumber','Numéro de compte client','text',100],['notes','Informations complémentaires','textarea',4000]];
const logoImportKey=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
export function planLaboratoryLogoImport(files,labs){
 const groups=new Map(),entries=[];
 for(const file of files){
  const key=logoImportKey(file.name.replace(/\.(png|jpe?g|webp)$/i,'').replace(/^\d{2,3}[-_ ]+/,''));
  const entry={file,key,lab:null,reason:''};entries.push(entry);
  if(!/\.(png|jpe?g|webp)$/i.test(file.name)||!file.size||file.size>2*1024*1024){entry.reason='Format ou taille invalide (2 Mo maximum).';continue;}
  const group=groups.get(key)||[];group.push(entry);groups.set(key,group);
 }
 for(const [key,group] of groups){
  const matches=labs.filter(l=>logoImportKey(l.name)===key);
  for(const entry of group){
   if(!key||matches.length!==1){entry.reason=matches.length>1?'Plusieurs fiches correspondent.':'Aucune fiche correspondante.';continue;}
   entry.lab=matches[0];
   if(group.length!==1){entry.reason='Plusieurs fichiers pour la même fiche.';continue;}
   if(entry.lab.logoVersion)entry.reason='Logo déjà présent : conservé.';
  }
 }
 return entries;
}
const readLogoFile=file=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error('Impossible de lire le fichier.'));reader.readAsDataURL(file);});
export async function renderLaboratories({container,api,enableImport=false,canEdit=true,canSendEmail=true,isCurrent=()=>true,now=()=>new Date()}){
 let [labs,people]=await Promise.all([api('/api/laboratories'),api('/api/laboratories/responsibles')]);if(!isCurrent())return;
 const status=node('p','','status-line');status.setAttribute('role','status');let query='';
 const sorted=()=>labs.slice().sort((a,b)=>a.name.localeCompare(b.name,'fr',{sensitivity:'base'}));
 const logo=l=>{const image=node('img','','lab-logo');image.src='/api/laboratories/'+l.id+'/logo?v='+l.logoVersion;image.alt='Logo '+l.name;image.loading='lazy';image.onerror=()=>image.remove();return image;};
 const normalize=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 function directory(){
  if(!isCurrent())return;const top=node('div','','lab-toolbar universe-toolbar'),label=node('label','Rechercher un laboratoire');label.htmlFor='lab-search';const search=node('input');search.id='lab-search';search.type='search';search.value=query;search.placeholder='Nom, commercial, responsable…';
  const searchGroup=node('div','','universe-search'),actions=node('div','','universe-actions');searchGroup.append(label,search);if(canEdit)actions.append(button('Ajouter un laboratoire',()=>edit(),'btn primary'));top.append(searchGroup,actions);const grid=node('div','','lab-grid');
  const draw=()=>{grid.replaceChildren();const matches=sorted().filter(l=>normalize([l.name,l.commercialName,l.responsibleName||l.importedResponsibleName].join(' ')).includes(normalize(query)));if(!matches.length)grid.append(node('p',labs.length?'Aucun laboratoire ne correspond à la recherche.':'Aucun laboratoire ajouté. Créez la première fiche fournisseur.','empty'));
   matches.forEach(l=>{const b=button('',()=>detail(l),'lab-card');if(l.logoVersion)b.append(logo(l));b.append(node('strong',l.name),node('span','Commande : '+(l.orderMode==='pharmacie'?'Pharmacie':'Groupement')),node('span',l.orderMode==='pharmacie'?'Responsable : '+(l.responsibleName||l.importedResponsibleName||'À désigner'):'Commande via le groupement'));grid.append(b);});};
  search.oninput=()=>{query=search.value;draw();};container.replaceChildren(top,status,grid);
  if(enableImport){
   const administration=node('div','','lab-toolbar');
   administration.style.justifyContent='flex-end';
   const trigger=button('Administration',openImport,'btn admin-menu-trigger');
   trigger.setAttribute('aria-haspopup','dialog');
   administration.append(trigger);container.prepend(administration);
  }
  draw();
 }
 function openImport(){
  const dialog=node('dialog','','people-administration-dialog');
  dialog.setAttribute('aria-label','Administration des laboratoires');
  const header=node('header');
  const close=button('Fermer',()=>dialog.close());
  header.append(node('h2','Administration'),close);
  const section=node('details'),form=node('form'),file=node('input'),label=node('label','Sélectionner un fichier Excel '),feedback=node('p','','status-line');
  const submit=node('button','Importer les laboratoires','btn primary');
  file.type='file';file.accept='.xlsx';file.required=true;label.append(file);
  submit.type='submit';feedback.setAttribute('role','status');
  form.append(node('p','Utilisez le format de l’export Laboratoires (.xlsx, 100 fiches maximum). Les fiches existantes seront ignorées. Les documents joints sont exclus.'),label,submit,feedback);
  section.append(node('summary','Import d’un fichier Excel'),form);
  dialog.append(header,section);container.append(dialog);
  let imported=false,logoBusy=false;
  if(canEdit){
   const logos=node('details'),logoForm=node('form'),logoFile=node('input'),logoLabel=node('label','Sélectionner les fichiers PNG, JPEG ou WebP '),logoPreview=node('div'),logoStatus=node('p','','status-line'),logoSubmit=node('button','Importer les logos manquants','btn primary');
   logoFile.type='file';logoFile.multiple=true;logoFile.accept='.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp';logoFile.required=true;logoLabel.append(logoFile);logoSubmit.type='submit';logoSubmit.disabled=true;logoStatus.setAttribute('role','status');
   logoForm.append(node('p','Sélectionnez plusieurs logos, nommés comme les fiches (avec ou sans préfixe numérique). Les logos déjà présents, les noms ambigus et les fichiers sans fiche correspondante sont ignorés. Seul le logo est modifié.'),logoLabel,logoPreview,logoSubmit,logoStatus);
   logos.append(node('summary','Import groupé des logos'),logoForm);dialog.append(logos);
   let preview=[];
   const refreshPreview=()=>{
    preview=planLaboratoryLogoImport(Array.from(logoFile.files||[]),labs);
    logoPreview.replaceChildren();
    const eligible=preview.filter(e=>!e.reason);
    if(preview.length){
     logoPreview.append(node('p',eligible.length+' logo(s) à importer, '+(preview.length-eligible.length)+' fichier(s) ignoré(s).'));
     const list=node('ul');list.style.maxHeight='14rem';list.style.overflowY='auto';
     for(const e of preview)list.append(node('li',e.file.name+' → '+(e.lab?.name||'')+(e.reason?' — '+e.reason:'')));
     logoPreview.append(list);
    }
    logoSubmit.disabled=logoBusy||eligible.length===0;
   };
   logoFile.onchange=()=>{logoStatus.textContent='';refreshPreview();};
   logoForm.onsubmit=async event=>{
    event.preventDefault();if(logoBusy||logoSubmit.disabled||submit.disabled)return;
    const approved=preview.filter(e=>!e.reason);
    logoBusy=true;logoSubmit.disabled=logoFile.disabled=close.disabled=submit.disabled=file.disabled=true;
    let done=0,skipped=0;const failures=[];
    try{
     const fresh=await api('/api/laboratories');if(!isCurrent())return;labs=fresh;
     const current=planLaboratoryLogoImport(approved.map(e=>e.file),fresh),approvedIds=new Map(approved.map(e=>[e.file,e.lab.id]));
     for(let i=0;i<current.length;i++){
      if(!isCurrent())break;
      const e=current[i];logoStatus.textContent='Import '+(i+1)+' / '+current.length+' : '+(e.lab?.name||e.file.name);
      if(e.reason||e.lab?.id!==approvedIds.get(e.file)){skipped++;continue;}
      try{
       const fileData=await readLogoFile(e.file);
       if(!isCurrent())break;
       await api('/api/laboratories/'+e.lab.id+'/logo','POST',{fileData,revision:e.lab.revision});
       done++;imported=true;
      }catch(error){failures.push((e.lab?.name||e.file.name)+' : '+error.message);}
     }
     if(!isCurrent())return;
     logoStatus.textContent=done+' logo(s) importé(s), '+skipped+' ignoré(s), '+failures.length+' échec(s). '+failures.join(' ; ');
     status.textContent=logoStatus.textContent;
     labs=await api('/api/laboratories');if(isCurrent())refreshPreview();
    }catch(error){if(isCurrent())logoStatus.textContent=done+' logo(s) importé(s). '+error.message;}
    finally{logoBusy=false;logoFile.disabled=close.disabled=submit.disabled=file.disabled=false;if(isCurrent())refreshPreview();}
   };
  }
  dialog.addEventListener('close',async()=>{

   dialog.remove();
   if(!imported||!isCurrent())return;
   try{labs=await api('/api/laboratories');if(isCurrent()){query='';directory();}}
   catch(error){if(isCurrent())status.textContent=error.message;}
  },{once:true});
  dialog.addEventListener('cancel',event=>{if(submit.disabled)event.preventDefault();});
  form.onsubmit=async event=>{
   event.preventDefault();
   if(logoBusy||submit.disabled)return;
   const selected=file.files[0];
   if(!selected||!selected.size||selected.size>1024*1024||! /\.xlsx$/i.test(selected.name)){
    feedback.textContent='Choisissez un fichier .xlsx de 1 Mo maximum.';return;
   }
   submit.disabled=close.disabled=file.disabled=true;
   feedback.textContent='Import en cours…';
   try{
    const fileData=await new Promise((resolve,reject)=>{
     const reader=new FileReader();
     reader.onload=()=>resolve(reader.result.split(',')[1]);
     reader.onerror=()=>reject(Error('Impossible de lire le fichier.'));
     reader.readAsDataURL(selected);
    });
    const result=await api('/api/laboratories/import','POST',{fileData});
    if(!isCurrent())return;
    form.reset();
    imported=true;
    status.textContent=feedback.textContent=result.added+' fiche(s) ajoutée(s), '+result.skipped+' fiche(s) déjà présente(s).';
   }catch(error){if(isCurrent())feedback.textContent=error.message;}
   finally{submit.disabled=close.disabled=file.disabled=false;}
  };
  dialog.showModal();
 }
 async function removeLaboratory(l,control,feedback){
  if(!window.confirm('Retirer la fiche « '+l.name+' » du répertoire ? Si elle est liée à une autre fiche, elle sera conservée pour préserver ce lien. Sinon, elle et ses documents seront supprimés définitivement.'))return;
  control.disabled=true;
  feedback.textContent='';
  try{
   const result=await api('/api/laboratories/'+l.id,'DELETE',{revision:l.revision});
   if(!isCurrent()||!control.isConnected)return;
   labs=labs.filter(item=>item.id!==l.id);
   status.textContent=result.archived?'Fiche retirée du répertoire. Les liens existants sont conservés.':'Fiche supprimée.';
   directory();
  }catch(error){if(isCurrent())feedback.textContent=error.message;}
  finally{control.disabled=false;}
 }
 function detail(l){
  if(!isCurrent())return;const top=node('div','','lab-toolbar');top.append(button('Retour au répertoire',directory));if(canEdit)top.append(button('Modifier la fiche',()=>edit(l),'btn primary'));
  const feedback=node('p','','status-line');feedback.setAttribute('role','status');
  if(enableImport){
   const remove=button('Supprimer la fiche',()=>void removeLaboratory(l,remove,feedback),'btn danger');
   top.append(remove);
  }
  const sheet=node('article','','lab-sheet');if(l.logoVersion)sheet.append(logo(l));sheet.append(node('h3',l.name),node('p','Commande : '+(l.orderMode==='pharmacie'?'Pharmacie':'Groupement')));if(l.orderMode==='pharmacie')sheet.append(node('p','Responsable : '+(l.responsibleName||l.importedResponsibleName||'À désigner')));
  const periods=laboratoryConditions(l,now()),current=periods.current;
  sheet.append(node('p',current?'Conditions commerciales en vigueur du 01/01/'+current.year+' au 31/12/'+current.year:'Aucune condition commerciale en vigueur','field-note lab-conditions-status'));
  const archive=node('details','','lab-conditions-history'),archiveList=node('div');archive.append(node('summary','Historique des conditions commerciales'),archiveList);
  if(!periods.history.length)archiveList.append(node('p','Aucune autre condition enregistrée.'));
  periods.history.forEach(value=>{archiveList.append(node('h4',value.year?'Année '+value.year:'Conditions sans année renseignée'));if(value.year)archiveList.append(node('p','Validité : 01/01/'+value.year+' au 31/12/'+value.year,'field-note'));archiveList.append(node('p',value.conditions||'Conditions non renseignées'),node('p','Franco : '+(value.franco||'Non renseigné')));});sheet.append(archive);
  fields.forEach(([key,label])=>{const block=node('div','','lab-value'),heading=node('div','','lab-contact-heading');heading.append(node('h4',label));block.append(heading,node('p',(['conditions','franco'].includes(key)?current?.[key]:l[key])||'Non renseigné'));
   if(['commercialEmail','commercialPhone','labEmail','labPhone'].includes(key)){
    const isLab=key.startsWith('lab'),contact=isLab?'laboratory':'commercial',recipient=isLab?'le laboratoire':'le commercial',isMail=key.endsWith('Email'),number=isMail?null:whatsappNumber(l[key]),action=isMail?button('',()=>composeEmail(l,contact),'lab-contact-icon lab-contact-mail'):node(number?'a':'button','','lab-contact-icon lab-contact-whatsapp'),title=isMail?'Envoyer un e-mail au '+(isLab?'laboratoire':'commercial')+' depuis pharmacie.trevoux@gmail.com':'Ouvrir WhatsApp avec '+recipient;action.title=title;action.setAttribute('aria-label',title);
    if(isMail)action.disabled=!l[key]||!canSendEmail;else if(number){action.href='https://wa.me/'+number;action.target='_blank';action.rel='noopener noreferrer';}else{action.type='button';action.disabled=true;action.title='Renseignez un téléphone valide pour ouvrir WhatsApp.';}
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
    const path=document.createElementNS('http://www.w3.org/2000/svg','path');
    if(isMail){svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.7');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');path.setAttribute('d','M3 5h15a2 2 0 0 1 2 2v5M3 5v12a2 2 0 0 0 2 2h7M3 5l8.5 7L20 5M14 17h8m-3-3 3 3-3 3');}
    else{svg.setAttribute('fill','currentColor');path.setAttribute('d','M12 2a10 10 0 0 0-8.66 15L2 22l5.1-1.34A10 10 0 1 0 12 2zm0 1.8a8.2 8.2 0 1 1-4.4 15.12l-.3-.18-2.86.75.76-2.78-.2-.32A8.2 8.2 0 0 1 12 3.8zm-3.6 3.3c-.2 0-.5.1-.7.3-.3.3-1 1-1 2.3s1 2.6 1.2 2.8c.1.2 2 3 4.8 4.1.7.3 1.3.5 1.8.6.7.2 1.4.1 1.9 0 .6-.1 1.8-.7 2-1.4.3-.7.3-1.3.2-1.4-.1-.1-.3-.2-.6-.4l-1.9-.9c-.3-.1-.5-.2-.7.2l-.9 1.1c-.2.2-.4.2-.7.1-.3-.2-1.2-.5-2.3-1.5-.9-.8-1.5-1.8-1.7-2.1-.2-.3 0-.5.1-.6l.4-.5c.2-.2.3-.3.4-.5.1-.2 0-.4 0-.6l-.9-2.1c-.2-.5-.4-.5-.6-.5z');}
    svg.append(path);action.append(svg);heading.append(action);
   }sheet.append(block);
  });
  const documents=node('section','','lab-documents');container.replaceChildren(top,feedback,sheet,documents);void documentSection(l,documents);
 }
 function composeEmail(l,contact='commercial'){
  const isLab=contact==='laboratory',email=isLab?l.labEmail:l.commercialEmail;
  const dialog=node('dialog','','lab-email-dialog'),form=node('form'),subject=node('input'),text=node('textarea'),error=node('p','','status-line'),send=node('button','Envoyer depuis la pharmacie','btn primary'),cancel=button('Annuler',()=>dialog.close());
  subject.id='lab-email-subject';subject.required=true;subject.maxLength=200;subject.value='Pharmacie de Trévoux — '+l.name;text.id='lab-email-text';text.required=true;text.maxLength=6000;text.rows=10;text.value='Bonjour'+(!isLab&&l.commercialName?' '+l.commercialName:'')+',\n\n\n\nCordialement,\nPharmacie de Trévoux';
  const subjectLabel=node('label','Objet'),textLabel=node('label','Message');subjectLabel.htmlFor=subject.id;textLabel.htmlFor=text.id;const actions=node('div','','dialog-actions');send.type='submit';actions.append(cancel,send);error.setAttribute('role','status');form.append(node('h3',isLab?'Écrire au laboratoire':'Écrire au commercial'),node('p','De : pharmacie.trevoux@gmail.com'),node('p','À : '+email),subjectLabel,subject,textLabel,text,error,actions);dialog.append(form);document.body.append(dialog);dialog.addEventListener('close',()=>dialog.remove(),{once:true});const requestId=crypto.randomUUID();let sending=false;
  dialog.addEventListener('cancel',e=>{if(sending)e.preventDefault();});form.onsubmit=async e=>{e.preventDefault();if(sending)return;sending=true;send.disabled=cancel.disabled=true;subject.disabled=text.disabled=true;error.textContent='Envoi en cours…';try{await api('/api/laboratories/'+l.id+'/email','POST',{contact,email,subject:subject.value,text:text.value,requestId});error.textContent='E-mail envoyé à '+email+' depuis pharmacie.trevoux@gmail.com.';cancel.textContent='Fermer';}catch(err){error.textContent=err.message;cancel.textContent='Fermer';}finally{sending=false;cancel.disabled=false;}};dialog.showModal();text.focus();
 }
 async function documentSection(l,area){
  area.replaceChildren(node('h3','Documents du fournisseur'));const list=node('div'),message=node('p','','status-line');message.setAttribute('role','status');
  const form=node('form','','lab-doc-form'),titleLabel=node('label','Nom du document'),title=node('input'),fileLabel=node('label','Catalogue ou document PDF / Word (.docx)'),file=node('input');title.id='lab-doc-title';titleLabel.htmlFor=title.id;title.type='text';title.maxLength=200;title.required=true;file.id='lab-doc-file';fileLabel.htmlFor=file.id;file.type='file';file.accept='.pdf,.docx';file.required=true;file.onchange=()=>{if(file.files[0])title.value=file.files[0].name.replace(/\.(pdf|docx)$/i,'').slice(0,200);};
  const save=node('button','Importer le document','btn primary');save.type='submit';form.append(titleLabel,title,fileLabel,file,node('p','10 Mo maximum par document. Accessible aux collaborateurs autorisés à cet espace.','field-note'),save);area.append(list);if(canEdit)area.append(form);area.append(message);
  async function reload(){
   const docs=await api('/api/laboratories/'+l.id+'/documents');if(!isCurrent()||!area.isConnected)return;list.replaceChildren();
   if(!docs.length)list.append(node('p','Aucun document ajouté.','field-note'));
   docs.forEach(d=>{
    const row=node('div','','lab-doc-row'),link=node('a','Télécharger','btn small');link.href='/api/laboratories/'+l.id+'/documents/'+d.id+'/file';row.append(node('strong',d.title),node('small',d.file_name),link);
    if(canEdit&&d.canRename){
     const rename=button('Renommer',()=>{
      if(row.querySelector('.lab-doc-rename'))return;
      const editor=node('form','','lab-doc-form lab-doc-rename'),label=node('label','Nouvel intitulé du document'),input=node('input'),error=node('p','','status-line'),save=node('button','Enregistrer','btn primary small'),cancel=button('Annuler',()=>{editor.remove();rename.disabled=false;},'btn small');
      input.id='lab-doc-rename-'+d.id;input.type='text';input.maxLength=200;input.required=true;input.value=d.title;label.htmlFor=input.id;save.type='submit';error.setAttribute('role','status');editor.append(label,input,save,cancel,error);row.append(editor);rename.disabled=true;input.focus();input.select();
      editor.onsubmit=async e=>{e.preventDefault();if(save.disabled)return;save.disabled=cancel.disabled=true;error.textContent='Enregistrement…';try{await api('/api/laboratories/'+l.id+'/documents/'+d.id,'PUT',{title:input.value,previousTitle:d.title});if(isCurrent()&&area.isConnected){await reload();message.textContent='Intitulé du document enregistré.';}}catch(err){if(isCurrent()&&editor.isConnected){error.textContent=err.message;save.disabled=cancel.disabled=false;}}};
     },'btn small');row.append(rename);
    }
    if(canEdit)row.append(button('Supprimer',async()=>{if(!confirm('Supprimer le document « '+d.title+' » ?'))return;try{await api('/api/laboratories/'+l.id+'/documents/'+d.id,'DELETE',{});await reload();}catch(e){message.textContent=e.message;}},'btn small danger'));list.append(row);
   });
  }
  form.onsubmit=async e=>{e.preventDefault();if(save.disabled)return;save.disabled=true;message.textContent='Import en cours…';try{const selected=file.files[0];if(!selected||!selected.size||selected.size>10*1024*1024||! /\.(pdf|docx)$/i.test(selected.name))throw Error('Choisissez un PDF ou Word de 10 Mo maximum.');const fileData=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error('Impossible de lire le fichier.'));reader.readAsDataURL(selected);});await api('/api/laboratories/'+l.id+'/documents','POST',{title:title.value,fileName:selected.name,fileData});if(!isCurrent()||!area.isConnected)return;form.reset();message.textContent='Document importé.';await reload();}catch(e){if(isCurrent()&&area.isConnected)message.textContent=e.message;}finally{save.disabled=false;}};
  try{await reload();}catch(e){if(isCurrent()&&area.isConnected)message.textContent=e.message;}
 }
 function edit(l=null){
  if(!isCurrent())return;const form=node('form','','lab-form'),inputs={};form.append(node('h3',l?'Modifier '+l.name:'Ajouter un laboratoire'));
  function field(key,label,type,max){const labelNode=node('label',label),input=node(type==='textarea'?'textarea':'input');input.id='lab-'+key;labelNode.htmlFor=input.id;if(type!=='textarea')input.type=type;else input.rows=3;input.maxLength=max;input.value=l?.[key]||'';inputs[key]=input;form.append(labelNode,input);return input;}
  field('name','Nom du laboratoire','text',160).required=true;
  const modeLabel=node('label','Commande');modeLabel.htmlFor='lab-order-mode';const mode=node('select');mode.id='lab-order-mode';for(const [value,text] of [['pharmacie','Pharmacie'],['groupement','Groupement']]){const o=node('option',text);o.value=value;mode.append(o);}mode.value=l?.orderMode||'pharmacie';
  const responsibleBox=node('div'),responsibleLabel=node('label','Collaborateur responsable');responsibleLabel.htmlFor='lab-responsible';const responsible=node('select');responsible.id='lab-responsible';const empty=node('option','Choisir le responsable');empty.value='';responsible.append(empty);const uniquePeople=new Map();
  for(const person of people){
   const key=normalize(person.name).trim().replace(/\s+/g,' ');
   if(!key)continue;
   if(!uniquePeople.has(key)||String(person.id)===String(l?.responsibleId))uniquePeople.set(key,person);
  }
  for(const person of uniquePeople.values()){
   const option=node('option',person.name);
   option.value=person.id;
   responsible.append(option);
  }
  if(l?.responsibleId&&!Array.from(responsible.options).some(option=>String(option.value)===String(l.responsibleId))){const old=node('option',(l.responsibleName||'Ancien collaborateur')+' (profil historique)');old.value=l.responsibleId;responsible.append(old);}
  responsible.value=l?.responsibleId||'';responsibleBox.append(responsibleLabel,responsible);form.append(modeLabel,mode,responsibleBox);
  const toggle=()=>{responsibleBox.hidden=mode.value!=='pharmacie';responsible.required=mode.value==='pharmacie';responsible.disabled=mode.value!=='pharmacie';};mode.onchange=toggle;toggle();
  const logoLabel=node('label','Logo de la marque');logoLabel.htmlFor='lab-logo-file';const logoFile=node('input');logoFile.id='lab-logo-file';logoFile.type='file';logoFile.accept='.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp';
  const help=node('p','PNG, JPEG ou WebP — 2 Mo maximum. Le logo sera affiché sur la tuile.','field-note');const find=node('a','Rechercher le logo sur internet','btn small');find.href='https://www.google.com/search?tbm=isch&q='+encodeURIComponent((l?.name||'laboratoire')+' logo officiel');find.target='_blank';find.rel='noopener noreferrer';inputs.name.oninput=()=>find.href='https://www.google.com/search?tbm=isch&q='+encodeURIComponent(inputs.name.value+' logo officiel');
  form.append(logoLabel,logoFile,help,find);let removeLogo=null;if(l?.logoVersion){form.append(logo(l));removeLogo=node('input');removeLogo.type='checkbox';const removeLabel=node('label','Retirer le logo actuel');removeLabel.prepend(removeLogo);form.append(removeLabel);}
  const year=field('conditionsYear','Année civile des conditions commerciales','number',4);year.min=2000;year.max=2100;year.step=1;year.value=l?.conditionsYear||new Date().getFullYear();year.required=true;form.append(node('p','La validité couvre le 1er janvier au 31 décembre. Changer d’année conserve les conditions et le franco des années précédentes.','field-note'));
  fields.forEach(([key,label,type,max])=>field(key,label,type,max));year.onchange=()=>{const selectedYear=year.value,entry=l?.conditionsHistory?.[selectedYear]||(String(l?.conditionsYear)===selectedYear?{conditions:l.conditions,franco:l.franco}:null);inputs.conditions.value=entry?.conditions||'';inputs.franco.value=entry?.franco||'';};const error=node('p','','error');error.setAttribute('role','alert');const actions=node('div','','dialog-actions'),save=node('button','Enregistrer la fiche','btn primary');save.type='submit';const cancel=button('Annuler',()=>l?detail(l):directory());actions.append(cancel,save);form.append(error,actions);container.replaceChildren(form);
  form.onsubmit=async e=>{e.preventDefault();if(save.disabled||!isCurrent())return;error.textContent='';save.disabled=true;cancel.disabled=true;
   const body={...Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.value])),orderMode:mode.value,responsibleId:mode.value==='pharmacie'?Number(responsible.value):null,...(l?{revision:l.revision}:{})};
   try{const selected=logoFile.files[0];let fileData=null;if(selected){if(!selected.size||selected.size>2*1024*1024||! /\.(png|jpe?g|webp)$/i.test(selected.name))throw Error('Choisissez un logo PNG, JPEG ou WebP de 2 Mo maximum.');fileData=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error('Le logo ne peut pas être lu.'));reader.readAsDataURL(selected);});}
    const saved=await api('/api/laboratories'+(l?'/'+l.id:''),l?'PUT':'POST',body);if(fileData||removeLogo?.checked){try{await api('/api/laboratories/'+saved.id+'/logo',fileData?'POST':'DELETE',fileData?{fileData,revision:saved.revision}:{revision:saved.revision});}catch(e){labs=await api('/api/laboratories');if(isCurrent()){status.textContent='Fiche enregistrée, mais logo non modifié : '+e.message;directory();}return;}}const fresh=await api('/api/laboratories');if(!isCurrent())return;labs=fresh;status.textContent='Fiche enregistrée.';directory();}catch(e){if(isCurrent())error.textContent=e.message;}finally{save.disabled=false;cancel.disabled=false;}
  };inputs.name.focus();
 }
 directory();
}
