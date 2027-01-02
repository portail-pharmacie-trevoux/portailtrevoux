import {reportLinks,operateReport,normalizeReportUrl,matchesDownload} from './medifroid-report.js';
import {usableFolder} from './medifroid-folder.js';
const origin='https://data.medifroid.com',url=origin+'/measurements/rf/?Status=active',alarm='portail-medifroid-watch';
const ids=['2103A0BF','2103A0E6','2103A10F','2103A140'];
let busy=false,job=null,listenerInstalled=false;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const cfg=()=>chrome.storage.local.get(['medifroidPortal','medifroidKey','medifroidEnabled','medifroidReportLinks']);
const permission=()=>chrome.permissions.contains({origins:[origin+'/*'],permissions:['downloads']});
const page=value=>{try{const u=new URL(value);return u.origin===origin&&u.pathname==='/measurements/rf/'&&u.searchParams.get('Status')==='active';}catch{return false;}};
const signal=(message,preview=[])=>chrome.storage.session.set({medifroidMessage:message,medifroidPreview:preview});
function installDownloadsListener(){
 if(listenerInstalled||!chrome.downloads?.onDeterminingFilename)return;
 chrome.downloads.onDeterminingFilename.addListener((item,suggest)=>{
  if(matchesDownload(item,job)){job.downloadId=item.id;suggest({filename:'PortailPlusMedifroid/'+job.filename,conflictAction:'uniquify'});}
  else suggest(); // all other downloads are untouched
 });listenerInstalled=true;
}
async function open(active=true){
 if(!await chrome.permissions.contains({origins:[origin+'/*']}))throw Error('Autorisation Médifroid manquante.');
 const {medifroidTab}=await chrome.storage.session.get('medifroidTab');
 if(medifroidTab)try{const tab=await chrome.tabs.get(medifroidTab);if(active)await chrome.tabs.update(tab.id,{active:true});return tab;}catch{}
 const tab=await chrome.tabs.create({url,active});await chrome.storage.session.set({medifroidTab:tab.id});return tab;
}
async function ready(tabId,check){
 for(let i=0;i<40;i++){const t=await chrome.tabs.get(tabId);if(t.status==='complete'){if(!check(t.url))throw Error('Connexion Médifroid nécessaire ou page inattendue.');return t;}await pause(500);}
 throw Error('Chargement Médifroid trop long.');
}
async function links(config){
 const tab=await open(false);await ready(tab.id,page);await chrome.tabs.reload(tab.id);await pause(1500);await ready(tab.id,page);
 let found={};
 for(let i=0;i<8;i++){const [r]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:reportLinks});found=r?.result||{};if(ids.every(id=>found[id]||config.medifroidReportLinks?.[id]))break;await pause(700);}
 return Object.fromEntries(ids.map(id=>[id,normalizeReportUrl(found[id]||config.medifroidReportLinks?.[id])]));
}
async function api(config,path,body){
 const u=new URL(config.medifroidPortal);if(u.protocol!=='https:'||u.port||u.username||u.password||!await chrome.permissions.contains({origins:[u.origin+'/*']}))throw Error('Autorisation Portail+ manquante.');
 const response=await fetch(u.origin+'/api/stock-watch/worker/medifroid/'+path,{method:'POST',headers:{Authorization:'Bearer '+config.medifroidKey,'Content-Type':'application/json'},redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(25000),body:JSON.stringify(body)});
 let result;try{result=await response.json();}catch{}
 if(!response.ok)throw Error(response.status===401?'Clé Médifroid invalide ou révoquée.':result?.error||'Portail+ : transmission refusée ('+response.status+').');
 return result;
}
const encode=bytes=>{let s='';for(let i=0;i<bytes.length;i+=16000)s+=String.fromCharCode(...bytes.subarray(i,i+16000));return btoa(s);};
async function retrieve(id,period,reportUrl,folder){
 if(!reportUrl)throw Error('Lien de rapport non reconnu : renseignez le lien de la sonde.');
 const tab=await chrome.tabs.create({url:reportUrl,active:false});
 try{
  await ready(tab.id,v=>{const normalized=normalizeReportUrl(v);return !!normalized&&new URL(normalized).searchParams.get('id')===new URL(reportUrl).searchParams.get('id');});await pause(1000);
  job={id,url:reportUrl,filename:'veille-'+id+'-'+crypto.randomUUID()+'.xlsx'};
  const [action]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:operateReport,args:[id,period]});if(!action?.result?.ok)throw Error('Le téléchargement XLSX n’a pas pu être lancé.');
  const deadline=Date.now()+45000;
  while(Date.now()<deadline){
   if(job.downloadId!==undefined){
    const [item]=await chrome.downloads.search({id:job.downloadId});
    if(item?.state==='interrupted')throw Error('Téléchargement Médifroid interrompu.');
    if(item?.state==='complete'){
     if(String(item.filename).split(/[\\/]/).at(-1)!==job.filename)throw Error('Le fichier est hors du dossier réservé ou son nom a changé.');
     const handle=await folder.getFileHandle(job.filename),file=await handle.getFile();
     if(!file.size||file.size>6*1024*1024)throw Error('Taille du rapport Médifroid non prise en charge.');
     const bytes=new Uint8Array(await file.arrayBuffer());if(bytes[0]!==80||bytes[1]!==75)throw Error('Le rapport téléchargé n’est pas un XLSX.');
     return {fileData:encode(bytes),downloadId:job.downloadId};
    }
   }await pause(700);
  }throw Error('Téléchargement non reconnu : vérifier le dialogue de téléchargement et le dossier réservé.');
 }finally{job=null;try{await chrome.tabs.remove(tab.id);}catch{}}
}
async function run({preview=false,startup=false}={}){
 if(busy)throw Error('Contrôle Médifroid déjà en cours.');busy=true;
 const lines=[],results=[];
 try{
  const c=await cfg();
  if(!c.medifroidKey||!c.medifroidPortal||!preview&&!c.medifroidEnabled)return {status:'disabled',readings:[]};
  if(!await permission())throw Error('Autorisez Médifroid et les téléchargements dans la section Températures.');
  installDownloadsListener();const folder=await usableFolder(),reportURLs=await links(c);
  const plan=preview?{sensors:ids.map(id=>({id,period:'24h'}))}:await api(c,'plan',{startup});
  for(const row of plan.sensors){
   const {id,period}=row;if(!ids.includes(id)||!['24h','7d','30d'].includes(period))continue;
   if(!preview){const latest=await cfg();if(!latest.medifroidEnabled||latest.medifroidKey!==c.medifroidKey||latest.medifroidPortal!==c.medifroidPortal)break;}
   try{
    await signal((preview?'Test sans enregistrement':'Récupération historique')+' : '+id+' ('+period+')…',results);
    const file=await retrieve(id,period,reportURLs[id],folder);
    if(!preview){const latest=await cfg();if(!latest.medifroidEnabled||latest.medifroidKey!==c.medifroidKey||latest.medifroidPortal!==c.medifroidPortal)break;}
    const r=await api(c,preview?'preview':'history',{id,period,fileData:file.fileData});
    if(r.id!==id)throw Error('Sonde inattendue.');
    if(r.last&&r.value!==null)results.push({id,value:r.value,recordedAt:r.last,count:r.count,archived:r.archived,conflicts:r.conflicts||0,ambiguous:r.ambiguous||0});
    lines.push(id+' : '+r.count+' mesures, '+r.archived+' archives'+(preview?'':', '+r.added+' ajoutées, '+r.ignored+' déjà présentes')+(r.conflicts?' — '+r.conflicts+' conflits': '')+(r.ambiguous?' — '+r.ambiguous+' dates ambiguës ignorées':'')+(row.longGap?' — arrêt > 30 jours, vérifier les périodes plus anciennes.':''));
    // Only the precise temporary report created by this cycle may be removed.
    if(!r.conflicts&&!r.ambiguous)try{await chrome.downloads.removeFile(file.downloadId);await chrome.downloads.erase({id:file.downloadId});}catch{}
   }catch(e){lines.push(id+' : '+e.message);if(!preview)try{await api(c,'failure',{id,status:/connexion/i.test(e.message)?'authentication_required':'unreadable'});}catch{}}
  }
  await signal(lines.join('\n')||'Aucune mesure récupérée.',results);
  return {status:results.length===4?'ok':results.length?'partial':'unreadable',readings:results,detail:lines.join('\n')};
 }catch(e){await signal(e.message||'Récupération Médifroid impossible.',results);return {status:'unreadable',readings:results,detail:e.message};}finally{busy=false;}
}
export async function medifroidTick(){if(!busy)await run();}
export function registerMedifroid(){
 installDownloadsListener();
 chrome.permissions?.onAdded?.addListener(installDownloadsListener);
 chrome.alarms.onAlarm.addListener(a=>{if(a.name===alarm)void medifroidTick();});
 const start=()=>{void ensureMedifroidAlarm(true);};
 chrome.runtime.onInstalled.addListener(start);chrome.runtime.onStartup.addListener(start);
}
export async function ensureMedifroidAlarm(startup=false){await chrome.alarms.create(alarm,{periodInMinutes:10});if(!busy)void run({startup});}
export async function medifroidAction(action){
 if(action==='medifroid-open'){await open();return {ok:true};}
 if(action==='medifroid-preview')return run({preview:true});
 if(action==='medifroid-start'){await ensureMedifroidAlarm(true);return {ok:true};}
 throw Error('Action Médifroid inconnue.');
}
