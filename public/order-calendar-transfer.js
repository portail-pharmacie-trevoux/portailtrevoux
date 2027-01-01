import {compareCalendarEntries} from './order-sort.js?v=20270101-alphabetical';
import {readOrderExcel} from './order-import.js';
const header=['PORTAIL+ CALENDRIER CHIFFRE V1','Calendrier chiffré'];
const el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;};
const btn=(text,action,cls='btn')=>{const b=el('button',text,cls);b.type='button';b.onclick=action;return b;};
function dialog(title){
 const d=el('dialog','','order-import-dialog'),status=el('p','','field-note');status.setAttribute('role','status');
 const close=btn('Fermer',()=>d.close());
 d.append(el('h2',title));d.addEventListener('close',()=>{d.replaceChildren();d.remove();});
 document.body.append(d);d.showModal();return {d,status,close};
}
function download(result){
 const bytes=Uint8Array.from(atob(result.workbook),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
 const a=el('a');a.href=url;a.download='Calendrier_Render_chiffre.xlsx';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
export function openCalendarExport({api,isCurrent}){
 const {d,status,close}=dialog('Exporter le calendrier pour Portail+ HDS');
 const key=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
 const input=el('input');input.type='text';input.readOnly=true;input.value=key;input.setAttribute('aria-label','Clé de transfert');input.autocomplete='off';input.spellcheck=false;input.style.width='100%';
 const copied=el('p','','field-note');
 const copy=btn('Copier la clé',async()=>{try{await navigator.clipboard.writeText(input.value);copied.textContent='Clé copiée. Collez-la uniquement dans Portail+ HDS.';}catch{input.select();copied.textContent='Copiez la clé sélectionnée (Ctrl+C).';}});
 const exportButton=btn('Télécharger le fichier Excel chiffré',async()=>{
  exportButton.disabled=true;close.disabled=true;status.textContent='Création du fichier…';
  try{const result=await api('/api/order-planning/calendar-transfer/export.xlsx','POST',{key});if(!isCurrent())return;download(result);status.textContent=result.count+' calendrier(s) exporté(s). '+result.incomplete+' fiche(s) sans identité ou traitement complet ; '+result.invalid+' calendrier(s) invalide(s) exclu(s).';}
  catch(e){if(isCurrent())status.textContent=e.message;}finally{exportButton.disabled=false;close.disabled=false;}
 },'btn primary');
 d.append(el('p','Conservez cette clé séparément du fichier. Ouvrez ensuite Portail+ HDS et collez-la dans le menu d’import. Le fichier est utilisable pendant sept jours ; il ne contient ni noms ni traitements en clair.'),el('label','Clé de transfert'),input,copy,copied,exportButton,status,close);
 const cleanup=()=>{input.value='';copied.textContent='';};d.addEventListener('close',cleanup);
}
const fmtDate=value=>value?value.split('-').reverse().join('/'):'—';
const trace=cycle=>[cycle?.confirmation?'Passée '+fmtDate(cycle.confirmation.date)+' · '+cycle.confirmation.initials:'Passée —',cycle?.delivery?'Délivrée '+fmtDate(cycle.delivery.date)+' · '+cycle.delivery.initials:'Délivrée —'].join(' / ');
function showCalendar(cell,value){
 if(!value){cell.textContent='—';return;}
 cell.append(el('div',fmtDate(value.nextOrder)+' · '+(value.frequency??'—')+' j'),el('div','PREC : '+trace(value.previous)),el('div','ACT : '+trace(value.current)));
}
const labels={ready:'À compléter',unchanged:'Déjà identique',missing:'Aucune correspondance',ambiguous:'Correspondance ambiguë', 'schedule-conflict':'Échéance ou fréquence différente','trace-conflict':'Validations HDS divergentes — exclu'};
export function openCalendarImport({api,isCurrent,onApplied}){
 const {d,status,close}=dialog('Importer le calendrier Render');
 const file=el('input');file.type='file';file.accept='.xlsx';file.setAttribute('aria-label','Fichier de transfert Excel');
 const key=el('input');key.type='password';key.autocomplete='off';key.spellcheck=false;key.setAttribute('aria-label','Clé de transfert');key.placeholder='64 caractères hexadécimaux';key.style.width='100%';
 const preview=el('div','','order-import-preview'),actions=el('div','','dialog-actions'),summary=el('p','','field-note');let busy=false,rows=null,entries=[],selected=new Map();
 function reset(){rows=null;entries=[];selected.clear();preview.replaceChildren();summary.textContent='';apply.disabled=true;}
 function toggle(value){busy=value;file.disabled=key.disabled=analyse.disabled=close.disabled=value;apply.disabled=value||selected.size===0;}
 const apply=btn('Importer les lignes sélectionnées',async()=>{
  if(!rows||!selected.size||busy||!window.confirm('Confirmer la mise à jour des '+selected.size+' calendrier(s) sélectionné(s) ? Aucune fiche patient ne sera créée ni supprimée.'))return;
  toggle(true);status.textContent='Import en cours…';
  try{
   const result=await api('/api/order-planning/calendar-transfer/apply','POST',{key:key.value.trim(),rows,selected:[...selected.values()]});
   if(!isCurrent())return;reset();key.value='';file.value='';status.textContent=result.count+' calendrier(s) mis à jour. Aucun dossier créé ni supprimé.';
   try{await onApplied();}catch{status.textContent+=' Actualisez le tableau pour voir les changements.';}
  }catch(e){if(isCurrent()){reset();status.textContent=e.message;}}finally{if(isCurrent())toggle(false);}
 },'btn primary');apply.disabled=true;
 const analyse=btn('Analyser le fichier',async()=>{
  if(busy)return;reset();toggle(true);status.textContent='Rapprochement en cours…';
  try{
   if(!file.files[0]||!/^([a-fA-F0-9]{64})$/.test(key.value.trim()))throw Error('Sélectionnez le fichier .xlsx et saisissez la clé.');
   const sheets=await readOrderExcel(file.files[0]);if(sheets.length!==1||JSON.stringify(sheets[0].rows[0])!==JSON.stringify(header))throw Error('Choisissez le fichier chiffré exporté depuis le bouton de transfert Render.');
   rows=sheets[0].rows.slice(1).map(row=>{if(row.length!==2)throw Error('Fichier de transfert invalide.');return row;});
   const result=await api('/api/order-planning/calendar-transfer/preview','POST',{key:key.value.trim(),rows});if(!isCurrent())return;
   entries=[...result.entries].sort(compareCalendarEntries);
   const table=el('table'),head=el('tr');['Importer','Fiche HDS / ligne Excel','Calendrier HDS','Calendrier Render proposé','État'].forEach(v=>head.append(el('th',v)));table.append(head);
   const counts={};for(const e of entries){
    counts[e.status]=(counts[e.status]||0)+1;
    const tr=el('tr'),pick=el('td'),check=el('input');check.type='checkbox';check.setAttribute('aria-label','Importer la ligne '+e.line);
    const allowed=e.status==='ready'||e.status==='schedule-conflict';
    if(allowed){check.checked=e.status==='ready';const selection={line:e.line,id:e.id,revision:e.revision,allowConflict:e.status==='schedule-conflict'};if(check.checked)selected.set(e.line,selection);
     check.onchange=()=>{if(check.checked)selected.set(e.line,selection);else selected.delete(e.line);summary.textContent=selected.size+' ligne(s) sélectionnée(s).';apply.disabled=busy||!selected.size;};pick.append(check);
    }else pick.textContent='—';
    const name=el('td');name.append(el('strong',e.label?e.label.lastName+' '+e.label.firstName:'Ligne '+e.line),el('div',e.label?.treatment||''),el('div','Excel : '+e.line));
    const current=el('td'),incoming=el('td');showCalendar(current,e.before);showCalendar(incoming,e.after||e.incoming);
    const state=el('td',labels[e.status]||e.status);tr.append(pick,name,current,incoming,state);table.append(tr);
   }
   preview.replaceChildren(table);status.textContent=Object.entries(counts).map(([k,v])=>v+' '+(labels[k]||k)).join(' · ');
   summary.textContent=selected.size+' ligne(s) sélectionnée(s).';
  }catch(e){reset();if(isCurrent())status.textContent=e.message;}finally{if(isCurrent())toggle(false);}
 },'btn primary');
 file.onchange=key.oninput=()=>{reset();status.textContent='Relancez l’analyse.';};
 d.append(el('p','Seuls les calendriers des dossiers rapprochés avec certitude sont proposés. Les validations HDS incompatibles sont exclues. Une date ou fréquence différente exige une sélection manuelle.'),el('label','Fichier Excel chiffré'),file,el('label','Clé de transfert'),key,analyse,status,summary,preview,actions);actions.append(close,apply);
 d.addEventListener('close',()=>{key.value='';file.value='';reset();});
}
