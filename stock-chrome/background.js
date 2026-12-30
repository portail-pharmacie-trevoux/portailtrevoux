// No supplier credentials, page contents, browsing history or cookies are
// uploaded. Only the exact CIP and an enumerated availability are returned.
import {inspectStock} from './inspection.js';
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
 if(!response.ok)throw Error(response.status===401?'Clé révoquée ou invalide':response.status===409?'Contrôle expiré':"Portail+ indisponible");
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
async function check(id,s,ean,deadline){
 const result=status=>({ean,status,checkedAt:new Date().toISOString()});
 try{
  const target=verifySupplier(id,s,ean);
  if(!await permitted(s))return result('error');
  let tab=await getStockTab(id);
  if(!tab){tab=await newStockTab(id,s);await pause(1500);}
  tab=await chrome.tabs.get(tab.id);
  // If the user is at an SSO/OTP screen, never redirect, inspect or fill it.
  if(!tab.url||!s.origins.includes(originOf(tab.url)))return result('authentication_required');
  await chrome.tabs.update(tab.id,{url:target});let clicked=false;
  const stop=Math.min(deadline,Date.now()+25000);
  while(Date.now()<stop){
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
  if(!task){await errorMsg(withinSchedule?'En attente du prochain contrôle.':'Hors horaires de veille.');return;}
  const deadline=Math.min(Date.parse(task.expiresAt)-5000,Date.now()+240000),results=[],blocked={};
  if(deadline<=Date.now())return;
  for(const ean of task.items){
   if(Date.now()>deadline||!await stillRunning(task))break;
   const observations={};
   for(const id of ids){
    if(!task.suppliers[id]||Date.now()>deadline||!await stillRunning(task))continue;
    if(blocked[id]){
     observations[id]={ean,status:blocked[id],checkedAt:new Date().toISOString()};continue;
    }
    const observation=await check(id,task.suppliers[id],ean,deadline);
    if(observation.status==='authentication_required')blocked[id]=observation.status;
    observations[id]=observation;
   }
   if(Object.keys(observations).length)results.push({ean,observations});
  }
  if(!await stillRunning(task)){await errorMsg('Veille en pause. Aucun résultat transmis.');return;}
  await call(config,'report',{id:task.id,results});
  await errorMsg('Contrôle terminé : '+new Date().toLocaleTimeString('fr-FR')+(Object.keys(blocked).length?' — vérifier les connexions grossistes.':''));
 }catch(e){await errorMsg('Veille interrompue : '+(e.message||'erreur de connexion'));}
 finally{busy=false;}
}
async function schedule(){
 await chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
 await chrome.alarms.create(alarm,{periodInMinutes:0.5});
 void tick();
}
chrome.alarms.onAlarm.addListener(a=>{if(a.name===alarm)void tick();});
chrome.runtime.onInstalled.addListener(()=>void schedule());
chrome.runtime.onStartup.addListener(()=>void schedule());
chrome.action.onClicked.addListener(()=>chrome.runtime.openOptionsPage());
chrome.runtime.onMessage.addListener((message,sender,send)=>{
 if(sender.id!==chrome.runtime.id||!sender.url?.startsWith(chrome.runtime.getURL('')))return;
 (async()=>{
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
