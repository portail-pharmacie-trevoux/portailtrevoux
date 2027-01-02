import {getMedifroidFolder,saveMedifroidFolder} from './medifroid-folder.js';
import {normalizeReportUrl} from './medifroid-report.js';
const $=id=>document.getElementById(id);
let suppliers={};
const msg=async(action,other={})=>{const r=await chrome.runtime.sendMessage({action,...other});if(r?.error)throw Error(r.error);return r;};
const show=(id,text)=>{$(id).textContent=text;};
async function refresh(){
 const c=await chrome.storage.local.get(['portal','pairingKey','enabled']);
 if(c.portal)$('portal').value=c.portal;$('enabled').checked=!!c.enabled;
 show('pairing',c.pairingKey?'Clé enregistrée sur ce poste.':'Poste non associé.');
 if(c.pairingKey)try{const r=await msg('setup');suppliers=r.suppliers||{};show('schedule',r.schedule||'');show('providers',Object.keys(suppliers).length+' grossiste(s) configuré(s) dans Portail+.');}catch(e){show('providers',e.message);}
}
$('save').onclick=async()=>{
 try{
  const u=new URL($('portal').value.trim());if(u.protocol!=='https:'||u.port||u.username||u.password||u.search||u.hash)throw Error('Adresse HTTPS invalide.');
  const key=$('key').value.trim();if(!/^[A-Za-z0-9_-]{43}$/.test(key))throw Error('Clé d’association invalide.');
  if(!await chrome.permissions.request({origins:[u.origin+'/*']}))throw Error('Autorisation Portail+ refusée.');
  await chrome.storage.local.set({portal:u.origin,pairingKey:key,enabled:false});
  $('key').value='';await refresh();
 }catch(e){show('pairing',e.message);}
};
$('disconnect').onclick=async()=>{if(!confirm('Retirer la clé de ce poste ? Révoquez-la aussi dans Portail+ pour arrêter tout autre poste associé.'))return;await chrome.storage.local.remove(['portal','pairingKey','enabled']);suppliers={};$('portal').value='';$('key').value='';$('enabled').checked=false;show('pairing','Poste dissocié localement.');};
$('authorize').onclick=async()=>{
 try{
  const origins=[...new Set(Object.values(suppliers).flatMap(s=>s.origins))].map(u=>new URL(u).origin+'/*');
  if(!origins.length)throw Error('Renseignez les deux adresses de recherche dans Portail+, puis rechargez cette page.');
  if(!await chrome.permissions.request({origins}))throw Error('Autorisation refusée.');
  show('providers','Sites autorisés. Ouvrez les onglets et connectez-vous si nécessaire.');
 }catch(e){show('providers',e.message);}
};
for(const id of ['ocp','cerp'])$(id).onclick=async()=>{try{await msg('open',{id});}catch(e){show('providers',e.message);}};
$('enabled').onchange=async()=>{
 try{
  if($('enabled').checked){if(!Object.keys(suppliers).length)throw Error('Associez le poste et configurez les grossistes.');await chrome.storage.local.set({enabled:true});await msg('start');}
  else await msg('pause');
 }catch(e){$('enabled').checked=false;await chrome.storage.local.set({enabled:false});show('signal',e.message);}
};
const update=async()=>{const {lastMessage,schedule}=await chrome.storage.session.get(['lastMessage','schedule']);show('signal',lastMessage||'En attente d’association ou de démarrage.');if(schedule)show('schedule',schedule);};
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='session'&&(changes.lastMessage||changes.schedule))void update();});
void refresh();void update();

let verifiedMedifroid=false;
const medifroidIds=['2103A0BF','2103A0E6','2103A10F','2103A140'];
async function refreshMedifroid(){
 const c=await chrome.storage.local.get(['portal','medifroidPortal','medifroidKey','medifroidEnabled','medifroidReportLinks']);
 $('medifroidPortal').value=c.medifroidPortal||c.portal||'';
 $('medifroidEnabled').checked=!!c.medifroidEnabled;
 show('medifroidPair',c.medifroidKey?'Clé Médifroid enregistrée sur ce poste.':'Médifroid non associé.');
 for(const id of medifroidIds)$('medifroidLink'+id).value=c.medifroidReportLinks?.[id]||'';
 try{const h=await getMedifroidFolder();show('medifroidFolderStatus',h&&await h.queryPermission({mode:'read'})==='granted'?'Dossier autorisé.':'Dossier non autorisé ou autorisation expirée.');}catch{show('medifroidFolderStatus','Dossier non configuré.');}
}
async function medifroidSignal(){
 const c=await chrome.storage.session.get(['medifroidMessage','medifroidPreview']);
 show('medifroidSignal',c.medifroidMessage||'En attente d’un test de lecture.');
 show('medifroidPreview',(c.medifroidPreview||[]).map(r=>r.id+' · '+r.value.toLocaleString('fr-FR')+' °C · '+new Date(r.recordedAt).toLocaleString('fr-FR',{timeZone:'Europe/Paris'})+' · '+(r.count||0)+' relevés ('+(r.archived||0)+' archivés)').join('\n'));
}
$('medifroidSave').onclick=async()=>{
 try{
  const u=new URL($('medifroidPortal').value.trim());if(u.protocol!=='https:'||u.port||u.username||u.password||u.search||u.hash)throw Error('Adresse HTTPS invalide.');
  const key=$('medifroidKey').value.trim();if(!/^[A-Za-z0-9_-]{43}$/.test(key))throw Error('Clé Médifroid invalide.');
  if(!await chrome.permissions.request({origins:[u.origin+'/*']}))throw Error('Autorisation Portail+ refusée.');
  await chrome.storage.local.set({medifroidPortal:u.origin,medifroidKey:key,medifroidEnabled:false});verifiedMedifroid=false;$('medifroidKey').value='';await refreshMedifroid();
 }catch(e){show('medifroidPair',e.message);}
};
$('medifroidDisconnect').onclick=async()=>{
 if(!confirm('Dissocier Médifroid de ce poste ? Révoquez aussi sa clé dans Portail+.'))return;
 await chrome.storage.local.remove(['medifroidPortal','medifroidKey','medifroidEnabled']);verifiedMedifroid=false;await refreshMedifroid();
};
$('medifroidOpen').onclick=async()=>{try{if(!await chrome.permissions.request({origins:['https://data.medifroid.com/*'],permissions:['downloads']}))throw Error('Autorisation refusée.');await msg('medifroid-open');}catch(e){show('medifroidSignal',e.message);}};
$('medifroidTest').onclick=async()=>{
 try{verifiedMedifroid=false;show('medifroidSignal','Téléchargement et vérification des 4 rapports…');const r=await msg('medifroid-preview');
  verifiedMedifroid=r.status==='ok'&&r.readings.length===4&&r.readings.every(x=>Date.now()-Date.parse(x.recordedAt)<=25*60000&&!x.ambiguous&&Date.parse(x.recordedAt)<=Date.now()+60000);
  await medifroidSignal();if(!verifiedMedifroid)show('medifroidSignal',r.detail+' Le test doit reconnaître quatre mesures datées et récentes avant activation.');
 }catch(e){show('medifroidSignal',e.message);}
};
$('medifroidEnabled').onchange=async()=>{
 try{
  if(!$('medifroidEnabled').checked){await chrome.storage.local.set({medifroidEnabled:false});show('medifroidSignal','Veille Médifroid en pause.');return;}
  const c=await chrome.storage.local.get(['medifroidKey','medifroidPortal']);
  if(!c.medifroidKey||!c.medifroidPortal)throw Error('Associez d’abord le poste.');
  if(!verifiedMedifroid)throw Error('Effectuez d’abord un test réussi des quatre rapports.');
  if(!confirm('Les quatre rapports (identifiants, dernières températures et dates) correspondent-ils exactement à Médifroid ?'))throw Error('Activation annulée.');
  await chrome.storage.local.set({medifroidEnabled:true});await msg('medifroid-start');
 }catch(e){$('medifroidEnabled').checked=false;await chrome.storage.local.set({medifroidEnabled:false});show('medifroidSignal',e.message);}
};
$('medifroidFolder').onclick=async()=>{
 try{const handle=await showDirectoryPicker({id:'portail-medifroid',mode:'read',startIn:'downloads'});if(handle.name!=='PortailPlusMedifroid')throw Error('Sélectionnez uniquement le sous-dossier PortailPlusMedifroid des téléchargements de Chrome.');await saveMedifroidFolder(handle);verifiedMedifroid=false;show('medifroidFolderStatus','Dossier sélectionné. Testez les exports.');}
 catch(e){show('medifroidFolderStatus',e.message||'Sélection du dossier annulée.');}
};
$('medifroidLinksSave').onclick=async()=>{
 try{const links={};for(const id of medifroidIds){const v=$('medifroidLink'+id).value.trim();if(v){const link=normalizeReportUrl(v);if(!link)throw Error('Lien de rapport invalide pour '+id);links[id]=link;}}
  if(new Set(Object.values(links)).size!==Object.keys(links).length)throw Error('Chaque sonde doit avoir son propre lien.');
  await chrome.storage.local.set({medifroidReportLinks:links,medifroidEnabled:false});verifiedMedifroid=false;$('medifroidEnabled').checked=false;show('medifroidSignal','Liens enregistrés. Lancez un test.');
 }catch(e){show('medifroidSignal',e.message);}
};
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='session'&&(changes.medifroidMessage||changes.medifroidPreview))void medifroidSignal();});
void refreshMedifroid();void medifroidSignal();
