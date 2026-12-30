import {watchCorrectionAlignment} from './quality-correction-align.js';
import {errorTypes} from './quality-error-types.js';
const statuses={declared:'Déclarée',in_progress:'Actions en cours',closed:'Clôturée'};
const el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;};
const date=v=>v?new Date(v).toLocaleDateString('fr-FR',{timeZone:'Europe/Paris'}):'—';
const datetime=v=>new Date(v).toLocaleString('fr-FR',{timeZone:'Europe/Paris',dateStyle:'short',timeStyle:'short'});
// When editing a historical declaration, keep its recorded identity selectable without
// exposing obsolete profiles in the list of new assignments.
export function qualityErrorResponsibleOptions(people,row){
 const options=people.map(p=>({id:p.id,label:p.name+(p.active?'':' (inactif)')}));
 if(row?.responsible_id&&!options.some(p=>String(p.id)===String(row.responsible_id))){
  options.push({id:row.responsible_id,label:(row.responsible_name||'Ancien collaborateur')+' (profil historique)'});
 }
 return options;
}
export async function renderQualityErrors({container,api,isCurrent=()=>true,onBack}){
 if(!document.querySelector('link[data-error-progress]')){const css=el('link');css.rel='stylesheet';css.href='/quality-error-progress.css?v=20261223-headers';css.dataset.errorProgress='1';document.head.append(css);}
 const back=el('button','← Démarche qualité','btn');back.type='button';back.onclick=onBack;
 const area=el('div'),error=el('p','','error');error.setAttribute('role','alert');container.replaceChildren(back,el('h3','Suivi des erreurs de délivrance'),area,error);
 const current=()=>isCurrent()&&container.contains(area);let data,query='',sortKey='identified_date',sortDirection='desc',statusFilter='';
 const run=async fn=>{error.textContent='';try{await fn();}catch(e){if(current())error.textContent=e.message;}};
 const load=async()=>{data=await api('/api/quality/errors');if(current())draw();};
 function openRenderImport(){
  const dialog=el('dialog','','quality-error-dialog'),title=el('h3','Importer le registre Render');
  const label=el('label','Fichier JSON du registre Render'),input=el('input');
  input.type='file';input.accept='.json,application/json';label.append(input);
  const status=el('p','','status-line');status.setAttribute('role','status');
  const preview=el('button','Contrôler le fichier','btn');
  const apply=el('button','Confirmer l’import','btn primary');
  const close=el('button','Fermer','btn');
  preview.type=apply.type=close.type='button';apply.disabled=true;
  let payload,confirmation;
  input.onchange=()=>{payload=confirmation=undefined;apply.disabled=true;status.textContent='';};
  close.onclick=()=>dialog.close();
  function busy(value){input.disabled=preview.disabled=close.disabled=value;apply.disabled=value||!confirmation;}
  preview.onclick=async()=>{
   confirmation=undefined;busy(true);
   try{
    const file=input.files[0];
    if(!file||file.size>20*1024*1024)throw Error('Choisissez un fichier JSON de 20 Mo maximum.');
    payload=JSON.parse(await file.text());
    const report=await api('/api/quality/errors/import-render','POST',{payload});
    status.textContent=report.total+' fiche(s) · '+report.duplicates+' déjà identique(s) · '+report.pending+' à importer · '+report.nameMatches+' compte(s) identifié(s) par nom unique.';
    if(report.unresolved?.length)status.textContent+=' Comptes sans correspondance : '+report.unresolved.join(', ')+'. Leurs noms d’origine seront conservés dans le registre.';
    if(report.pending)confirmation=report.confirmation;
   }catch(error){status.textContent=error instanceof SyntaxError?'Le fichier JSON est illisible.':error.message;}
   finally{busy(false);}
  };
  apply.onclick=async()=>{
   if(!confirmation)return;
   busy(true);
   try{
    const report=await api('/api/quality/errors/import-render','POST',{payload,confirmation});
    confirmation=undefined;status.textContent=report.inserted+' fiche(s) importée(s).';
    await load();
   }catch(error){confirmation=undefined;status.textContent=error.message;}
   finally{busy(false);}
  };
  dialog.addEventListener('cancel',event=>{if(close.disabled)event.preventDefault();});
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.append(title,label,status,preview,apply,close);
  document.body.append(dialog);dialog.showModal();
 }
 function draw(){
  const add=el('button','Déclarer une erreur','btn primary');add.type='button';add.onclick=()=>edit();const tools=el('div','','universe-toolbar');const search=el('input');search.type='search';search.id='quality-error-search';search.placeholder='Type, détail, collaborateur, action, date…';search.value=query;const searchLabel=el('label','Rechercher une erreur');searchLabel.htmlFor=search.id;const searchBox=el('div','','universe-search');searchBox.append(searchLabel,search);const exportLink=el('a','Exporter le listing complet en Excel','btn');exportLink.href='/api/quality/errors/export.xlsx';exportLink.download='erreurs-delivrance.xlsx';const actionButtons=el('div','','universe-actions');actionButtons.append(add,exportLink);if(data.isAdmin){const importButton=el('button','Importer le registre Render','btn');importButton.type='button';importButton.onclick=openRenderImport;actionButtons.append(importButton);}const filterLabel=el('label','État de traitement'),stateFilter=el('select');stateFilter.append(new Option('Tous les états',''));Object.entries(statuses).forEach(([k,v])=>stateFilter.append(new Option(v,k)));stateFilter.value=statusFilter;stateFilter.onchange=()=>{statusFilter=stateFilter.value;draw();};filterLabel.append(stateFilter);tools.append(searchBox,filterLabel,actionButtons);area.replaceChildren(tools);
  if(!data.errors.length){area.append(el('p','Aucune erreur enregistrée.','empty'));return;}
  const scroll=el('div','','quality-errors-scroll'),table=el('table','','quality-errors-table'),head=el('thead'),tr=el('tr');
  const columns=[
   ['Identifiée le','identified_date','Date d’identification'],['Déclarant','operator_name','Opérateur déclarant'],
   ['Type d’erreur','error_type'],['Détail de l’erreur','details'],['Responsable','responsible_name','Responsable de l’erreur'],
   ['Date de l’erreur','error_date'],['Actions et suivi','actions','Actions correctives et information'],
   ['Gravité','severity'],['État','status','État de traitement'],['Gestion']
  ];
  for(const [label,key,fullLabel=label] of columns){
   const th=el('th');th.scope='col';
   if(!key){th.textContent=label;tr.append(th);continue;}
   const active=key===sortKey;
   const control=el('button','','quality-column-sort');
   control.type='button';
   control.title=fullLabel;
   const arrow=el('span',active?(sortDirection==='asc'?'↑':'↓'):'↕','quality-sort-arrow');
   arrow.setAttribute('aria-hidden','true');
   control.append(el('span',label),arrow);
   control.dataset.sortKey=key;
   const numericOrDate=['identified_date','error_date','severity'].includes(key);
   const next=active?(sortDirection==='asc'?'desc':'asc'):(numericOrDate?'desc':'asc');
   if(active)th.setAttribute('aria-sort',sortDirection==='asc'?'ascending':'descending');
   control.setAttribute('aria-label','Trier par '+fullLabel+' ('+(next==='asc'?'croissant':'décroissant')+')');
   control.onclick=()=>{sortKey=key;sortDirection=next;draw();area.querySelector('[data-sort-key="'+key+'"]')?.focus();};
   th.append(control);tr.append(th);
  }
  head.append(tr);table.append(head);const body=el('tbody');table.append(body);
  const collator=new Intl.Collator('fr',{sensitivity:'base',numeric:true});
  const steps={declared:1,in_progress:2,closed:3};
  const sorted=data.errors.slice().sort((a,b)=>{
   const result=sortKey==='severity'?a.severity-b.severity:sortKey==='status'?(steps[a.status]||1)-(steps[b.status]||1):collator.compare(a[sortKey]??'',b[sortKey]??'');
   return (sortDirection==='asc'?result:-result)||String(b.identified_date).localeCompare(String(a.identified_date))||String(b.created_at).localeCompare(String(a.created_at))||b.id-a.id;
  });
  for(const row of sorted){
   const line=el('tr');for(const text of [date(row.identified_date),row.operator_name,row.error_type,row.details,row.responsible_name,date(row.error_date)])line.append(el('td',text));
   const actions=el('td');actions.append(el('p',row.actions||'Non renseignées'));
   for(const [target,label,field]of [['operator','Opérateur prévenu','operator_notified'],['patient','Patient prévenu','patient_notified'],['doctor','Médecin prévenu','doctor_notified'],['corrected','Erreur corrigée','corrected']]){
    const block=el('div','','quality-notification'),lab=el('label',label),check=el('input');check.type='checkbox';check.checked=target==='corrected'?(row.error_corrected??row.status==='closed'):!!row[field+'_at'];if(check.checked&&!data.canUncheckFollowup){check.disabled=true;lab.title='Seuls les pharmaciens peuvent décocher cette case.';}lab.prepend(check);block.append(lab);
    if(target==='corrected'&&check.checked){
     block.classList.add('quality-corrected-followup');const noteBox=el('div','','quality-correction-note'),note=el('input'),save=el('button','Enregistrer','btn small'),status=el('small');note.type='text';note.maxLength=100;note.value=row.correction_note||'';note.placeholder='Précision sur la correction';note.setAttribute('aria-label','Précision sur la correction (100 caractères maximum)');note.title='100 caractères maximum · pseudonymisez toute identité patient';save.type='button';save.disabled=true;status.setAttribute('role','status');
     note.oninput=()=>{save.disabled=note.value===(row.correction_note||'');status.textContent=Array.from(note.value).length+' / 100';};
     save.onclick=()=>{const controls=[...actions.querySelectorAll('input,button'),...noteBox.querySelectorAll('input,button')],previous=controls.map(c=>c.disabled);controls.forEach(c=>c.disabled=true);status.textContent='Enregistrement…';void (async()=>{let success=false;try{const updated=await api('/api/quality/errors/'+row.id+'/correction-note','PUT',{note:note.value,revision:row.revision});Object.assign(row,updated);note.value=row.correction_note||'';status.textContent='Enregistré';success=true;draw();}catch(e){status.textContent='Échec : '+e.message;}finally{controls.forEach((c,i)=>c.disabled=previous[i]);save.disabled=success;}})();};
     const caption=el('label','Précision sur la correction (100 caractères maximum)');caption.htmlFor='quality-correction-note-'+row.id;note.id=caption.htmlFor;noteBox.append(caption,note,save,status);line.children[3].append(noteBox);
    }
    if(row[field+'_at'])block.append(el('small',datetime(row[field+'_at'])+' — '+(row[field+'_name']||'Opérateur')));
    if(target==='doctor'&&row.doctor_notified_at){block.append(el('p','Pensez à créer une déclaration d’appel dans la page « Suivi des appels aux prescripteurs ».','quality-doctor-call-reminder'));const link=el('button','Déclarer l’appel au prescripteur','btn small');link.type='button';link.onclick=()=>void run(async()=>{const m=await import('./quality-prescriber-calls.js');if(current())await m.renderPrescriberCalls({container,api,isCurrent,onBack:()=>renderQualityErrors({container,api,isCurrent,onBack}),initialError:row});});block.append(link);}
    check.onchange=()=>{check.disabled=true;void run(async()=>{try{await api('/api/quality/errors/'+row.id+'/notification','PUT',{target,checked:check.checked,revision:row.revision});await load();}catch(e){check.checked=target==='corrected'?(row.error_corrected??row.status==='closed'):!!row[field+'_at'];await load();throw e;}});};actions.append(block);
   }
   if(row.correction_note_history?.length){const history=el('details');history.append(el('summary','Historique des précisions'));for(const entry of row.correction_note_history)history.append(el('p',datetime(entry.at)+' — '+entry.by+' : '+(entry.from||'∅')+' → '+(entry.to||'∅'),'field-note'));line.children[3].append(history);}
   line.append(actions);const severity=el('td'),bar=el('div','','quality-severity-bar level-'+row.severity);bar.setAttribute('aria-label','Gravité '+row.severity+' sur 4');for(let i=1;i<=4;i++){const part=el('span',String(i),i<=row.severity?'filled':'');part.setAttribute('aria-hidden','true');bar.append(part);}severity.append(bar,el('small',row.severity+' / 4'));line.append(severity);const treatment=el('td'),state=row.status||'declared',step={declared:1,in_progress:2,closed:3}[state],progress=el('span',state==='closed'?'✓':String(step),'quality-state-ring '+state),badge=el('span',statuses[state],'quality-state '+state);progress.setAttribute('role','img');progress.setAttribute('aria-label',statuses[state]+' — étape '+step+' sur 3');progress.title=progress.getAttribute('aria-label');const stateBlock=el('div','','quality-automatic-state');stateBlock.append(progress,badge);treatment.append(stateBlock);
   if(row.status_history?.length){const history=el('details');history.append(el('summary','Historique des états'));for(const entry of row.status_history)history.append(el('p',datetime(entry.at)+' — '+entry.by+' : '+statuses[entry.from]+' → '+statuses[entry.to],'field-note'));treatment.append(history);}line.append(treatment);line.dataset.status=row.status||'declared';const management=el('td');if(data.isAdmin){const b=el('button','Modifier','btn');b.type='button';b.onclick=()=>edit(row);management.append(b);}if(data.isAdmin){const del=el('button','Supprimer','btn quality-error-delete');del.type='button';del.onclick=()=>{if(!confirm('Supprimer définitivement cette erreur de délivrance identifiée le '+date(row.identified_date)+' ?'))return;del.disabled=true;void run(async()=>{try{await api('/api/quality/errors/'+row.id,'DELETE',{revision:row.revision});await load();}catch(e){del.disabled=false;throw e;}});};management.append(del);}line.append(management);line.dataset.search=[date(row.identified_date),row.operator_name,row.error_type,row.details,row.responsible_name,date(row.error_date),row.actions,row.correction_note||'',String(row.severity)].join(' ');body.append(line);
  }
  const count=el('p','','status-line'),empty=el('p','Aucune erreur ne correspond à la recherche.','empty');const norm=v=>String(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();function filter(){const terms=norm(query).trim().split(/\s+/).filter(Boolean);let visible=0;for(const line of body.children){line.hidden=!!statusFilter&&line.dataset.status!==statusFilter||!terms.every(term=>norm(line.dataset.search).includes(term));if(!line.hidden)visible++;}count.textContent=visible+' / '+data.errors.length+' erreur(s)';empty.hidden=visible!==0;}search.oninput=()=>{query=search.value;filter();};filter();scroll.append(table);area.append(count,scroll,empty);watchCorrectionAlignment(table);
 }
 function edit(row){
  const form=el('form','','quality-error-form'),fields={};
  const input=(name,label,type,value,required=false)=>{const n=el('input');n.type=type;n.value=value||'';n.required=required;fields[name]=n;const lab=el('label',label);lab.append(n);form.append(lab);return n;};
  const identified=input('identifiedDate','1. Date d’identification','date',row?.identified_date?.slice(0,10)||data.today,true);identified.max=data.today;
  form.append(el('p','2. Opérateur déclarant : '+(row?.operator_name||data.operatorName),'field-note'));
  const select=el('select');select.required=true;select.append(new Option('Choisir le type d’erreur',''));errorTypes.forEach(t=>select.append(new Option(t,t)));select.value=row?.error_type||'';fields.type=select;const typeLabel=el('label','3. Type d’erreur');typeLabel.append(select);form.append(typeLabel);
  const textarea=(name,label,value,required=false)=>{const n=el('textarea');n.rows=3;n.maxLength=5000;n.value=value||'';n.required=required;fields[name]=n;const lab=el('label',label);lab.append(n);form.append(lab);};
  textarea('details','4. Détail de l’erreur',row?.details,true);
  const privacy=el('p','Pseudonymisez l’identité du patient : utilisez uniquement les deux premières lettres du nom de famille et la première lettre du prénom, par exemple « AR... B... ». Ne saisissez pas son identité complète.','field-note');privacy.id='quality-error-patient-privacy';fields.details.setAttribute('aria-describedby',privacy.id);fields.details.parentElement.append(privacy);
  const responsible=el('select');responsible.required=true;responsible.append(new Option('Choisir le collaborateur',''));qualityErrorResponsibleOptions(data.people,row).forEach(p=>responsible.append(new Option(p.label,String(p.id))));responsible.value=row?.responsible_id?String(row.responsible_id):'';fields.responsibleId=responsible;const responsibleLabel=el('label','5. Responsable de l’erreur');responsibleLabel.append(responsible);form.append(responsibleLabel);
  const errorDate=input('errorDate','6. Date de l’erreur','date',row?.error_date?.slice(0,10),true);errorDate.max=identified.value;identified.onchange=()=>errorDate.max=identified.value;
  textarea('actions','7. Actions correctives',row?.actions);
  const range=input('severity','8. Gravité de l’erreur','range',String(row?.severity||1));range.min='1';range.max='4';range.step='1';const value=el('output'),bar=el('div');bar.setAttribute('aria-hidden','true');const update=()=>{value.textContent='Niveau '+range.value+' / 4';bar.className='quality-severity-bar level-'+range.value;bar.replaceChildren(...[1,2,3,4].map(i=>el('span',String(i),i<=Number(range.value)?'filled':'')));};range.oninput=update;update();form.append(value,bar,el('p','1 : orange · 4 : rouge vif. Les coches d’information sont disponibles sur la ligne après enregistrement.','field-note'));
  const save=el('button','Enregistrer','btn primary'),cancel=el('button','Annuler','btn');save.type='submit';cancel.type='button';cancel.onclick=draw;const actions=el('div','','universe-actions');actions.append(cancel,save);form.append(actions);
  form.onsubmit=e=>{e.preventDefault();save.disabled=true;void run(async()=>{try{const b=Object.fromEntries(Object.entries(fields).map(([key,n])=>[key,['severity','responsibleId'].includes(key)?Number(n.value):n.value]));if(row)b.revision=row.revision;await api('/api/quality/errors'+(row?'/'+row.id:''),row?'PUT':'POST',b);await load();}finally{save.disabled=false;}});};area.replaceChildren(form);
 }
 await run(load);
}
