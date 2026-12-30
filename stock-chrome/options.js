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
