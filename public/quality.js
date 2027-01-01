const el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;};
function qualitySnapshot(){
 const section=el('section','','quality-snapshot');
 const heading=el('h3','Bilan qualité de l’officine','quality-snapshot-heading');
 heading.id='quality-snapshot-heading';
 section.setAttribute('aria-labelledby',heading.id);
 section.append(heading,el('p','Autoévaluation Ma DQO Perso · 29 décembre 2026','field-note'));
 const scores=[
  ['Score global',59,74,74],
  ['Prise en charge et information des usagers',50,84,83],
  ['Dispensation',62,79,77],
  ['Missions et services',59,68,67],
  ['Moyens de fonctionnement de l’officine',61,75,75]
 ];
 const list=el('div','','quality-snapshot-grid');
 for(const [label,score,national,regional] of scores){
  const card=el('article','','quality-snapshot-card');
  card.append(el('h4',label),el('strong',score+' %','quality-snapshot-score'));
  const gauge=el('meter','','quality-snapshot-meter');
  gauge.min=0;
  gauge.max=100;
  gauge.value=score;
  gauge.setAttribute('aria-label',label+' · score de l’officine');
  card.append(gauge,el('p','National '+national+' % · Régional '+regional+' %','quality-snapshot-reference'));
  list.append(card);
 }
 section.append(list);
 return section;
}
// Shared, decorative line pictograms: the adjacent labels remain accessible.
const qualityIcons={
 procedures:'<path d="M7 17h10M6 17v3h12v-3M8 17l1-5h6l1 5M10 12V8a2 2 0 0 1 4 0v4"/><path d="m17 5 1.5 1.5L21 4"/>',
 referents:'<path d="M5 8a7 7 0 0 1 14 0H5Z"/><path d="M7 8v2a5 5 0 0 0 10 0V8M4 21v-2a6 6 0 0 1 6-5h4a6 6 0 0 1 6 5v2M5 8h15M12 3v2"/>',
 cold:'<path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 3 3-3M9 20l3-3 3 3M4 10l4-1.1L7 5M20 14l-4 1.1 1 3.9M4 14l4 1.1-1 3.9M20 10l-4-1.1L17 5"/>',
 temperature:'<path d="M9 14.5V5a3 3 0 0 1 6 0v9.5a5 5 0 1 1-6 0Z"/><path d="M12 9v8m5-9h3m-3 4h3"/><circle cx="12" cy="18" r="1.5" fill="currentColor" stroke="none"/>',
 alert:'<path d="M10.3 4.2a2 2 0 0 1 3.4 0l8 13.8a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3Z"/><path d="M12 9v4m0 4h.01"/>',
 errors:'<path d="M5 20a5 5 0 0 1-1-7l7-7a5 5 0 0 1 7 7l-7 7a5 5 0 0 1-6 0ZM8 9l7 7M20 3v4m-2-2h4"/>',
 calls:'<path d="m5 3 4 4-2 3a15 15 0 0 0 7 7l3-2 4 4c-1 3-3 3-5 2C9 19 5 15 3 8 2 6 2 4 5 3Z"/><path d="M15 3a7 7 0 0 1 6 6m-6-2a3 3 0 0 1 2 2"/>',
 payments:'<rect x="2.5" y="5" width="19" height="14" rx="3"/><path d="M3 9h18M6 15h4m4-1 3 3m0-3-3 3"/>',
 interviews:'<path d="M20 10a7 7 0 0 1-7 7H8l-4 3v-5a7 7 0 0 1 1-12h8a7 7 0 0 1 7 7Z"/><path d="M8 10h.01m4 0h.01m4 0h.01M20 13a5 5 0 0 1 1 6v3l-3-2h-4"/>',
 training:'<path d="m2 8 10-5 10 5-10 5-10-5Zm4 2v7c3 3 9 3 12 0v-7m4-2v7"/>'
};
function qualityAction(title,icon,action){
 const button=el('button','','btn primary quality-action');button.type='button';
 const pictogram=el('span','','quality-action-icon');pictogram.setAttribute('aria-hidden','true');
 pictogram.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" focusable="false">'+qualityIcons[icon]+'</svg>';
 button.append(pictogram,el('span',title,'quality-action-label'));button.onclick=action;return button;
}
export function renderQuality({container,api,isCurrent=()=>true,onOpenProcedures,canAccessProcedures=true}) {
 const grid=el('div','','quality-hub'),status=el('p','','field-note'),support=el('div','','quality-hub quality-hub-resources');
 support.setAttribute('aria-label','Procédures et référents services');grid.setAttribute('aria-label','Suivis de la démarche qualité');status.setAttribute('role','status');
 const onBack=()=>renderQuality({container,api,isCurrent,onOpenProcedures,canAccessProcedures});
 const open=(load,name)=>()=>{void load().then(m=>{if(isCurrent()&&container.contains(grid))m[name]({container,api,isCurrent,onBack});}).catch(e=>{if(isCurrent()&&container.contains(grid))status.textContent=e.message;});};
 if(canAccessProcedures&&onOpenProcedures)support.append(qualityAction('Procédures','procedures',onOpenProcedures));
 support.append(qualityAction('Référents services','referents',()=>void renderServices()));
 const pending=title=>()=>{status.textContent=title+' : contenu à venir.';};
 const tiles=[
  ['Suivi de la chaîne du froid','cold',open(()=>import('./quality-cold-chain.js?v=20270101-cold-chain'),'renderColdChain')],
  ['Suivi des relevés de température','temperature',open(()=>import('./temperatures.js?v=20261223-import-loading'),'renderTemperatures')],
  ['Suivi des alertes sanitaires et retraits de lots','alert',pending('Suivi des alertes sanitaires et retraits de lots')],
  ['Suivi des erreurs de délivrance','errors',open(()=>import('./quality-errors.js?v=20261230-active-directory'),'renderQualityErrors')],
  ['Suivi des appels aux prescripteurs','calls',open(()=>import('./quality-prescriber-calls.js'),'renderPrescriberCalls')],
  ['Suivi des rejets tiers payant','payments',open(()=>import('./quality-tiers-payant.js'),'renderTiersPayant')],
  ['Suivi des entretiens officinaux','interviews',pending('Suivi des entretiens officinaux')],
  ['Suivi des formations','training',open(()=>import('./quality-training.js'),'renderQualityTraining')]
 ];
 for(const [title,icon,action] of tiles)grid.append(qualityAction(title,icon,action));
 container.replaceChildren(support,qualitySnapshot(),grid,status);
 async function renderServices(){
  const back=el('button','← Démarche qualité','btn');back.type='button';back.onclick=()=>renderQuality({container,api,isCurrent,onOpenProcedures,canAccessProcedures});
  const area=el('div'),error=el('p','','error');error.setAttribute('role','alert');container.replaceChildren(back,el('h3','Référents services'),area,error);
  const current=()=>isCurrent()&&container.contains(area);
  let data;
  const run=async fn=>{error.textContent='';try{await fn();}catch(e){if(current())error.textContent=e.message;}};
  const load=async()=>{data=await api('/api/quality/services');if(current())draw();};
  function draw(){
   area.replaceChildren();
   if(data.isAdmin){const actions=el('div','','universe-actions'),add=el('button','Créer une fiche service','btn primary'),restore=el('button','Importer les icônes et évaluations 2026','btn');add.type=restore.type='button';add.onclick=()=>edit();restore.onclick=()=>importHistory();actions.append(add,restore);area.append(actions);}
   if(!data.services.length)area.append(el('p','Aucune fiche service pour le moment.','empty'));
   const list=el('div','','quality-services-list');area.append(list);
   for(const row of data.services){
    const card=el('article','','quality-service-card');if(row.has_icon){const image=el('img','','quality-service-icon');image.src='/api/quality/services/'+row.id+'/icon?v='+row.icon_version;image.alt='';image.onerror=()=>image.remove();card.append(image);}card.append(el('h4',row.service),el('p','Référent : '+row.collaborator_name),el('h5','Missions associées'),el('p',row.missions||'Non renseignées','quality-missions'));
    const date=row.evaluations[data.year]?new Date(row.evaluations[data.year]).toLocaleDateString('fr-FR',{timeZone:'Europe/Paris'}):null;
    card.append(el('p','Évaluation annuelle '+data.year+(date?' — réalisée le '+date:' — à réaliser'),'field-note'));
    const evaluate=el('button',data.isAdmin?(date?'Consulter / modifier l’évaluation annuelle':'Réaliser l’évaluation annuelle'):'Consulter l’évaluation annuelle','btn primary');evaluate.type='button';evaluate.disabled=!data.isAdmin&&!date;evaluate.onclick=()=>evaluation(row,data.year);card.append(evaluate);
    const history=Object.keys(row.evaluations).filter(y=>Number(y)!==data.year).sort().reverse();for(const year of history){const previous=el('button','Évaluation '+year+' — '+new Date(row.evaluations[year]).toLocaleDateString('fr-FR',{timeZone:'Europe/Paris'}),'btn small');previous.type='button';previous.onclick=()=>evaluation(row,Number(year));card.append(previous);}
    if(data.isAdmin){const actions=el('div','','universe-actions'),modify=el('button','Modifier','btn'),del=el('button','Supprimer','btn');modify.type=del.type='button';modify.onclick=()=>edit(row);del.onclick=()=>{if(confirm('Supprimer la fiche « '+row.service+' » et ses évaluations ?')){del.disabled=true;void run(async()=>{try{await api('/api/quality/services/'+row.id,'DELETE',{revision:row.revision});await load();}catch(e){del.disabled=false;throw e;}});}};actions.append(modify,del);card.append(actions);}
    list.append(card);
   }
  }
  function importHistory(){
   const dialog=el('dialog','','people-administration-dialog'),title=el('h3','Réimporter l’historique Render 2026'),note=el('p','Sélectionnez le fichier JSON récupéré depuis Render. Seules les icônes et évaluations 2026 manquantes sont ajoutées, lorsque le nom du service et celui du référent correspondent.','field-note');
   const file=el('input');file.type='file';file.accept='.json,application/json';file.setAttribute('aria-label','Export des référents Render 2026');
   const status=el('p','','field-note');status.setAttribute('role','status');
   const results=el('div'),actions=el('div','','dialog-actions'),close=el('button','Fermer','btn'),preview=el('button','Vérifier les correspondances','btn'),apply=el('button','Importer les éléments manquants','btn primary');
   close.type=preview.type=apply.type='button';apply.disabled=true;preview.disabled=true;
   let bundle=null,plan=null,busy=false,imported=false;
   const refreshButtons=()=>{file.disabled=busy||imported;close.disabled=busy;preview.disabled=busy||imported||!file.files.length;apply.disabled=busy||imported||!plan||!(plan.counts.icons+plan.counts.evaluations);};
   const setStatus=(message,err=false)=>{status.textContent=message;status.className=err?'error':'field-note';};
   const labels={add:'À importer',present:'Déjà présent · conservé',unmatched:'Non rapproché',absent:'—'};
   function drawPreview(){
    results.replaceChildren();
    const c=plan.counts;results.append(el('p',c.icons+' icône(s) et '+c.evaluations+' évaluation(s) à importer. '+c.preservedIcons+' icône(s) et '+c.preservedEvaluations+' évaluation(s) déjà présentes seront conservées.'));
    if(c.unmatched)results.append(el('p',c.unmatched+' fiche(s) sans correspondance unique : elles seront ignorées.','error'));
    const list=el('div','','quality-services-list');
    for(const row of plan.rows){
     const card=el('article','','quality-service-card');
     card.append(el('strong',row.service),el('p','Référent : '+row.collaborator),el('p','Icône : '+labels[row.icon],'field-note'),el('p','Évaluation 2026 : '+labels[row.evaluation],'field-note'));
     if(row.evaluation==='add'&&!row.evaluatorMatched)card.append(el('p','Évaluateur d’origine non rapproché : aucune attribution nominative.','field-note'));
     list.append(card);
    }
    results.append(list);
   }
   file.onchange=()=>{bundle=null;plan=null;results.replaceChildren();setStatus('');refreshButtons();};
   preview.onclick=async()=>{
    if(busy||!file.files.length)return;busy=true;plan=null;results.replaceChildren();setStatus('Vérification…');refreshButtons();
    try{
     if(file.files[0].size>2500000)throw Error('Export trop volumineux.');
     bundle=JSON.parse(await file.files[0].text());
     plan=await api('/api/quality/services/import-render-history','POST',{action:'preview',bundle});
     drawPreview();setStatus('Aucune donnée n’a été modifiée.');
    }catch(e){bundle=null;plan=null;setStatus(e.message,true);}
    finally{busy=false;refreshButtons();}
   };
   apply.onclick=async()=>{
    if(busy||!plan||!bundle||!confirm('Importer uniquement les '+plan.counts.icons+' icône(s) et '+plan.counts.evaluations+' évaluation(s) manquantes ?'))return;
    busy=true;setStatus('Import en cours…');refreshButtons();
    try{
     const result=await api('/api/quality/services/import-render-history','POST',{action:'apply',bundle,fingerprint:plan.fingerprint});
     imported=true;plan=null;bundle=null;results.replaceChildren();
     setStatus(result.icons+' icône(s) et '+result.evaluations+' évaluation(s) importées. '+result.unmatched+' fiche(s) ignorées faute de correspondance unique.');
    }catch(e){plan=null;setStatus(e.message,true);}
    finally{busy=false;refreshButtons();}
   };
   close.onclick=()=>dialog.close();
   dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
   dialog.addEventListener('close',()=>{dialog.remove();if(imported&&current())void run(load);});
   actions.append(close,preview,apply);dialog.append(title,note,file,status,results,actions);area.append(dialog);dialog.showModal();
  }
  function evaluation(row,year){
   const dialog=el('dialog','','service-evaluation-dialog'),form=el('form'),status=el('p','','status-line');status.setAttribute('role','status');
   const editable=data.isAdmin&&year===data.year,saved=row.evaluation_details?.[year]?.missions||[],lines=editable?row.missions.split(/\r?\n/).map(x=>x.trim()).filter(Boolean):saved.map(x=>x.mission);
   dialog.append(el('h3','Évaluation '+year+' — '+row.service),el('p','Référent : '+row.collaborator_name));
   if(row.evaluations[year])dialog.append(el('p','Dernier enregistrement : '+new Date(row.evaluations[year]).toLocaleString('fr-FR',{timeZone:'Europe/Paris'}),'field-note'));
   if(!lines.length)form.append(el('p',editable?'Ajoutez des missions à la fiche, à raison d’une mission par ligne.':'Cette ancienne évaluation ne contient pas de détail par mission.','field-note'));
   const scores=[];lines.forEach((mission,index)=>{
    const label=el('label','','service-mission-score'),heading=el('span',mission),range=el('input'),value=el('output');range.type='range';range.min='0';range.max='100';range.step='1';range.disabled=!editable;range.id='service-mission-'+index;value.htmlFor=range.id;
    range.value=String((saved[index]?.mission===mission?saved[index]:saved.find(x=>x.mission===mission))?.percent??0);
    const update=()=>{value.textContent=range.value+' %';range.setAttribute('aria-valuetext',range.value+' %');};range.oninput=update;update();label.append(heading,value,range);form.append(label);scores.push({mission,range});
   });
   const actions=el('div','','dialog-actions'),close=el('button','Fermer','btn');close.type='button';close.onclick=()=>dialog.close();actions.append(close);
   if(editable&&lines.length){const save=el('button','Enregistrer l’évaluation','btn primary');save.type='submit';actions.append(save);form.onsubmit=async e=>{e.preventDefault();save.disabled=true;status.textContent='Enregistrement…';try{await api('/api/quality/services/'+row.id+'/evaluation','PUT',{year,revision:row.revision,scores:scores.map(x=>({mission:x.mission,percent:Number(x.range.value)}))});dialog.close();await run(load);}catch(error){status.textContent=error.message;save.disabled=false;}};}
   form.append(status,actions);dialog.append(form);dialog.addEventListener('close',()=>dialog.remove());area.append(dialog);dialog.showModal();
  }
  function edit(row){
   const form=el('form','','quality-service-form'),select=el('select'),service=el('input'),missions=el('textarea');select.required=true;select.append(new Option('Choisir un collaborateur',''));
   const people=[...data.people];if(row?.collaborator_id&&!people.some(p=>p.id===row.collaborator_id))people.push({id:row.collaborator_id,name:row.collaborator_name+' (inactif)'});
   people.forEach(p=>select.append(new Option(p.name,String(p.id))));select.value=row?.collaborator_id?String(row.collaborator_id):'';service.value=row?.service||'';service.required=true;service.maxLength=200;missions.value=row?.missions||'';missions.maxLength=5000;missions.rows=5;missions.placeholder='Une mission par ligne (une barre d’objectif par mission).';
   for(const [title,input]of [['Nom du collaborateur',select],['Type de service',service],['Missions associées',missions]]){const label=el('label',title);label.append(input);form.append(label);}
   const iconLabel=el('label','Petite icône du service'),iconFile=el('input');iconFile.type='file';iconFile.accept='.png,.jpg,.jpeg,.webp';iconLabel.append(iconFile);const search=el('a','Rechercher une icône sur Internet','btn');search.target='_blank';search.rel='noopener noreferrer';const updateSearch=()=>search.href='https://www.google.com/search?tbm=isch&q='+encodeURIComponent((service.value||'service pharmacie')+' icône');service.addEventListener('input',updateSearch);updateSearch();const help=el('p','Recherchez une icône, enregistrez l’image choisie puis importez-la ici. PNG, JPEG ou WebP, 2 Mo maximum.','field-note');const preview=el('img','','quality-service-icon');preview.alt='Aperçu de l’icône';preview.hidden=!row?.has_icon;if(row?.has_icon)preview.src='/api/quality/services/'+row.id+'/icon?v='+row.icon_version;iconFile.onchange=()=>{const file=iconFile.files[0];if(!file)return;if(file.size>2*1024*1024){error.textContent='Image de 2 Mo maximum.';iconFile.value='';return;}const reader=new FileReader();reader.onload=()=>{preview.src=reader.result;preview.hidden=false;};reader.readAsDataURL(file);};form.append(iconLabel,search,help,preview);let removeIcon;if(row?.has_icon){removeIcon=el('input');removeIcon.type='checkbox';const label=el('label',' Retirer l’icône actuelle');label.prepend(removeIcon);form.append(label);}
   const save=el('button','Enregistrer' ,'btn primary'),cancel=el('button','Annuler','btn');save.type='submit';cancel.type='button';cancel.onclick=draw;const actions=el('div','','universe-actions');actions.append(cancel,save);form.append(actions);
   form.onsubmit=e=>{e.preventDefault();save.disabled=true;void run(async()=>{try{let fileData=null;const file=iconFile.files[0];if(file){if(file.size>2*1024*1024)throw Error('Image de 2 Mo maximum.');fileData=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error('Image illisible.'));reader.readAsDataURL(file);});}const saved=await api('/api/quality/services'+(row?'/'+row.id:''),row?'PUT':'POST',{collaboratorId:Number(select.value),service:service.value,missions:missions.value,...(row?{revision:row.revision}:{})});if(fileData||removeIcon?.checked){try{await api('/api/quality/services/'+saved.id+'/icon',fileData?'POST':'DELETE',fileData?{fileData,revision:saved.revision}:{revision:saved.revision});}catch(e){await load();throw Error('Fiche enregistrée, mais icône non modifiée : '+e.message);}}await load();}finally{save.disabled=false;}});};area.replaceChildren(form);service.focus();
  }
  await run(load);
 }
}

