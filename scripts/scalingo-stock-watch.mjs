// Scalingo-only watch list and administrator vault. No supplier login URLs,
// account references or passwords are embedded in the repository.
import express from 'express';
import {registerScalingoWwwRedirect} from './scalingo-www-redirect.mjs';
import {canAccess,canModify,digest,encrypt,decrypt} from '../security.mjs';
import {validStockEan,stockAlertMessage} from './scalingo-stock-alerts.mjs';
import {claimStockTasks,pairStockWorker,readWorkerStatus,reportStockTasks,revokeStockWorker,setStockWorkerMode,workerBearer} from './scalingo-stock-worker.mjs';
import {authorizeMedifroid,planMedifroidHistory,previewMedifroidHistory,importMedifroidHistory,medifroidHistoryFailure} from './scalingo-medifroid-watch.mjs';
import {readStockAutomation,saveStockAutomation,validateStockAutomation,stockVariables} from './scalingo-stock-automation.mjs';

export const stockUniverse='STOCKS EN TENSION'; // stable existing permission key
export const watchIntervalMinutes=10;
const prefix='stock-watch:ean:';
const vaultPrefix='stock-watch:credentials:';
const names=Object.freeze({ocp:'OCP',cerp:'CERP Astera'});
const fail=(status,message)=>Object.assign(Error(message),{status});
export const validEan=validStockEan;
function provider(id){if(!Object.hasOwn(names,id))throw fail(404,'Grossiste inconnu.');return id;}
export function normalizeSupplierUrl(value){
 if(typeof value!=='string'||value.trim().length>500)throw fail(400,'Adresse du grossiste invalide.');
 let url;try{url=new URL(value.trim());}catch{throw fail(400,'Adresse du grossiste invalide.');}
 // Only the paired Chrome extension opens supplier pages; Scalingo never fetches these URLs.
 if(url.protocol!=='https:'||url.port||url.username||url.password||url.search||url.hash||!url.hostname.includes('.')||/^[\d.]+$/.test(url.hostname)||url.hostname.endsWith('.local')||url.hostname.endsWith('.internal'))throw fail(400,'Utilisez une adresse HTTPS professionnelle sans identifiants ni paramètres secrets.');
 return url.href;
}
function vaultSecret(config,id){
 if(typeof config.secret!=='string'||config.secret.length<32)throw new Error('Supplier vault is unavailable');
 return 'stock-watch:credentials:v1:'+id+':'+config.secret;
}
async function readVault(db,config,id,{lock=false}={}){
 const row=(await db.query('SELECT value FROM settings WHERE key=$1'+(lock?' FOR UPDATE':''),[vaultPrefix+provider(id)])).rows[0];
 return row?.value?decrypt(row.value,vaultSecret(config,id)):null;
}
// The exact read-only search page used during the manual tests; the supplier
// addresses themselves are entered in Administration, never in source control.
export function normalizeSearchTemplate(id,value){
 if(value==null||value==='')return '';
 if(typeof value!=='string'||value.length>500||value.split('{ean}').length!==2)throw fail(400,'L’adresse de recherche doit contenir exactement une fois {ean}.');
 let u;try{u=new URL(value.replace('{ean}','1234567890128'));}catch{throw fail(400,'Adresse de recherche invalide.');}
 normalizeSupplierUrl(u.origin);
 if(u.username||u.password||u.hash)throw fail(400,'Adresse de recherche invalide.');
 const valid=id==='ocp'?u.pathname==='/ocp-pharmacien/resultat-recherche/Produits/0/1234567890128'&&(!u.search||u.search==='?customVarsSiteSrc=2'):
  id==='cerp'&&u.pathname==='/ART415'&&u.search==='?rech=1234567890128';
 if(!valid)throw fail(400,'Utilisez l’adresse de recherche en consultation du grossiste, avec {ean} à la place du code.');
 return value.trim();
}
function publicVault(id,value){
 return {label:names[id],url:value?.url||'',searchUrl:value?.searchUrl||'',usernameConfigured:!!value?.username,passwordConfigured:!!value?.password,status:'not_connected'};
}
function validateVaultInput(id,body,previous){
 if(!body||Object.keys(body).some(k=>!['url','username','password','searchUrl'].includes(k)))throw fail(400,'Champs de connexion invalides.');
 const url=normalizeSupplierUrl(body.url),searchUrl=normalizeSearchTemplate(id,body.searchUrl??previous?.searchUrl??'');
 if(typeof body.username!=='string'||body.username.length>250||typeof body.password!=='string'||body.password.length>1000)throw fail(400,'Identifiant ou mot de passe invalide.');
 if(previous?.username&&previous.url!==url&&(!body.username.trim()||!body.password))throw fail(400,'Pour modifier l’adresse, saisissez à nouveau l’identifiant et le mot de passe.');
 const username=body.username.trim()||previous?.username||'',password=body.password||previous?.password||'';
 if(!!username!==!!password)throw fail(400,'Renseignez les deux champs ou laissez-les vides : la connexion sera effectuée dans Chrome.');
 return {url,searchUrl,username,password};
}
export function registerScalingoStockWatch(gate,db,config){
 const router=express.Router();
 router.use((req,res,next)=>{res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});next();});
 const read=async(req,res,next)=>{
  const raw=req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith('trevoux_session='))?.slice(16);
  if(!raw||!/^[\w-]{43}$/.test(raw))throw fail(401,'Connectez-vous pour continuer.');
  const user=(await db.query('SELECT s.csrf,u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=$1 AND s.expires_at>now() AND u.active=TRUE',[digest(raw)])).rows[0];
  if(!user||!user.active||(config.allowsPortalUser&&!config.allowsPortalUser(user)))throw fail(401,'Connectez-vous pour continuer.');
  if(user.must_change||!canAccess(user,stockUniverse))throw fail(403,'Accès refusé.');
  if(!['GET','HEAD'].includes(req.method)&&(!new Set([config.origin,...(config.allowedOrigins||[])]).has(req.get('origin'))||!user.csrf||req.get('x-csrf-token')!==user.csrf))throw fail(403,'Session à actualiser.');
  req.stockUser=user;next();
 };
 const edit=(req,res,next)=>canModify(req.stockUser,stockUniverse)?next():next(fail(403,'Cet univers est en consultation seule.'));
 const admin=(req,res,next)=>req.stockUser.role==='admin'?next():next(fail(403,'Accès réservé à l’administrateur.'));
 const json=express.json({limit:'16kb'});
 const getSuppliers=async(conn)=>Object.fromEntries((await Promise.all(Object.keys(names).map(async id=>{
  const value=await readVault(conn,config,id);
  if(!value?.url||!value.searchUrl)return null;
  const url=normalizeSupplierUrl(value.url),searchUrl=normalizeSearchTemplate(id,value.searchUrl);
  return [id,{url,searchUrl,origins:[...new Set([new URL(url).origin,new URL(searchUrl.replace('{ean}','1234567890128')).origin])]}];
 }))).filter(Boolean));
 // A paired, revocable key grants ONLY the watch-list tasks and stock results.
 // The existing employee cookie + CSRF protection applies to all admin routes.
 router.post('/worker/setup',async(req,res)=>res.json(await claimStockTasks(db,workerBearer(req),{getSuppliers,setup:true})));
 router.post('/worker/tasks',json,async(req,res)=>res.json(await claimStockTasks(db,workerBearer(req),{getSuppliers,dashboardOpen:req.body?.dashboardOpen===true})));
 router.post('/worker/report',express.json({limit:'256kb'}),async(req,res)=>res.json(await reportStockTasks(db,workerBearer(req),req.body,{getSuppliers,allowRecipient:config.allowsPortalUser||((u)=>u.active===true&&u.email!=='admin-test@portailplus.invalid'&&['admin','employee'].includes(u.role))})));
 const medifroidUploadAuth=async(req,res,next)=>{
  await authorizeMedifroid(db,workerBearer(req));
  if(!req.is('application/json'))throw fail(415,'Rapport JSON attendu.');
  next();
 };
 router.post('/worker/medifroid/plan',json,async(req,res)=>res.json(await planMedifroidHistory(db,workerBearer(req),req.body)));
 router.post('/worker/medifroid/preview',medifroidUploadAuth,express.json({limit:'9mb'}),async(req,res)=>res.json(await previewMedifroidHistory(db,workerBearer(req),req.body)));
 router.post('/worker/medifroid/history',medifroidUploadAuth,express.json({limit:'9mb'}),async(req,res)=>res.json(await importMedifroidHistory(db,workerBearer(req),req.body)));
 router.post('/worker/medifroid/failure',json,async(req,res)=>res.json(await medifroidHistoryFailure(db,workerBearer(req),req.body)));

 router.use(read);
 const monitoring=async()=>{const configuredSuppliers=await getSuppliers(db);const worker=await readWorkerStatus(db,new Date(),{configuredSuppliers});const configured=Object.keys(configuredSuppliers).length;return {...worker,configured,monitoringActive:worker.online&&worker.withinSchedule&&configured>0};};
 const list=async()=>{
  const {rows}=await db.query('SELECT key,value FROM settings WHERE left(key,$1)=$2 ORDER BY key',[prefix.length,prefix]);
  return rows.map(({key,value})=>{
   const ean=key.slice(prefix.length),item=JSON.parse(value);
   const stock=id=>({status:item.stockObservations?.[id]?.status||'not_checked',checkedAt:item.stockObservations?.[id]?.checkedAt||null});
   return {ean,label:item.label||'',addedAt:item.addedAt,ocp:stock('ocp'),cerp:stock('cerp')};
  });
 };
 const readConfig=async()=>Object.fromEntries(await Promise.all(Object.keys(names).map(async id=>[id,publicVault(id,await readVault(db,config,id))])));
 router.get('/',async(req,res)=>{const m=await monitoring();res.json({items:await list(),intervalMinutes:watchIntervalMinutes,monitoringActive:m.monitoringActive,workerOnline:m.online,withinSchedule:m.withinSchedule,schedule:m.schedule,lastCompletedAt:m.lastCompletedAt,lastSeenAt:m.lastSeenAt,lastReportAt:m.lastReportAt,lastCycle:m.lastCycle,supplierChecks:m.suppliers,canEdit:canModify(req.stockUser,stockUniverse)});});
 router.post('/items',edit,json,async(req,res)=>{
  const ean=typeof req.body?.ean==='string'?req.body.ean.trim():'',label=typeof req.body?.label==='string'?req.body.label.trim():'';
  if(!validEan(ean))throw fail(400,'Saisissez un code EAN/CIP à 13 chiffres avec une clé de contrôle valide.');
  if(label.length>150)throw fail(400,'Le nom doit contenir au maximum 150 caractères.');
  const value=JSON.stringify({label,addedAt:new Date().toISOString()});
  const result=await db.query('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING RETURNING key',[prefix+ean,value]);
  if(!result.rows.length)throw fail(409,'Ce produit est déjà suivi.');
  res.status(201).json({ok:true});
 });
 router.delete('/items/:ean',edit,async(req,res)=>{
  if(!validEan(req.params.ean))throw fail(400,'Code EAN invalide.');
  const result=await db.query('DELETE FROM settings WHERE key=$1 RETURNING key',[prefix+req.params.ean]);
  if(!result.rows.length)throw fail(404,'Ce produit ne figure plus dans la liste.');
  res.json({ok:true});
 });
 router.get('/admin',admin,async(req,res)=>{const worker=await monitoring();res.json({suppliers:await readConfig(),intervalMinutes:watchIntervalMinutes,monitoringActive:worker.monitoringActive,worker});});
 router.post('/admin/worker',admin,async(req,res)=>res.json(await pairStockWorker(db)));
 router.patch('/admin/worker',admin,json,async(req,res)=>res.json(await setStockWorkerMode(db,req.body?.mode)));
 router.delete('/admin/worker',admin,async(req,res)=>res.json(await revokeStockWorker(db)));
 router.put('/admin/:id',admin,json,async(req,res)=>{
  const id=provider(req.params.id),key=vaultPrefix+id,client=await db.connect();
  try{
   await client.query('BEGIN');
   await client.query('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING',[key,'']);
   const saved=validateVaultInput(id,req.body,await readVault(client,config,id,{lock:true}));
   await client.query('UPDATE settings SET value=$2 WHERE key=$1',[key,encrypt(saved,vaultSecret(config,id))]);
   await client.query('COMMIT');
   res.json(publicVault(id,saved));
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
 });
 router.delete('/admin/:id',admin,async(req,res)=>{
  await db.query('DELETE FROM settings WHERE key=$1',[vaultPrefix+provider(req.params.id)]);
  res.json({ok:true});
 });
 router.get('/automation',admin,async(req,res)=>res.json({job:await readStockAutomation(db),variables:stockVariables,monitoringActive:(await monitoring()).monitoringActive,intervalMinutes:watchIntervalMinutes}));
 router.put('/automation',admin,json,async(req,res)=>res.json(await saveStockAutomation(db,req.body)));
 router.patch('/automation/status',admin,json,async(req,res)=>res.json(await saveStockAutomation(db,req.body,{statusOnly:true})));
 router.post('/automation/preview',admin,json,(req,res)=>{
  const automation=validateStockAutomation(req.body);
  const message=stockAlertMessage('1234567890128','Produit fictif',[{supplier:'ocp',checkedAt:new Date().toISOString()}],automation);
  res.json({text:'Aperçu (exemple fictif, aucun envoi)\n\n'+message.text});
 });
 // This extension may be appended after the existing production middleware.
 // Never disclose decryption errors, credentials, query details or request bodies.
 router.use((error,req,res,next)=>{const status=Number.isInteger(error.status)&&error.status>=400&&error.status<500?error.status:500;res.status(status).json({error:status===500?'Le module est momentanément indisponible.':status===400&&error.type==='entity.parse.failed'?'Demande invalide.':error.message});});
 gate.use('/api/stock-watch',router);
}

// Only this narrowly scoped router precedes the normal app origin guard.
// Its worker endpoints require a revocable bearer key; every other endpoint
// continues to require the existing active employee session, rights and CSRF.
export function mountScalingoStockWatch(app,db,config,{isPaused=()=>false}={}){
 const gate=express();gate.disable('x-powered-by');
 registerScalingoWwwRedirect(gate);
 gate.use('/api/stock-watch',(req,res,next)=>isPaused()?res.status(503).set('Retry-After','300').json({error:'Portail temporairement en maintenance.'}):next());
 registerScalingoStockWatch(gate,db,config);
 gate.use(app);return gate;
}

