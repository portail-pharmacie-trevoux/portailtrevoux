import {employeeSections} from './employee-fields.js';
import {universeLabel} from './universe-labels.js';
const el=(tag,text='',cls='')=>{const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e;};
const control=(text,click,cls='btn small')=>{const b=el('button',text,cls);b.type='button';b.onclick=click;return b;};
export async function renderEmployeeRecord({container,api,person,onClose,onSaved,onPayroll,universes,draft=null,isCurrent=()=>true,isAdmin=false,allowLifecycle=false,invitationSendingEnabled=false}) {
  const loaded=person.id?await api('/api/users/'+person.id+'/details'):{person,details:{},detailsRevision:0,previewRestrictions:person.previewRestrictions};if(!isCurrent())return;
  const restrictions=loaded.previewRestrictions;
  const p={...loaded.person},details={...loaded.details},inputs=new Map(),basicInputs=new Map(),isAdministrator=p.role==='admin';
  if(draft){for(const [key,value] of Object.entries(draft.values)){if(['firstName','lastName','birthday','phone','job'].includes(key))p[key]=value;else details[key]=value;}}
  container.replaceChildren();const root=el('section','','employee-record'),form=el('form');form.id='employee-record-form';form.autocomplete='off';
  const heading=el('div','','employee-record-heading'),title=el('h3',p.id?[p.firstName,p.lastName.toLocaleUpperCase('fr-FR')].join(' '):'Nouveau collaborateur');
  heading.append(title,el('span','Fiche confidentielle · Administrateur','employee-confidential'));
  const tools=el('div','','employee-record-tools');tools.append(control('← Retour à l’annuaire',onClose));
  if(p.isSelf)tools.append(control('Mes bulletins mySilae',onPayroll));
  let adminMenu,adminActions,adminStatus;
  if(isAdmin){
    adminMenu=el('details','','admin-menu employee-record-admin');
    const summary=el('summary','Admin');summary.setAttribute('aria-label','Admin — fiche collaborateur');
    adminActions=el('div','','employee-record-admin-actions');adminStatus=el('p');adminStatus.setAttribute('role','status');
    const manage=control('Gérer les droits',()=>{adminMenu.closest('dialog')?.close();adminMenu.open=false;permissions.tabIndex=-1;permissions.focus({preventScroll:true});permissions.scrollIntoView({behavior:'smooth',block:'center'});});
    if(!allowLifecycle)adminActions.append(manage);
    if(allowLifecycle&&p.id&&!isAdministrator){
      const email=p.email?.trim();
      const invite=control('Envoyer l’invitation',async()=>{
        if(!confirm('Envoyer l’invitation de connexion à '+p.firstName+' '+p.lastName+' sur '+email+' ?'))return;
        invite.disabled=true;
        adminStatus.textContent='Envoi de l’invitation…';
        try{
          const result=await api('/api/users/'+p.id+'/invitation','POST',{email});
          adminStatus.textContent='Invitation envoyée à '+result.email+'. Le lien est valable 72 heures.';
        }catch(error){adminStatus.textContent=error.message;}
        finally{invite.disabled=false;}
      },'btn small');
      invite.disabled=!email||p.active===false||!invitationSendingEnabled;
      if(invite.disabled)adminStatus.textContent=p.active===false?'Ce collaborateur est inactif.':!email?'Enregistrez une adresse e-mail dans la fiche.':'L’envoi des invitations est désactivé sur le portail.';
      adminActions.append(invite);
    }
    adminMenu.append(summary,adminActions);heading.append(adminMenu);
    adminMenu.onkeydown=e=>{if(e.key==='Escape'){adminMenu.open=false;summary.focus();e.preventDefault();}};
    root.addEventListener('click',e=>{if(adminMenu.open&&!adminMenu.contains(e.target))adminMenu.open=false;});
  }
  if(p.id&&(restrictions?.lifecycleAllowed||allowLifecycle)&&!isAdministrator&&adminMenu){
    const lifecycleStatus=adminStatus;
    const state=control(p.active===false?'Réactiver le collaborateur':'Désactiver le collaborateur',async()=>{
      adminMenu.open=false;
      if(!confirm((p.active===false?'Réactiver ':'Désactiver ')+[p.firstName,p.lastName].join(' ')+' ? Les informations et historiques seront conservés.'))return;
      state.disabled=true;try{const result=await api('/api/users/'+p.id+(p.active===false?'/restore':''),p.active===false?'POST':'DELETE');await onSaved(result,p.active===false?'Collaborateur réactivé.':'Collaborateur désactivé.');}catch(e){lifecycleStatus.textContent=e.message;adminMenu.open=true;state.disabled=false;}
    },'btn small');adminActions.append(state);
    if(p.active===false&&restrictions?.lifecycleAllowed){const remove=control('Supprimer le collaborateur',async()=>{
      adminMenu.open=false;
      const module=await import('/employee-delete-dialog.js');const word=await module.confirmEmployeeDeletion([p.firstName,p.lastName].join(' '));if(word===null)return;
      remove.disabled=true;try{const result=await api('/api/users/'+p.id+'/permanent','DELETE',{confirmation:p.id,confirmationText:word});await onSaved(result,'Collaborateur supprimé définitivement.');}catch(e){lifecycleStatus.textContent=e.message;adminMenu.open=true;remove.disabled=false;}
    },'btn small danger');adminActions.append(remove);}
  }
  if(adminActions)adminActions.append(adminStatus);
  root.append(heading,tools,el('p','Renseignez les champs utiles à votre situation. Les rubriques peuvent être complétées progressivement. Ces données ne sont pas affichées aux salariés.','field-note'));
  if(draft){const notice=el('div','','employee-import-review');notice.append(el('h4','Vérification de la fiche importée'),el('p','Les valeurs reconnues ont été préremplies. Vérifiez l’identité du salarié et chaque information avant d’enregistrer. Les champs absents du scan conservent leurs valeurs existantes.','field-note'));if(draft.sourceUrl){const source=el('a','Afficher la fiche importée ↗','btn');source.href=draft.sourceUrl;source.target='_blank';source.rel='noopener';notice.append(source);}for(const note of draft.notes)notice.append(el('p',note,'field-note'));for(const warning of draft.warnings)notice.append(el('p',warning.label+' : '+warning.message,'error'));root.append(notice);}
  const accordion=[];
  const expand=control('Tout déplier',()=>accordion.forEach(d=>d.open=true)),collapse=control('Tout replier',()=>accordion.forEach(d=>d.open=false));tools.append(expand,collapse);
  function tableRow(table,f,value,map){
    const row=el('tr'),labelCell=el('th'),valueCell=el('td'),label=el('label',f.label);labelCell.scope='row';
    const input=f.type==='textarea'?el('textarea'):f.type==='select'?el('select'):el('input');input.id='employee-'+f.key;label.htmlFor=input.id;
    if(f.type==='select'){const blank=el('option','À renseigner');blank.value='';input.append(blank);f.options.forEach(value=>{const o=el('option',value);o.value=value;input.append(o);});input.value=value||'';}
    else if(f.type==='checkbox'){input.type='checkbox';input.checked=value===true;}
    else {if(f.type!=='textarea')input.type=f.type==='number'?'text':f.type||'text';input.value=value||'';input.maxLength=f.maxLength||300;if(f.type==='number')input.inputMode='decimal';if(f.type==='textarea')input.rows=2;if(f.required)input.required=true;}
    if(f.key==='lastName')input.classList.add('uppercase-name');
    input.autocomplete='off';input.spellcheck=false;labelCell.append(label);valueCell.append(input);if(draft?.warnings.some(w=>w.key===f.key)){row.style.background='#fff7dc';input.setAttribute('aria-describedby','employee-import-warning-'+f.key);const warning=el('p',draft.warnings.find(w=>w.key===f.key).message,'field-note');warning.id='employee-import-warning-'+f.key;valueCell.append(warning);}row.append(labelCell,valueCell);table.append(row);map.set(f.key,{field:f,input});
  }
  function section(title,fields,values,map,open=false){
    const area=el('details','','employee-record-section');area.open=open;area.append(el('summary',title));const table=el('table','','employee-record-table'),body=el('tbody');fields.forEach(f=>tableRow(body,f,values[f.key],map));table.append(body);area.append(table);form.append(area);accordion.push(area);return area;
  }
  const standardJobs=['Pharmacien','Préparateur','Préparatrice','Apprenti','Apprentie','Rayonniste','Secrétaire','Responsable merch','Responsable parapharmacie'];
  section('Fiche du collaborateur',[
    {key:'firstName',label:'Prénom',required:true},{key:'lastName',label:'Nom de famille',required:true},
    {key:'birthday',label:'Date de naissance',type:'date'},{key:'phone',label:'Téléphone affiché dans l’annuaire',type:'tel'},
    {key:'job',label:'Fonction prévue à la pharmacie',type:'select',options:[...standardJobs,'Autres précisez']}
  ],p,basicInputs,true);
  const job=basicInputs.get('job').input,otherGroup=el('div','','employee-job-other'),otherJob=el('input'),otherLabel=el('label','Précisez la fonction');otherJob.id='employee-job-other';otherJob.maxLength=100;otherLabel.htmlFor=otherJob.id;otherGroup.append(otherLabel,otherJob);job.after(otherGroup);
  job.lastElementChild.textContent='Autre';
  const savedJob=p.job||'';
  const custom=savedJob&&!standardJobs.includes(savedJob)&&!['Autre','Autres précisez'].includes(savedJob)?savedJob:'';
  otherJob.value=custom||details.jobOther||'';
  if(savedJob&&!standardJobs.includes(savedJob))job.value='Autres précisez';
  const toggleJob=()=>{const other=job.value==='Autres précisez';otherGroup.hidden=!other;otherGroup.style.display=other?'':'none';otherJob.required=other;otherJob.disabled=!other;};job.onchange=toggleJob;toggleJob();
  const capabilityRow=el('tr'),capabilityTitle=el('th','Capacités particulières'),capabilityCell=el('td');
  capabilityTitle.scope='row';
  const capabilityFields=el('div');capabilityFields.setAttribute('role','group');capabilityFields.setAttribute('aria-label','Capacités particulières');
  capabilityFields.style.cssText='display:flex;flex-wrap:wrap;gap:8px 20px';
  for(const [key,label] of [["canVaccinate","Vaccination"],["canPerformTrod","TROD"],["canPreparePillboxes","Piluliers"],["hasCqp","CQP"],["hasOncology","Oncologie"]]){
    const item=el('label'),input=el('input');input.type='checkbox';input.checked=details[key]===true;
    item.append(input,' '+label);capabilityFields.append(item);inputs.set(key,{field:{type:'checkbox'},input});
  }
  capabilityCell.append(capabilityFields);capabilityRow.append(capabilityTitle,capabilityCell);job.closest('tr').after(capabilityRow);
  employeeSections.forEach((s,index)=>section(s.title,s.fields,details,inputs,index===1));
  const account=section('Connexion personnelle au portail',[
    {key:'email',label:'Adresse e-mail de connexion',type:'email'},
    {key:'password',label:'Nouveau mot de passe provisoire (facultatif)',type:'password'}
  ],{email:p.email||'',password:''},basicInputs,false);
  basicInputs.get('password').input.minLength=12;basicInputs.get('password').input.autocomplete='new-password';
  account.append(el('p','Enregistrez une adresse e-mail, puis utilisez « Envoyer l’invitation » dans le menu Admin de la fiche ou depuis l’annuaire. Le salarié choisira lui-même son mot de passe. Le mot de passe provisoire reste facultatif (12 caractères minimum).','field-note'));
  if(restrictions?.accountReadOnly){basicInputs.get('email').input.disabled=true;basicInputs.get('password').input.disabled=true;account.append(el('p','Connexion personnelle et invitations indisponibles dans cet environnement.','field-note'));}
  if(isAdministrator){account.classList.add('hidden');basicInputs.get('email').input.disabled=true;basicInputs.get('password').input.disabled=true;}
  const permissions=el('section','','employee-permissions');permissions.id='employee-permissions';
  permissions.append(el('h3','Accès et modification des univers'),el('p','Consulter donne accès à l’univers. Modifier autorise les changements dans son contenu. Cocher Modifier active aussi Consulter.','field-note'));
  const wrap=el('div','','tablewrap'),table=el('table','','permission-matrix'),head=el('thead'),headRow=el('tr');
  ['Univers','Consulter / accéder','Modifier le contenu'].forEach(text=>{const th=el('th',text);th.scope='col';headRow.append(th);});head.append(headRow);table.append(head);
  const body=el('tbody'),rights=new Map(),editRights=new Map();
  const allowed=p.permissionsConfigured?p.rights||[]:[...new Set([...(p.rights||[]),'Collaborateurs','Fun','Outils de calculs rapides','Actualités','Ressources humaines','Laboratoires',"Outils d'aide aux commandes","Outils d'aide au merchandising","Outils d'aide à la démarche qualité"])];
  const modifiable=p.permissionsConfigured?p.editRights||[]:['Fun','Laboratoires',"Outils d'aide aux commandes","Outils d'aide au merchandising","Outils d'aide à la démarche qualité"];
  for(const universe of universes){
    const tr=el('tr'),name=el('th',universeLabel(universe));name.scope='row';tr.append(name);
    const read=el('input');read.type='checkbox';read.checked=isAdministrator||["Outils d'aide à la démarche qualité",'Actualités','Agenda'].includes(universe)||allowed.includes(universe);read.disabled=isAdministrator||["Outils d'aide à la démarche qualité",'Actualités','Agenda'].includes(universe);read.setAttribute('aria-label','Consulter '+(universeLabel(universe)));
    const readCell=el('td');readCell.append(read);tr.append(readCell);rights.set(universe,read);
    if(universe==='Agenda')readCell.append(el('small',' Toute l’équipe'));
    const editCell=el('td');
    if(universe==="Outils d'aide à la démarche qualité"){readCell.append(el('small',' Toute l’équipe'));editCell.append(el('span','Selon la fonction et le service référent','permission-admin-only'));}
    else if(universe==='Actualités'){readCell.append(el('small',' Toute l’équipe'));const edit=el('input');edit.type='checkbox';edit.checked=true;edit.disabled=true;edit.setAttribute('aria-label','Modifier '+universeLabel(universe));editCell.append(edit,el('small',' Toute l’équipe'));editRights.set(universe,edit);}
    else if(['Collaborateurs','Ressources humaines','Emplois du temps'].includes(universe)){editCell.append(el('span','Administrateur uniquement','permission-admin-only'));}
    else{const edit=el('input');edit.type='checkbox';edit.checked=isAdministrator||modifiable.includes(universe);edit.disabled=isAdministrator;edit.setAttribute('aria-label','Modifier '+universeLabel(universe));edit.onchange=()=>{if(edit.checked)read.checked=true;};read.onchange=()=>{if(!read.checked)edit.checked=false;};editCell.append(edit);editRights.set(universe,edit);}
    tr.append(editCell);body.append(tr);
  }
  table.append(body);wrap.append(table);permissions.append(wrap);
  const adminLabel=el('label'),adminRights=el('input');adminRights.type='checkbox';adminRights.checked=isAdministrator;adminRights.disabled=isAdministrator||!!restrictions?.accountReadOnly;adminRights.id='employee-administrator-rights';adminLabel.htmlFor=adminRights.id;adminLabel.append(adminRights,' Donner des droits administrateur');
  permissions.append(adminLabel,el('p','Donne les mêmes droits que l’administrateur : accès et modification de tous les univers, gestion des collaborateurs et consultation des fiches confidentielles. Un compte de connexion actif est nécessaire.','field-note'));
  const initialReads=new Map([...rights].map(([key,input])=>[key,input.checked])),initialEdits=new Map([...editRights].map(([key,input])=>[key,input.checked]));
  adminRights.onchange=()=>{for(const [key,input] of rights){input.checked=adminRights.checked||initialReads.get(key);input.disabled=adminRights.checked||["Outils d'aide à la démarche qualité",'Actualités','Agenda'].includes(key);}for(const [key,input] of editRights){input.checked=adminRights.checked||initialEdits.get(key);input.disabled=adminRights.checked||key==='Actualités';}};

  permissions.append(el('p',isAdministrator?'Ce compte administrateur conserve l’accès et la gestion de tous les univers.':'Les données des collaborateurs et les connexions Google restent gérées par l’administrateur. Les droits de modification sont appliqués au contenu de chaque univers. Les procédures conservent leur autorisation distincte au sein de la démarche qualité.','field-note'));form.append(permissions);
  const status=el('p','','error');status.id='employee-record-status';status.setAttribute('role','alert');
  if(draft){const label=el('label'),confirmed=el('input');confirmed.type='checkbox';confirmed.required=true;label.append(confirmed,' J’ai vérifié l’identité du salarié et les informations importées sur le document original.');form.append(label);}
  const actions=el('div','','employee-record-save');const save=el('button','Enregistrer la fiche','btn primary');save.type='submit';
  if(window.PortalUX?.savePage&&container.closest('#detail')?.querySelector('.portal-navigation-save')){
    save.hidden=true;
    save.style.display='none';
  }
  if(restrictions?.profileReadOnly){save.disabled=true;form.append(el('p','Ce compte administrateur est protégé et reste en consultation seule.','field-note'));}actions.append(control('Annuler',onClose),save);form.append(status,actions);root.append(form);container.append(root);
  if(restrictions?.profileReadOnly)form.querySelectorAll('input,select,textarea').forEach(input=>input.disabled=true);
  form.onsubmit=async e=>{
    e.preventDefault();status.textContent='';save.disabled=true;
    const value=({field,input})=>field.type==='checkbox'?input.checked:input.value;
    const data=Object.fromEntries([...basicInputs].filter(([,item])=>!item.input.disabled).map(([key,item])=>[key,value(item)]));
    if(data.job==='Autres précisez')data.job=otherJob.value.trim();
    data.administratorRights=adminRights.checked;data.active=p.active!==false;data.details=Object.fromEntries([...inputs].map(([key,item])=>[key,value(item)]));data.detailsRevision=loaded.detailsRevision;if(otherJob.value.trim()||details.jobOther!==undefined)data.details.jobOther=otherJob.disabled?'':otherJob.value.trim();
    if(!isAdministrator){data.rights=[...rights].filter(([,check])=>check.checked).map(([key])=>key);data.editRights=[...editRights].filter(([,check])=>check.checked).map(([key])=>key);}
    if(restrictions?.accountReadOnly){
      delete data.email;delete data.password;delete data.administratorRights;
      if([...rights].every(([key,input])=>input.checked===initialReads.get(key))&&[...editRights].every(([key,input])=>input.checked===initialEdits.get(key))){delete data.rights;delete data.editRights;}
    }
    if(restrictions?.profileReadOnly){status.textContent='Ce compte administrateur est protégé.';save.disabled=true;return;}
    try{const result=await api('/api/users'+(p.id?'/'+p.id:''),p.id?'PUT':'POST',data);await onSaved(result,'Fiche enregistrée. Les droits sont appliqués immédiatement.');}
    catch(error){status.textContent=error.message;status.scrollIntoView?.({block:'center'});save.disabled=false;}
  };
}

