// One Scalingo scheduler, one source of truth: the administrator's message automation catalog.
import {runMessageAutomations} from '../message-automation-engine.mjs';
import {ensureMessageAutomations} from '../message-automation-defaults.mjs';
import {archiveExpiredNews} from '../news.mjs';
const runtimeKey='scalingo_automations_started_at';
export async function readAutomationRuntime(db){
 const row=(await db.query('SELECT value FROM settings WHERE key=$1',[runtimeKey])).rows[0];
 const startedAt=row?.value||null;
 return {enabled:!!startedAt&&Number.isFinite(Date.parse(startedAt)),startedAt};
}
export async function prepareAutomationCatalog(client,now=new Date()){
 // Existing edits, suspended/deleted jobs and run history remain untouched.
 await ensureMessageAutomations(client,{excludeKinds:['orders']});
 // A new monthly email starts suspended until the administrator has chosen recipients.
 await client.query("INSERT INTO message_automations(id,kind,name,config,enabled) VALUES($1,$2,$3,$4::jsonb,FALSE) ON CONFLICT(id) DO NOTHING",['builtin-market-watch','market-watch','Veille marché & réseaux sociaux — e-mail',JSON.stringify({frequency:'monthly',startDate:'2027-01-05',time:'08:00',monthEnd:false,text:'Bonjour, voici la veille marché et réseaux sociaux de {mois}, avec des pistes de travail pour les rayons compléments et parapharmacie.',priority:'normal',canArchive:true,audience:{mode:'default',userIds:[],serviceIds:[]}})]);
 await client.query(`WITH retired AS (
  UPDATE message_automations SET enabled=FALSE,revision=revision+1,updated_at=now()
  WHERE kind='orders' AND enabled=TRUE AND deleted_at IS NULL RETURNING id
 ) INSERT INTO message_automation_changes(automation_id,action,after_value)
 SELECT id,'retire',jsonb_build_object('enabled',FALSE,'reason','Scalingo: rappels commandes supprimés') FROM retired`);
 // Explicit activation requested for the next deployment. An administrator's
 // later pause (empty value) must never be overridden on restart.
 await client.query('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING',[runtimeKey,now.toISOString()]);
}
export async function setAutomationRuntime(db,enabled,now=new Date()){
 const client=await db.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(20261028,1)');
  const previous=await readAutomationRuntime(client);
  if(previous.enabled!==enabled||!previous.startedAt&&enabled){
   await client.query('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[runtimeKey,enabled?now.toISOString():'']);
  }else if(!enabled){
   await client.query('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING',[runtimeKey,'']);
  }
  await client.query('COMMIT');
  return await readAutomationRuntime(db);
 }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}
}
export function createProductionJobController({db,secret,allowRecipient,mailer,marketWatchReader,enabled=false,approvalReference='',isPaused=async()=>true,prepare=prepareAutomationCatalog,execute=runMessageAutomations,archive=archiveExpiredNews}){
 let prepared=false;
 return {async tick(now=new Date()){
  if(enabled!==true||approvalReference.trim().length<8)throw Error('PRODUCTION_JOBS_NOT_APPROVED');
  if(await isPaused())throw Error('PRODUCTION_JOBS_PAUSED');
  const client=await db.connect();let locked=false,discard=false;
  try{
   locked=(await client.query('SELECT pg_try_advisory_lock(20261028,1) AS acquired')).rows[0]?.acquired===true;
   if(!locked)return {ran:false,reason:'busy'};
   if(await isPaused())throw Error('PRODUCTION_JOBS_PAUSED');
   if(!prepared){
    await client.query('BEGIN');
    try{await prepare(client,now);await client.query('COMMIT');prepared=true;}
    catch(error){await client.query('ROLLBACK');throw error;}
   }
   const runtime=await readAutomationRuntime(client);
   if(!runtime.enabled)return {ran:false,reason:'paused'};
   // Do not invoke the old standalone reminders, which would duplicate the catalog.
   // The activation timestamp prevents replay of past occurrences; each run is transactional.
   await execute(db,secret,now,{excludeOrders:true,notBefore:runtime.startedAt,allowRecipient,usePromotionAssignments:true,...(marketWatchReader?{marketWatchReader,mailer}:{})});
   await archive(db);
   await client.query("INSERT INTO settings(key,value) VALUES('scalingo_automations_last_check',$1) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value",[now.toISOString()]);
   return {ran:true,automaticResume:false};
  }finally{
   try{if(locked)await client.query('SELECT pg_advisory_unlock(20261028,1)');}
   catch(error){discard=true;throw error;}
   finally{client.release(discard);}
  }
 }};
}
export function startScalingoAutomationScheduler({db,secret,allowRecipient,mailer,marketWatchReader,isPaused,intervalMs=15*60*1000}){
 const controller=createProductionJobController({db,secret,allowRecipient,mailer,marketWatchReader,enabled:true,approvalReference:'2026-12-30-user-approved',isPaused});
 let current=null,stopped=false;
 const tick=()=>{if(stopped||current)return current;current=controller.tick().catch(error=>{if(error.message!=='PRODUCTION_JOBS_PAUSED')console.error('Automatisations Scalingo : vérification nécessaire',error.code||error.name);}).finally(()=>{current=null;});return current;};
 const timer=setInterval(tick,intervalMs);timer.unref?.();void tick();
 return {tick,async stop(){stopped=true;clearInterval(timer);await current;}};
}
