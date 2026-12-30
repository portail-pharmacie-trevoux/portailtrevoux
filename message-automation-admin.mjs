import {readAutomationRuntime,setAutomationRuntime} from './scripts/scalingo-production-jobs.mjs';
import {randomUUID} from 'node:crypto';
import {validateAutomation,automationOccurrence,automationContext,renderAutomationText,templateVariables,parisWall} from './message-automation-model.mjs';
export function registerMessageAutomationAdmin({app,db,auth,ready,admin,csrf,fail,scalingoRuntime=false,allowRecipient}){
 const read=[auth,ready,admin],write=[...read,csrf];
 app.get('/api/news/automations',...read,async(req,res)=>{
  const [jobs,people,services,history,runtime]=await Promise.all([
   db.query('SELECT id,kind,name,enabled,config,revision,activation_at,updated_at FROM message_automations WHERE deleted_at IS NULL'+(scalingoRuntime?" AND kind<>'orders'":'')+' ORDER BY created_at,id'),
   db.query(allowRecipient?'SELECT id,name,email,role,active,directory_key,first_name,last_name FROM users WHERE active=TRUE ORDER BY last_name,first_name,id':'SELECT id,name FROM users WHERE active=TRUE ORDER BY last_name,first_name,id'),
   db.query('SELECT s.id,s.service,s.collaborator_id,u.name AS collaborator_name,u.active FROM quality_services s LEFT JOIN users u ON u.id=s.collaborator_id ORDER BY lower(s.service),s.id'),
   db.query('SELECT r.automation_id,r.occurrence,r.status,r.recipient_count,r.message_count,r.error,r.completed_at FROM message_automation_runs r JOIN message_automations a ON a.id=r.automation_id WHERE a.deleted_at IS NULL'+(scalingoRuntime?" AND a.kind<>'orders'":'')+' ORDER BY r.completed_at DESC,r.id DESC LIMIT 200'),
   scalingoRuntime?Promise.all([readAutomationRuntime(db),db.query("SELECT value FROM settings WHERE key='scalingo_automations_last_check'")]).then(([state,last])=>({...state,lastCheck:last.rows[0]?.value||null})):Promise.resolve(null)
  ]);
  const visiblePeople=people.rows.filter(p=>!allowRecipient||allowRecipient(p)).map(({id,name})=>({id,name})),visibleIds=new Set(visiblePeople.map(p=>p.id));
  const now=new Date();res.set('Cache-Control','no-store').json({jobs:jobs.rows.map(j=>({...j,next:j.enabled&&(!runtime||runtime.enabled)?automationOccurrence(j.config,now,true,history.rows.filter(r=>r.automation_id===j.id&&r.status!=='failed').map(r=>r.occurrence instanceof Date?r.occurrence.toISOString().slice(0,10):String(r.occurrence).slice(0,10)))?.wall||null:null})),people:visiblePeople,services:services.rows.map(s=>allowRecipient&&!visibleIds.has(s.collaborator_id)?{...s,collaborator_name:null,active:false}:s),history:history.rows,variables:scalingoRuntime?templateVariables.filter(v=>v!=='nombre_lignes'):templateVariables,...(runtime?{runtime}:{})});
 });
 if(scalingoRuntime)app.post('/api/news/automations/runtime',...write,async(req,res)=>{if(typeof req.body?.enabled!=='boolean')throw fail(400,'Choisissez un état valide.');res.json(await setAutomationRuntime(db,req.body.enabled));});
 async function validateTargets(client,config){
  if(allowRecipient&&config.audience.mode==='users'){const targets=(await client.query('SELECT id,email,role,active,directory_key,first_name,last_name FROM users WHERE active=TRUE AND id=ANY($1::int[])',[config.audience.userIds])).rows;if(targets.filter(allowRecipient).length!==config.audience.userIds.length)throw fail(409,'Un destinataire ne fait plus partie de l’annuaire actif.');}
  for(const [mode,ids,sql]of [['users',config.audience.userIds,'SELECT id FROM users WHERE active=TRUE AND id=ANY($1::int[])'],['services',config.audience.serviceIds,'SELECT id FROM quality_services WHERE id=ANY($1::int[])']])if(config.audience.mode===mode&&(await client.query(sql,[ids])).rows.length!==ids.length)throw fail(409,'Un destinataire ou un service n’est plus disponible. Actualisez la liste.');
 }
 async function save(req,res,creating){
  const data=validateAutomation(req.body,fail);if(!creating&&(!Number.isSafeInteger(req.body.revision)||req.body.revision<1))throw fail(400,'Version invalide. Actualisez la programmation.');
  if(data.enabled&&data.config.frequency==='once'&&data.config.startDate+'T'+data.config.time+':00'<=parisWall())throw fail(400,'Choisissez une date et une heure futures pour un envoi unique.');
  if(creating&&data.config.audience.mode==='default')throw fail(400,'Choisissez les destinataires de la nouvelle programmation.');
  const client=await db.connect();try{
   await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(78451025)');
   let before=null,id=creating?'custom-'+randomUUID():req.params.id;
   if(!creating){before=(await client.query('SELECT * FROM message_automations WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[id])).rows[0];if(!before||(scalingoRuntime&&before.kind==='orders'))throw fail(404,'Programmation introuvable.');if(before.revision!==req.body.revision)throw fail(409,'Cette programmation a changé. Actualisez-la avant de l’enregistrer.');}
   else if(Number((await client.query('SELECT count(*) AS count FROM message_automations WHERE deleted_at IS NULL')).rows[0].count)>=100)throw fail(400,'Limite de 100 programmations atteinte.');
   if(before?.kind==='market-watch'&&(data.config.frequency!=='monthly'||data.config.audience.mode!=='users'||!data.config.audience.userIds.length))throw fail(400,'La veille est mensuelle : choisissez les collaborateurs destinataires.');
   await validateTargets(client,data.config);
   const row=(await client.query(creating?'INSERT INTO message_automations(id,kind,name,enabled,config,created_by,updated_by) VALUES($1,\'custom\',$2,$3,$4::jsonb,$5,$5) RETURNING id,revision':'UPDATE message_automations SET name=$2,enabled=$3,config=$4::jsonb,updated_by=$5,revision=revision+1,activation_at=now(),updated_at=now() WHERE id=$1 RETURNING id,revision',[id,data.name,data.enabled,JSON.stringify(data.config),req.auth.id])).rows[0];
   await client.query('INSERT INTO message_automation_changes(automation_id,actor_id,action,before_value,after_value) VALUES($1,$2,$3,$4::jsonb,$5::jsonb)',[id,req.auth.id,creating?'create':'update',before?JSON.stringify({name:before.name,config:before.config,enabled:before.enabled}):null,JSON.stringify(data)]);
   await client.query('COMMIT');res.status(creating?201:200).json(row);
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
 }
 app.post('/api/news/automations',...write,(req,res)=>save(req,res,true));
 app.put('/api/news/automations/:id',...write,(req,res)=>save(req,res,false));
 // State-only update: do not revalidate or rewrite a saved configuration when pausing it.
 app.patch('/api/news/automations/:id/status',...write,async(req,res)=>{
  const {enabled,revision}=req.body||{};
  if(typeof enabled!=='boolean'||!Number.isSafeInteger(revision)||revision<1)throw fail(400,'État ou version invalide. Actualisez la programmation.');
  const client=await db.connect();
  try{
   await client.query('BEGIN');
   await client.query('SELECT pg_advisory_xact_lock(78451025)');
   const before=(await client.query('SELECT * FROM message_automations WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[req.params.id])).rows[0];
   if(!before||(scalingoRuntime&&before.kind==='orders'))throw fail(404,'Programmation introuvable.');
   if(before.revision!==revision)throw fail(409,'Cette programmation a changé. Actualisez-la avant de modifier son état.');
   if(before.kind==='market-watch'&&enabled&&(before.config.frequency!=='monthly'||before.config.audience.mode!=='users'||!before.config.audience.userIds.length))throw fail(400,'Choisissez les destinataires dans les détails de la veille avant activation.');
   let row={id:before.id,enabled:before.enabled,revision:before.revision};
   if(enabled!==before.enabled){
    if(enabled&&before.config.frequency==='once'&&before.config.startDate+'T'+before.config.time+':00'<=parisWall())throw fail(400,'Cette échéance est déjà passée. Modifiez la date avant de réactiver cet envoi unique.');
    row=(await client.query('UPDATE message_automations SET enabled=$2,updated_by=$3,revision=revision+1,activation_at=CASE WHEN $2 THEN now() ELSE activation_at END,updated_at=now() WHERE id=$1 RETURNING id,enabled,revision',[before.id,enabled,req.auth.id])).rows[0];
    await client.query('INSERT INTO message_automation_changes(automation_id,actor_id,action,before_value,after_value) VALUES($1,$2,$3,$4::jsonb,$5::jsonb)',[before.id,req.auth.id,enabled?'enable':'disable',JSON.stringify({enabled:before.enabled}),JSON.stringify({enabled})]);
   }
   const runtime=scalingoRuntime?await readAutomationRuntime(client):null;
   const next=row.enabled&&(!runtime||runtime.enabled)?automationOccurrence(before.config,new Date(),true)?.wall||null:null;
   await client.query('COMMIT');res.set('Cache-Control','no-store').json({...row,next});
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
 });

 app.delete('/api/news/automations/:id',...write,async(req,res)=>{
  const revision=req.body?.revision;
  if(!Number.isSafeInteger(revision)||revision<1)throw fail(400,'Version invalide. Actualisez la programmation.');
  const client=await db.connect();
  try{
   await client.query('BEGIN');
   await client.query('SELECT pg_advisory_xact_lock(78451025)');
   const before=(await client.query('SELECT * FROM message_automations WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[req.params.id])).rows[0];
   if(!before||(scalingoRuntime&&before.kind==='orders'))throw fail(404,'Programmation introuvable.');
   if(before.revision!==revision)throw fail(409,'Cette programmation a changé. Actualisez-la avant de la supprimer.');
   await client.query('UPDATE message_automations SET deleted_at=now(),enabled=FALSE,updated_by=$2,updated_at=now(),revision=revision+1 WHERE id=$1',[before.id,req.auth.id]);
   await client.query('INSERT INTO message_automation_changes(automation_id,actor_id,action,before_value) VALUES($1,$2,$3,$4::jsonb)',[before.id,req.auth.id,'delete',JSON.stringify({name:before.name,enabled:before.enabled,config:before.config})]);
   await client.query('COMMIT');
   res.json({ok:true});
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
 });
 app.post('/api/news/automations/preview',...write,(req,res)=>{
  const data=validateAutomation(req.body,fail),date=data.config.startDate,context=automationContext(date,{service:'Exemple de service',nombre_lignes:'3',emplacements:'• Têtes de gondole : TG1, TG2 (exemple)'});
  res.json({text:renderAutomationText(data.config.text,context),next:automationOccurrence(data.config,new Date(),true)?.wall||null});
 });
}
