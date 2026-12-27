// The file/paste stays in the authenticated admin page; it is never committed,
// persisted by this UI or sent anywhere except the same-origin planning API.
const el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n};
const button=(text,action,cls='btn')=>{const n=el('button',text,cls);n.type='button';n.onclick=action;return n};
export function mountWeekImport(host,{api,week,isCurrent,onImported}){
 const open=button('Importer une semaine (JSON)',()=>{dialog.showModal();input.focus();},'btn small');
 const dialog=el('dialog','','people-administration-dialog');
 dialog.setAttribute('aria-label','Importer une semaine dans le brouillon');
 const head=el('header');head.append(el('h2','Importer la semaine du '+week),button('Fermer',()=>dialog.close()));
 const input=el('textarea');input.rows=9;input.maxLength=180000;input.placeholder='Collez le fichier JSON du planning source';input.setAttribute('aria-label','Planning source JSON');
 const file=el('input');file.type='file';file.accept='.json,application/json';file.setAttribute('aria-label','Fichier de planning JSON');
 const status=el('p','','status-line');status.setAttribute('role','status');const details=el('ul');
 let preview=null,busy=false;
 const invalidate=()=>{preview=null;commit.disabled=true;details.replaceChildren();status.textContent='';};
 input.addEventListener('input',invalidate);
 file.addEventListener('change',async()=>{invalidate();const selected=file.files[0];if(!selected)return;if(selected.size>180000){status.textContent='Fichier trop volumineux.';file.value='';return;}try{const text=await selected.text();if(isCurrent()&&dialog.open){input.value=text;invalidate();}}catch{status.textContent='Impossible de lire le fichier.';}});
 const body=()=>{let data;try{data=JSON.parse(input.value);}catch{throw Error('Le JSON n’est pas valide.');}if(data.week!==week)throw Error('Le fichier ne correspond pas à la semaine affichée.');return data;};
 const check=button('Vérifier sans importer',async()=>{
  if(busy||!isCurrent())return;invalidate();busy=true;check.disabled=true;
  try{const data=body(),p=await api('/api/schedule/import-week/preview','POST',data);if(!isCurrent()||!dialog.open)return;
   status.textContent=p.matched+' / '+p.sourceCount+' journées reconnues, '+p.people+' collaborateurs.';
   for(const issue of p.errors||[])details.append(el('li',issue));
   if(p.errors?.length||!p.fingerprint)status.textContent+=' Import bloqué : corrigez les correspondances.';
   else{preview=p;status.textContent+=' Aperçu correct : le brouillon est vide. Aucun changement effectué.';commit.disabled=false;}
  }catch(e){status.textContent=e.message;}finally{busy=false;check.disabled=false;}
 });
 const commit=button('Importer dans le brouillon',async()=>{
  if(!preview||busy||!isCurrent())return;busy=true;check.disabled=commit.disabled=true;
  try{const r=await api('/api/schedule/import-week/commit','POST',{...body(),fingerprint:preview.fingerprint});if(!isCurrent())return;input.value='';dialog.close();onImported(r);}
  catch(e){status.textContent=e.message;preview=null;}finally{busy=false;check.disabled=false;}
 },'btn primary');commit.disabled=true;
 dialog.addEventListener('close',()=>{input.value='';file.value='';invalidate();if(open.isConnected)open.focus();});
 dialog.append(head,el('p','Seuls les créneaux, types et postes de la semaine sont repris. Aucun écrasement ni publication. Les commentaires, heures réalisées, tickets restaurant et demandes de congés liées ne sont pas importés.','field-note'),file,input,check,commit,status,details);
 host.append(open,dialog);
}
