import {freshDirectoryCondition} from './collaborateurs.mjs';
import {newsDeadline} from './news.mjs';
import {reminderTaskPreset} from './public/news-reminder-presets.js';
export const taskIcons=['✅','📌','📞','✉️','📦','📝','💊','🗣️','🎓','⭐'];
export function validateTask(body,fail){
 const title=typeof body?.title==='string'?body.title.trim():'',description=typeof body?.description==='string'?body.description.trim():'';
 const date=body?.date,icon=body?.icon;
 if(!title||title.length>150||description.length>1000||!/^\d{4}-\d{2}-\d{2}$/.test(date||'')||!Number.isFinite(Date.parse(date+'T12:00:00Z'))||new Date(date+'T12:00:00Z').toISOString().slice(0,10)!==date||!taskIcons.includes(icon))throw fail(400,'Indiquez un titre (150 caractères maximum), une date valide et une icône.');
 return {title,description,date,icon};
}
export function taskEvent(row){const end=new Date(row.task_date+'T12:00:00Z');end.setUTCDate(end.getUTCDate()+1);return {id:'task-'+row.id,taskId:row.id,personalTask:true,title:row.title,description:row.description,icon:row.icon,remind:true,start:{date:row.task_date},end:{date:end.toISOString().slice(0,10)}};}
export function registerCalendarTasks({app,db,auth,ready,csrf,viewUniverse,fail,taskCompletion=false,personalOnly=false,initialAccessEmail=null}){
 const guards=[auth,ready,viewUniverse('Agenda'),csrf];
 const recipientCondition=`active=TRUE AND ($2::text IS NULL OR (
  email IS DISTINCT FROM 'admin-test@portailplus.invalid' AND ((${freshDirectoryCondition}) OR email=$2)
 ))`;
 const directoryEmail=personalOnly?initialAccessEmail:null;
 if(taskCompletion)app.get('/api/calendar/task-recipients',auth,ready,viewUniverse('Agenda'),async(req,res)=>{
  const {rows}=await db.query(`SELECT id,name FROM users WHERE ${recipientCondition} ORDER BY name,id`,[req.auth.id,directoryEmail]);
  res.set('Cache-Control','private, no-store').json(rows);
 });
 app.post('/api/calendar/tasks',...guards,async(req,res)=>{
  const v=validateTask(req.body,fail);
  if(req.body.assigneeId!==undefined){
   if(!taskCompletion||req.body.sourceMessageId!==undefined)throw fail(400,'Attribution de tâche indisponible.');
   const assigneeId=req.body.assigneeId;
   if(!Number.isSafeInteger(assigneeId)||assigneeId<1||assigneeId>2147483647)throw fail(400,'Choisissez un collaborateur.');
   if(v.title.length>50)throw fail(400,'La tâche doit contenir 50 caractères maximum.');
   if(new Date(v.date+'T12:00:00Z').getUTCDay()===0)throw fail(400,'Choisissez un jour du lundi au samedi.');
   const {rows}=await db.query(`INSERT INTO calendar_tasks(user_id,title,description,task_date,icon)
    SELECT id,$4,$5,$6,$7 FROM users WHERE id=$3 AND ${recipientCondition} RETURNING id`,
    [req.auth.id,directoryEmail,assigneeId,v.title,v.description,v.date,v.icon]);
   if(!rows.length)throw fail(404,'Ce collaborateur est indisponible.');
   return res.status(201).json({id:rows[0].id});
  }
  if(req.body.sourceMessageId!==undefined){
   if(personalOnly)throw fail(403,'Seules les tâches personnelles sont disponibles ici.');
   const source=Number(req.body.sourceMessageId);if(!Number.isSafeInteger(source)||source<1)throw fail(400,'Message invalide.');
   const message=(await db.query(`SELECT m.* FROM team_messages m JOIN team_message_recipients r ON r.message_id=m.id WHERE m.id=$1 AND r.user_id=$2 AND (r.archived OR ${newsDeadline()}>now())`,[source,req.auth.id])).rows[0];
   if(!message||!reminderTaskPreset(message))throw fail(404,'Rappel indisponible ou expiré.');
   const row=(await db.query(`INSERT INTO calendar_tasks(user_id,title,description,task_date,icon,source_message_id)
    SELECT $1,$2,$3,$4,$5,m.id FROM team_messages m JOIN team_message_recipients r ON r.message_id=m.id
    WHERE m.id=$6 AND r.user_id=$1 AND (r.archived OR ${newsDeadline()}>now())
    ON CONFLICT(user_id,source_message_id) WHERE source_message_id IS NOT NULL DO UPDATE SET source_message_id=EXCLUDED.source_message_id
    RETURNING id,(xmax<>0) AS already_exists`,[req.auth.id,v.title,v.description,v.date,v.icon,source])).rows[0];
   if(!row)throw fail(404,'Rappel indisponible ou expiré.');
   return res.status(row.already_exists?200:201).json({id:row.id,alreadyExists:row.already_exists});
  }
  const {rows}=await db.query('INSERT INTO calendar_tasks(user_id,title,description,task_date,icon) VALUES($1,$2,$3,$4,$5) RETURNING id',[req.auth.id,v.title,v.description,v.date,v.icon]);res.status(201).json({id:rows[0].id});
 });
 if(taskCompletion)app.patch('/api/calendar/tasks/:id/completion',...guards,async(req,res)=>{
  const {completed}=req.body||{};
  if(!/^[1-9]\d{0,9}$/.test(req.params.id)||Number(req.params.id)>2147483647||typeof completed!=='boolean')throw fail(400,'Tâche invalide.');
  const key='calendar_task_done:'+req.auth.id+':'+req.params.id;
  const sql=completed
   ? "WITH owned AS (SELECT id FROM calendar_tasks WHERE id=$2 AND user_id=$3 FOR UPDATE), change AS (INSERT INTO settings(key,value) SELECT $1,to_char(now() AT TIME ZONE 'Europe/Paris','YYYY-MM-DD') FROM owned ON CONFLICT(key) DO NOTHING) SELECT id FROM owned"
   : "WITH owned AS (SELECT id FROM calendar_tasks WHERE id=$2 AND user_id=$3 FOR UPDATE), change AS (DELETE FROM settings WHERE key=$1 AND EXISTS(SELECT 1 FROM owned)) SELECT id FROM owned";
  const {rows}=await db.query(sql,[key,req.params.id,req.auth.id]);
  if(!rows.length)throw fail(404,'Tâche introuvable.');
  res.json({completed});
 });
 app.put('/api/calendar/tasks/:id',...guards,async(req,res)=>{
  if(!/^\d+$/.test(req.params.id))throw fail(400,'Tâche invalide.');const v=validateTask(req.body,fail);
  const {rows}=await db.query('UPDATE calendar_tasks SET title=$1,description=$2,task_date=$3,icon=$4 WHERE id=$5 AND user_id=$6 RETURNING id',[v.title,v.description,v.date,v.icon,req.params.id,req.auth.id]);if(!rows.length)throw fail(404,'Tâche introuvable.');res.json({ok:true});
 });
 app.delete('/api/calendar/tasks/:id',...guards,async(req,res)=>{
  if(!/^\d+$/.test(req.params.id))throw fail(400,'Tâche invalide.');
  const {rows}=await db.query('DELETE FROM calendar_tasks WHERE id=$1 AND user_id=$2 RETURNING id',[req.params.id,req.auth.id]);if(!rows.length)throw fail(404,'Tâche introuvable.');res.json({ok:true});
 });
}
