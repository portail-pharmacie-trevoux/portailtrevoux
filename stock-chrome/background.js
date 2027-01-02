// No supplier credentials, page contents, browsing history or cookies are
// uploaded. Only the exact CIP and an enumerated availability are returned.
import {inspectStock} from './inspection.js';
import {registerMedifroid,medifroidAction} from './medifroid-worker.js';
const ids=['ocp','cerp'],alarm='portail-stock-watch';
let busy=false;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const store=()=>chrome.storage.local.get(['portal','pairingKey','enabled']);
const state=()=>chrome.storage.session.get(['tabs','lastMessage']);
const errorMsg=message=>chrome.storage.session.set({lastMessage:message});
function originOf(raw){let u=new URL(raw);if(u.protocol!=='https:'||u.port||u.username||u.password||!u.hostname.includes('.'))throw Error('Adresse HTTPS invalide');return u.origin;}
async function call(config,path,body){
 if(!config.portal||!config.pairingKey)throw Error('Poste non associé');
 const u=originOf(config.portal)+'/api/stock-watch/worker/'+path;
 if(!await chrome.permissions.contains({origins:[originOf(config.portal)+'/*']}))throw Error('Autorisation Portail+ manquante');
 const response=await fetch(u,{method:'POST',headers:{Authorization:'Bearer '+config.pairingKey,'Content-Type':'application/json'},redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20000),...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(!response.ok)throw Error(response.status===401?'Clé révoquée ou invalide':response.status===409?'Contrôle expiré':response.status===400?'Résultat refusé (400)':"Portail+ indisponible ("+response.status+")");
 return response.json();
}
function verifySupplier(id,s,ean){
 if(!s||!Array.isArray(s.origins)||!/^\d{13}$/.test(ean)||typeof s.searchUrl!=='string')throw Error('Paramétrage invalide');
 const start=new URL(s.url),search=new URL(s.searchUrl.replace('{ean}',ean));
 if(!s.origins.includes(originOf(start.href))||!s.origins.includes(originOf(search.href))||start.search||start.hash||search.hash)throw Error('Adresse invalide');
 const expected=id==='ocp'?search.pathname==='/ocp-pharmacien/resultat-recherche/Produits/0/'+ean&&(!search.search||search.search==='?customVarsSiteSrc=2'):id==='cerp'&&search.pathname==='/ART415'&&search.search==='?rech='+ean;
 if(!expected)throw Error('Adresse de consultation invalide');
 return search.href;
}
async function permitted(s){return chrome.permissions.contains({origins:s.origins.map(x=>originOf(x)+'/*')});}
async function getStockTab(id){
 const {tabs={}}=await state();
 if(!tabs[id])return null;
 try{return await chrome.tabs.get(tabs[id]);}catch{return null;}
}
async function newStockTab(id,s,{active=false}={}){
 if(!await permitted(s))throw Error('Autorisation du grossiste manquante');
 const tab=await chrome.tabs.create({url:s.url,active});const {tabs={}}=await state();
 await chrome.storage.session.set({tabs:{...tabs,[id]:tab.id}});return tab;
}
function isSearchPage(actual,expected){
 try{const a=new URL(actual),b=new URL(expected);return a.origin===b.origin&&a.pathname===b.pathname&&(b.pathname!=='/ART415'||a.searchParams.get('rech')===b.searchParams.get('rech'));}catch{return false;}
}
async function check(id,s,ean,deadline,clock){
 const result=status=>({ean,status,checkedAt:new Date(clock()).toISOString()});
 try{
  const target=verifySupplier(id,s,ean);
  if(!await permitted(s))return result('error');
  let tab=await getStockTab(id);
  if(!tab){tab=await newStockTab(id,s);await pause(1500);}
  tab=await chrome.tabs.get(tab.id);
  // If the user is at an SSO/OTP screen, never redirect, inspect or fill it.
  if(!tab.url||!s.origins.includes(originOf(tab.url)))return result('authentication_required');
  await chrome.tabs.update(tab.id,{url:target});let clicked=false;
  const stop=Math.min(deadline,performance.now()+25000);
  while(performance.now()<stop){
   await pause(600);
   tab=await chrome.tabs.get(tab.id);
   if(tab.status==='loading')continue;
   if(!tab.url||!s.origins.includes(originOf(tab.url)))return result('authentication_required');
   if(!isSearchPage(tab.url,target))return result('authentication_required');
   const [r]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:inspectStock,args:[id,ean,!clicked]});
   const kind=r?.result?.kind;
   if(kind==='clicked'){clicked=true;continue;}
   if(kind==='available'||kind==='unavailable')return result(kind);
  }
  return result('error');
 }catch{return result('error');}
}
const dashboardOpen=async()=>!!(await chrome.runtime.getContexts({contextTypes:['TAB'],documentUrls:[chrome.runtime.getURL('index.html')]})).length;
async function stillRunning(task){
 const config=await store();return config.enabled&&(!task.requiresDashboard||await dashboardOpen());
}
async function tick(){
 if(busy)return;
 busy=true;
 try{
  const config=await store();if(!config.enabled||!config.portal||!config.pairingKey)return;
  const {task,withinSchedule,schedule}=await call(config,'tasks',{dashboardOpen:await dashboardOpen()});
  await chrome.storage.session.set({schedule});
  if(!task){
   const {lastMessage}=await state();
   if(!withinSchedule)await errorMsg('Hors horaires de veille.');
   else if(!lastMessage||lastMessage==='Hors horaires de veille.')await errorMsg('En attente du prochain contrôle.');
   else if(lastMessage.startsWith('Contrôle en cours'))await errorMsg('Cycle précédent interrompu — en attente du prochain contrôle.');
   return;
  }
  // Use the server's clock plus elapsed monotonic time; a Windows clock offset
  // must not invalidate all observations. Old servers still accept the legacy batch.
  const start=performance.now(),serverStamp=Date.parse(task.serverTime),clock=()=>Number.isFinite(serverStamp)?serverStamp+performance.now()-start:Date.now();
  const remaining=Date.parse(task.expiresAt)-clock();
  const deadline=start+Math.min(240000,remaining-25000),results=[],blocked={};
  const streaming=task.reportMode==='partial-v1';
  let done=0,failed=0,lastError='';
  if(deadline<=start){await errorMsg('Créneau trop court — en attente du prochain contrôle.');return;}
  await errorMsg('Contrôle en cours : 0 / '+task.items.length+' produit(s).');
  for(const ean of task.items){
   if(performance.now()>deadline||!await stillRunning(task))break;
   const observations={};
   for(const id of ids){
    if(!task.suppliers[id]||performance.now()>deadline||!await stillRunning(task))continue;
    if(blocked[id]){
     observations[id]={ean,status:blocked[id],checkedAt:new Date(clock()).toISOString()};continue;
    }
    const observation=await check(id,task.suppliers[id],ean,deadline,clock);
    if(observation.status==='authentication_required')blocked[id]=observation.status;
    // Never submit an observation stamped outside the authorized lease.
    if(Date.parse(observation.checkedAt)<=Date.parse(task.expiresAt))observations[id]=observation;
   }
   if(!await stillRunning(task))break;
   if(Object.keys(observations).length){
    const row={ean,observations};
    if(streaming){
     try{
      const report=await call(config,'report',{id:task.id,partial:true,results:[row]});
      done+=report.processed||0;failed+=report.failed||0;
      if(report.failed)lastError='Enregistrement refusé pour un produit';
     }catch(e){failed++;lastError=e.message||'Transmission impossible';}
    }else results.push(row);
   }
   await errorMsg('Contrôle en cours : '+(streaming?done:results.length)+' / '+task.items.length+' produit(s)'+(failed?' — '+failed+' en échec.':'.'));
  }
  if(!await stillRunning(task)){await errorMsg('Veille en pause.'+(done?' '+done+' résultat(s) déjà transmis.':''));return;}
  try{
   const report=await call(config,'report',{id:task.id,results:streaming?[]:results});
   if(!streaming){done=report.processed||0;failed=report.failed||0;}
   await errorMsg('Contrôle terminé : '+new Date().toLocaleTimeString('fr-FR')+' — '+done+' / '+task.items.length+' produit(s) transmis'+(failed?' ; '+failed+' échec(s)'+(lastError?' ('+lastError+')':''):'')+(Object.keys(blocked).length?' — vérifier les connexions grossistes.':'.'));
  }catch(e){await errorMsg('Cycle interrompu : '+done+' / '+task.items.length+' produit(s) déjà transmis — '+(e.message||'erreur de connexion'));}
 }catch(e){await errorMsg('Veille interrompue : '+(e.message||'erreur de connexion'));}
 finally{busy=false;}
}
async function schedule(){
 await chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
 await chrome.alarms.create(alarm,{periodInMinutes:0.5});
 void tick();
}
registerMedifroid();
chrome.alarms.onAlarm.addListener(a=>{if(a.name===alarm)void tick();});
chrome.runtime.onInstalled.addListener(()=>void schedule());
chrome.runtime.onStartup.addListener(()=>void schedule());
chrome.action.onClicked.addListener(()=>chrome.runtime.openOptionsPage());
chrome.runtime.onMessage.addListener((message,sender,send)=>{
 if(sender.id!==chrome.runtime.id||!sender.url?.startsWith(chrome.runtime.getURL('')))return;
 (async()=>{
  if(message.action?.startsWith('medifroid-'))return medifroidAction(message.action);
  if(message.action==='setup')return call(await store(),'setup');
  if(message.action==='open'){
   const config=await store(),{suppliers}=await call(config,'setup');
   const id=message.id;if(!ids.includes(id)||!suppliers[id])throw Error('Grossiste non configuré dans Portail+');
   const current=await getStockTab(id);if(current){await chrome.tabs.update(current.id,{active:true});return {ok:true};}
   await newStockTab(id,suppliers[id],{active:true});return {ok:true};
  }
  if(message.action==='resetTab'){
   const {tabs={}}=await state();delete tabs[message.id];await chrome.storage.session.set({tabs});return {ok:true};
  }
  if(message.action==='start'){await schedule();return {ok:true};}
  if(message.action==='pause'){await chrome.storage.local.set({enabled:false});return {ok:true};}
  throw Error('Action inconnue');
 })().then(send,e=>send({error:e.message||'Connexion impossible'}));return true;
});

