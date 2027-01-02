import {compareOrderIdentity,compareOrderNumbers} from './order-sort.js?v=20270101-alphabetical';
import {openCalendarExport,openCalendarImport} from './order-calendar-transfer.js?v=20270101-alphabetical';
import {orderAlerts,orderAlertIcon,orderAlertTypes} from './order-alerts.js?v=20270101-two-cycles';
import {protectOrderSpace} from './order-mfa.js';
import {openOrderImport} from './order-import.js';
const columns=[['frequency','FRÉQUENCE (jours)','number'],['nextOrder','DATE PROCHAINE COMMANDE','date'],['lastName','NOM','text'],['firstName','PRÉNOM','text'],['treatment','TRAITEMENT','textarea'],['mode','MODE DE COMMANDE','select'],['comments','COMMENTAIRES','textarea']];
const modes=['grossiste','direct labo','prep rosiers'];
const orderDetailFields=['lastName','firstName','treatment','comments'];
const node=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;};
export async function renderOrderPlanning(options){return protectOrderSpace({...options,render:({api,isCurrent})=>renderOrderTable({...options,api,isCurrent})});}
export async function renderOrderTable({container,api,canEdit,isCurrent,excelOnly=false,canManageRecords=canEdit}){
 const [rows,options]=await Promise.all([api('/api/order-planning'),api('/api/order-planning/options')]);if(!isCurrent())return;const canManage=options.canManage===true,teamTracking=options.canTrack===true,canTrack=canEdit||teamTracking,canCreate=teamTracking?options.canCreate===true:canEdit,canEditDetails=teamTracking&&options.canEditDetails===true;
 const root=node('div','','order-planning'+(teamTracking?' order-plan-two-cycles':'')),toolbar=node('div','','order-plan-toolbar'),wrap=node('div','','order-plan-scroll'),body=node('div','','order-plan-list');body.setAttribute('role','list');body.setAttribute('aria-label','Commandes programmées');wrap.append(body);
 const guidance=node('p',canEdit?'Classement par nom par défaut. Le tri par numéro est disponible dans les outils d’administration du service. Numéros permanents, y compris les commandes suspendues. Saisissez une première échéance pour démarrer le cycle. La fréquence reste modifiable. Ensuite, la prochaine commande se calcule à partir de la date de délivrance et de la fréquence en jours. Enregistrez chaque ligne après modification. Le panneau rouge indique une commande prévue dans les 7 jours. Les cases « Commande passée » et « Commande délivrée » enregistrent la date et vos initiales. La délivrance recalcule la prochaine échéance ; décocher retire la validation.':'Tableau des commandes programmées.','field-note');const notice=node('details','','order-plan-help');notice.append(node('summary','Fonctionnement du cycle des commandes'),guidance);const legend=node('div','','order-alert-legend');for(const [code,label] of Object.entries(orderAlertTypes)){if(code==='unreadable')continue;const item=node('span');item.append(orderAlertIcon(code),node('span',label));legend.append(item);}notice.append(legend);
 const searchBox=node('label','Rechercher un nom ou un traitement','order-plan-search'),search=node('input');search.type='search';search.placeholder='Nom, prénom, traitement ou # de ligne…';search.setAttribute('aria-label','Rechercher un nom, un prénom ou un traitement');searchBox.append(search);const stateFilter=node('select');stateFilter.setAttribute('aria-label','Filtrer les commandes par état');for(const [value,label]of [['all','Toutes les commandes'],['late','En retard'],['due','À commander'],['waiting','En attente de délivrance'],['suspended','Suspendues']]){const option=node('option',label);option.value=value;stateFilter.append(option);}const management=node('details','','order-management admin-menu'),managementActions=node('div','','order-management-actions');management.append(node('summary',excelOnly?'Administration':'Administration et référent du service'),managementActions);if(canManage&&!excelOnly)managementActions.append(stateFilter);const sortChoice=node('select');sortChoice.setAttribute('aria-label','Classer les commandes');for(const [value,label] of [['name','Trier par nom'],['number','Trier par numéro de ligne']]){const option=node('option',label);option.value=value;sortChoice.append(option);}sortChoice.value='name';sortChoice.onchange=()=>sortRows();if(canManage&&!excelOnly)managementActions.append(sortChoice);
 const normalize=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('fr');
 function filterRows(){const todayParts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(p=>[p.type,p.value]));const today=todayParts.year+'-'+todayParts.month+'-'+todayParts.day,limit=new Date(today+'T12:00:00Z');limit.setUTCDate(limit.getUTCDate()+7);const end=limit.toISOString().slice(0,10);const terms=normalize(search.value).trim().split(/\s+/).filter(Boolean);for(const row of body.children){const text=normalize(('#'+(row.dataset.orderId||'')+' ')+['NOM','PRÉNOM','TRAITEMENT'].map(key=>row.querySelector('[aria-label^="'+key+' ·"]')?.value||'').join(' '));const suspended=row.dataset.suspended==='true',due=row.querySelector('[aria-label^="DATE PROCHAINE"]')?.value,waiting=row.dataset.waiting==='true',deliveryFirst=row.dataset.deliveryFirst==='true',matches=stateFilter.value==='all'||(stateFilter.value==='suspended'?suspended:!suspended&&(stateFilter.value==='waiting'?waiting:stateFilter.value==='late'?!!due&&due<today&&!waiting&&!deliveryFirst:!!due&&due>=today&&due<=end&&!waiting&&!deliveryFirst));row.classList.toggle('hidden',!matches||!terms.every(term=>text.includes(term)));}updateEmpty();}
 stateFilter.addEventListener('change',filterRows);search.addEventListener('input',filterRows);search.addEventListener('search',filterRows);
 const empty=node('p','Aucune commande programmée.','empty');
 const rowSavers=new WeakMap(),rowInputs=new WeakMap();
 function sortRows(){
  const identity=row=>{const inputs=rowInputs.get(row);return {id:row.dataset.orderId,lastName:inputs?.lastName.value,firstName:inputs?.firstName.value};};
  const items=[...body.children];items.sort((a,b)=>{if(!a.dataset.orderId||!b.dataset.orderId)return a.dataset.orderId?1:b.dataset.orderId?-1:0;return sortChoice.value==='number'?compareOrderNumbers(a.dataset.orderId,b.dataset.orderId):compareOrderIdentity(identity(a),identity(b));});if(items.some((r,i)=>body.children[i]!==r))items.forEach(r=>body.append(r));
 }
 function updateEmpty(){const visible=[...body.children].some(row=>!row.classList.contains('hidden'));empty.textContent=body.children.length?'Aucune commande ne correspond à votre recherche.':'Aucune commande programmée.';empty.classList.toggle('hidden',visible);}
 function addRow(record={mode:'grossiste'}){
  const row=node('article','','order-plan-row '+(record.id?'':'order-plan-dirty')),inputs={},actions=node('div','','order-plan-actions'),status=node('span','','order-plan-status');status.setAttribute('role','status');let saved={...record},changed=false;const number=node('strong'),numberCell=node('div','','order-plan-number'),alertsArea=node('div','','order-row-alerts');numberCell.append(number,alertsArea);
  const canEditField=key=>canEdit||(!saved.id&&canCreate)||(teamTracking&&(['nextOrder','mode'].includes(key)||(canEditDetails&&orderDetailFields.includes(key))));
  function drawAlerts(){const dayParts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(p=>[p.type,p.value]));const day=dayParts.year+'-'+dayParts.month+'-'+dayParts.day,record={...saved,...Object.fromEntries(Object.entries(inputs).map(([key,input])=>[key,key==='frequency'?Number(input.value):input.value]))};alertsArea.replaceChildren(...orderAlerts(record,day).map(a=>orderAlertIcon(a.code,a.text)));}
  const warning=node('span','⚠\uFE0E','order-plan-warning'),patientLabel=[record.lastName,record.firstName].filter(Boolean).join(' ')||'Nouvelle ligne';
  const checks=[];
  function makeCycle(title,cycle){
   const section=node('section','','order-plan-cycle order-plan-cycle-'+cycle);
   if(teamTracking){const heading=node('h3',title,'order-plan-cycle-title');heading.title=cycle==='previous'?'Précédente délivrance':'Délivrance actuelle';section.append(heading);}
   for(const [kind,label] of [['confirmation','Commande passée'],['delivery','Commande délivrée']]){
    const cell=node('div','','order-plan-tracking'),check=node('input'),labelNode=node('label'),stamp=node('span','','order-plan-stamp');
    check.type='checkbox';check.setAttribute('aria-label',(teamTracking?title+' · ':'')+label+' · '+patientLabel);labelNode.append(check,node('span',label));cell.append(labelNode,stamp);section.append(cell);checks.push({cycle,kind,check,stamp,title,label});
   }
   return section;
  }
  const previousColumn=teamTracking?makeCycle('PREC DEL','previous'):null,currentColumn=makeCycle('ACT DEL','current');
  function checksState(busy=false){
   for(const {cycle,kind,check,stamp} of checks){
    const target=cycle==='previous'?saved.previousCycle:saved,value=target?.[kind];
    check.checked=!!value;check.disabled=busy||!canTrack||!saved.id||changed||!target;
    stamp.textContent=value?(value.date||'').split('-').reverse().join('/')+' · '+(value.initials||''):'';
    stamp.title=value?.at?new Date(value.at).toLocaleString('fr-FR',{timeZone:'Europe/Paris'}):'';
   }
  }
  const day=value=>{const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(value).map(p=>[p.type,p.value]));return parts.year+'-'+parts.month+'-'+parts.day;};
  function updateIdentityLabels(){const name=[saved.lastName,saved.firstName].filter(Boolean).join(' ')||'Nouvelle ligne';for(const [key,title] of columns)inputs[key].setAttribute('aria-label',title+' · '+name);for(const {check,title,label} of checks)check.setAttribute('aria-label',(teamTracking?title+' · ':'')+label+' · '+name);}
  function trackingState(){updateIdentityLabels();drawAlerts();row.dataset.orderId=String(saved.id||'');number.textContent=saved.id?'#'+saved.id:'À créer';number.title=saved.id?'Numéro permanent de la ligne : '+saved.id:'Le numéro sera attribué lors de l’enregistrement';row.dataset.suspended=String(!!saved.suspended);row.dataset.waiting=String(!!saved.confirmation&&(!saved.delivery||!teamTracking&&Date.parse(saved.confirmation.at)>Date.parse(saved.delivery.at)));row.dataset.deliveryFirst=String(teamTracking&&!!saved.delivery&&!saved.confirmation);row.classList.toggle('order-plan-suspended',!!saved.suspended);inputs.nextOrder.readOnly=!!saved.delivery&&!teamTracking;inputs.nextOrder.title=teamTracking?'Échéance modifiable ; la prochaine délivrance rétablit le calcul automatique':saved.delivery?'Calcul : date de délivrance + fréquence':'Première échéance, saisie manuelle';suspend.textContent=saved.suspended?'Reprendre':'Suspendre';suspend.disabled=!canManageRecords||!saved.id||changed;const today=day(new Date()),limit=new Date(today+'T12:00:00Z');limit.setUTCDate(limit.getUTCDate()+7);const due=inputs.nextOrder?.value;const waiting=row.dataset.waiting==='true',deliveryFirst=row.dataset.deliveryFirst==='true',late=!saved.suspended&&!waiting&&!deliveryFirst&&!!due&&due<today,soon=!saved.suspended&&!waiting&&!deliveryFirst&&!!due&&due>=today&&due<=limit.toISOString().slice(0,10);row.dataset.state=saved.suspended?'suspended':waiting||deliveryFirst?'waiting':late?'late':soon?'due':'scheduled';badge.textContent=saved.suspended?'Suspendue':teamTracking&&saved.delivery&&!saved.confirmation?'Commande passée à valider':waiting?'En attente de délivrance':late?'En retard':soon?'À commander sous 7 jours':'Programmée';warning.classList.toggle('hidden',!soon&&!late);warning.title=late?'Commande en retard':'Prochaine commande dans les 7 jours';warning.setAttribute('aria-label',warning.title);checksState();}
  for(const [key,title,type] of columns){
   const cell=node('div'),input=node(type==='textarea'?'textarea':type==='select'?'select':'input');
   if(type==='select')modes.forEach(mode=>{const option=node('option',mode);option.value=mode;input.append(option);});
   else if(type!=='textarea')input.type=type;
   if(type==='textarea'){input.rows=2;input.maxLength=4000;}if(type==='text')input.maxLength=100;
   if(key==='nextOrder'){input.readOnly=!!record.delivery&&!teamTracking;input.title='Calcul automatique : date de délivrance + fréquence en jours';}
   if(type==='number'){input.min=1;input.max=3650;input.step=1;input.placeholder='Ex. 28';}
   input.value=record[key]??'';input.setAttribute('aria-label',title+' · '+([record.lastName,record.firstName].filter(Boolean).join(' ')||'Nouvelle ligne'));input.disabled=!canEditField(key);
   if(['lastName','firstName'].includes(key))input.required=true;
   inputs[key]=input;cell.append(input);row.append(cell);
  }
  row.dataset.orderId=String(record.id||'');row.setAttribute('role','listitem');const identity=node('section','','order-plan-identity'),care=node('section','','order-plan-care'),schedule=node('section','','order-plan-schedule'),follow=node('section','','order-plan-follow'),badge=node('span','','order-plan-badge');
  function group(area,key,label){const l=node('label',label,'order-plan-field');l.append(inputs[key]);area.append(l);}
  group(identity,'lastName','Nom');group(identity,'firstName','Prénom');group(identity,'mode','Mode de commande');group(care,'treatment','Traitement');group(care,'comments','Commentaires');schedule.append(badge);group(schedule,'nextOrder','Prochaine commande');group(schedule,'frequency','Fréquence (jours)');if(previousColumn)follow.append(previousColumn,currentColumn);else follow.append(...currentColumn.children);row.replaceChildren(numberCell,identity,care,schedule,follow);
  const calculate=()=>{const frequency=Number(inputs.frequency.value);if(saved.delivery?.date&&Number.isInteger(frequency)&&frequency>0&&frequency<=3650){const date=new Date(saved.delivery.date+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+frequency);inputs.nextOrder.value=date.toISOString().slice(0,10);}else if(saved.delivery)inputs.nextOrder.value='';trackingState();dirty();};
  const suspend=node('button','Suspendre','btn small');suspend.type='button';
  const save=node('button','Enregistrer','btn small primary order-plan-save'),remove=node('button',saved.id?'Supprimer':'Retirer','btn small order-plan-remove');suspend.classList.add('order-plan-suspend');save.type=remove.type='button';save.disabled=!!saved.id;remove.disabled=!canManageRecords;if(!canManageRecords){suspend.title=remove.title='Action réservée aux collaborateurs ayant le droit de modifier les commandes.';}
  function dirty(){if(canTrack){changed=true;row.classList.add('order-plan-dirty');save.disabled=false;checksState();suspend.disabled=true;status.textContent='À enregistrer';}}
  rowInputs.set(row,inputs);inputs.lastName.addEventListener('change',sortRows);inputs.firstName.addEventListener('change',sortRows);
  for(const input of Object.values(inputs))input.addEventListener(input.tagName==='SELECT'?'change':'input',()=>{dirty();drawAlerts();filterRows();});
  inputs.frequency.addEventListener('input',calculate);
  function busy(value){row.classList.toggle('order-plan-busy',value);Object.entries(inputs).forEach(([key,i])=>i.disabled=value||!canEditField(key));save.disabled=value;remove.disabled=value||!canManageRecords;suspend.disabled=value||!canManageRecords||!saved.id||changed;checksState(value);}
  save.onclick=async()=>{
   for(const input of Object.values(inputs))if(!input.reportValidity())return false;
   const values=Object.fromEntries(Object.entries(inputs).map(([key,input])=>[key,key==='frequency'?(input.value?Number(input.value):null):input.value]));busy(true);status.textContent='Enregistrement…';
   try{const trackingOnly=teamTracking&&!canEdit&&!!saved.id;const trackingValues={revision:saved.revision};if(values.mode&&values.mode!==saved.mode)trackingValues.mode=values.mode;if(canEditDetails)for(const key of orderDetailFields)if(values[key]!==String(saved[key]??''))trackingValues[key]=values[key];if(values.nextOrder!==(saved.nextOrder??'')||Object.keys(trackingValues).length===1)trackingValues.nextOrder=values.nextOrder;const result=await api('/api/order-planning'+(saved.id?'/'+saved.id:'' )+(trackingOnly?'/schedule':''),saved.id?'PUT':'POST',trackingOnly?trackingValues:{...values,revision:saved.revision});if(!isCurrent())return false;saved=result;changed=false;row.classList.remove('order-plan-dirty');for(const [key,input]of Object.entries(inputs))input.value=result[key]??'';remove.textContent='Supprimer';status.textContent='Enregistré';busy(false);save.disabled=true;trackingState();sortRows();filterRows();return true;}
   catch(error){if(!isCurrent())return false;status.textContent=error.message;busy(false);checksState();return false;}
  };
  rowSavers.set(row,()=>save.onclick());
  for(const {cycle,kind,check} of checks)check.onchange=async()=>{
   const enabled=check.checked,wasComplete=cycle==='current'&&enabled&&(kind==='delivery'?!!saved.confirmation:!!saved.delivery);busy(true);status.textContent='Validation…';
   try{
    const result=await api('/api/order-planning/'+saved.id+'/'+kind,'POST',{enabled,revision:saved.revision,...(teamTracking?{cycle}:{})});if(!isCurrent())return;
    saved=result;changed=false;row.classList.remove('order-plan-dirty');for(const [key,input]of Object.entries(inputs))input.value=result[key]??'';
    status.textContent=teamTracking&&wasComplete?'Cycle terminé · prochaine délivrance ouverte':!enabled?'Validation retirée':cycle==='previous'?'Précédente délivrance corrigée':kind==='delivery'?'Commande délivrée':'Commande passée';
    busy(false);save.disabled=true;trackingState();sortRows();filterRows();
   }catch(error){if(!isCurrent())return;status.textContent=error.message;busy(false);trackingState();save.disabled=true;}
  };
  suspend.onclick=async()=>{busy(true);status.textContent='Enregistrement…';try{saved=await api('/api/order-planning/'+saved.id+'/suspension','POST',{enabled:!saved.suspended,revision:saved.revision});if(!isCurrent())return;status.textContent=saved.suspended?'Commande suspendue':'Commande reprise';busy(false);save.disabled=true;trackingState();sortRows();filterRows();}catch(e){status.textContent=e.message;busy(false);trackingState();save.disabled=!changed;}};
  trackingState();
  remove.onclick=()=>{
   if(!saved.id){row.remove();updateEmpty();return;}
   const dialog=node('dialog','','order-plan-dialog'),title=node('h2','Supprimer cette ligne ?'),text=node('p',[saved.lastName,saved.firstName].filter(Boolean).join(' ')),buttons=node('div','','dialog-actions'),cancel=node('button','Annuler','btn'),confirm=node('button','Supprimer','btn danger'),error=node('p','','error');
   cancel.type=confirm.type='button';cancel.onclick=()=>dialog.close();dialog.addEventListener('close',()=>dialog.remove());
   confirm.onclick=async()=>{confirm.disabled=true;try{await api('/api/order-planning/'+saved.id,'DELETE',{revision:saved.revision});dialog.close();if(isCurrent()){row.remove();updateEmpty();}}catch(e){error.textContent=e.message;confirm.disabled=false;}};
   buttons.append(cancel,confirm);dialog.append(title,text,error,buttons);document.body.append(dialog);dialog.showModal();
  };
  if(canTrack){actions.append(save,suspend,remove,status);row.append(actions);}body.append(row);sortRows();filterRows();return row;
 }
 if(canCreate){const add=node('button','Ajouter une commande programmée','btn primary');add.type='button';add.onclick=()=>{search.value='';stateFilter.value='all';filterRows();const row=addRow();row.querySelector('[aria-label^="NOM"]').focus();};toolbar.append(add);}if(canManage&&(canEdit||excelOnly)){const importButton=node('button','Importer depuis Excel','btn primary');importButton.type='button';importButton.onclick=()=>openOrderImport({api,isCurrent,onImported:record=>addRow(record)});managementActions.append(importButton);}
 const exportButton=node('button','Exporter en Excel','btn primary'),exportStatus=node('span','','order-plan-status');exportButton.type='button';exportStatus.setAttribute('role','status');
 exportButton.onclick=async()=>{
  if(body.querySelector('.order-plan-dirty')){exportStatus.textContent='Enregistrez les lignes modifiées avant d’exporter.';return;}
  exportButton.disabled=true;exportStatus.textContent='Préparation du fichier…';
  try{const response=await fetch('/api/order-planning/export.xlsx',{credentials:'same-origin'});if(!response.ok){const error=await response.json().catch(()=>({}));if(error.code==='MFA_REQUIRED')await api('/api/order-mfa/touch','POST',{});throw Error(error.error||'Impossible d’exporter le tableau.');}const blob=await response.blob();if(!isCurrent())return;const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=response.headers.get('content-disposition')?.match(/filename=([^;]+)/)?.[1]||'commandes-programmees.xlsx';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);exportStatus.textContent='Fichier Excel téléchargé.';}catch(error){if(isCurrent())exportStatus.textContent=error.message;}finally{exportButton.disabled=false;}
 };if(canManage)managementActions.append(exportButton,exportStatus);
 if(options.calendarTransfer==='import'){
  const transferButton=node('button','Importer le calendrier Render (Excel chiffré)','btn primary');transferButton.type='button';
  transferButton.onclick=()=>{if(body.querySelector('.order-plan-dirty,.order-plan-busy')){exportStatus.textContent='Enregistrez les modifications en cours avant le transfert.';return;}openCalendarImport({api,isCurrent,onApplied:async()=>{const updated=await api('/api/order-planning');if(isCurrent()){body.replaceChildren();updated.forEach(addRow);sortRows();updateEmpty();}}});};
  managementActions.append(transferButton);
 }
 rows.forEach(addRow);sortRows();const top=node('div','','universe-toolbar order-universe-toolbar');toolbar.classList.add('universe-actions');top.append(toolbar);if(excelOnly&&canCreate)root.append(top);if(canManage)root.append(management);if(excelOnly){if(canTrack)root.append(node('p',(canEditDetails?'Modifiez les informations de la fiche, la prochaine date ou le mode de commande':'Modifiez la prochaine date ou le mode de commande')+' puis cliquez sur Enregistrer. Les cases sont horodatées avec vos initiales. Lorsque ACT DEL est complet, il devient PREC DEL et la prochaine échéance est recalculée.','field-note'));root.append(searchBox,stateFilter,empty,wrap);}else root.append(notice,top,searchBox,empty,wrap);container.replaceChildren(root);updateEmpty();
 const saveChanges=async()=>{
  if(body.querySelector('.order-plan-busy')||document.querySelector('.order-import-dialog[open],.order-plan-dialog[open]'))throw Error('Terminez l’opération ou fermez la fenêtre ouverte avant de quitter.');
  root.inert=true;
  try{for(const row of [...body.children]){if(!row.classList.contains('order-plan-dirty'))continue;if(!await rowSavers.get(row)?.())throw Error('Une ligne n’a pas été enregistrée. Vérifiez les champs et le message affiché sur cette ligne.');}}finally{root.inert=false;}
 };
 root.dataset.portalPageSaver='';
 window.PortalUX?.registerPageSaver?.(root,saveChanges);
 return {saveBeforeExit:saveChanges};
}
