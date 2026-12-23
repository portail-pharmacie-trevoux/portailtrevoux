import {validateDay,validWeek,validRevision,shiftDate} from './schedule.mjs';
export const templateWeek='2000-01-03';
const invalid=message=>Object.assign(Error(message),{status:400});
export function validateTemplateDay(body){
 if(!Number.isInteger(body?.weekday)||body.weekday<0||body.weekday>6)throw invalid('Jour de la semaine invalide.');
 const entry=validateDay({...body,day:shiftDate(templateWeek,body.weekday)},templateWeek);const {day,mealTicket,actualMinutes,...rest}=entry;return {...rest,weekday:body.weekday};
}
export function applyTemplate(content,week,allowedIds){validWeek(week);const result={};for(const value of Object.values(content||{})){if(!allowedIds.includes(value.userId))continue;const entry=validateTemplateDay(value);const {weekday,...rest}=entry,day=shiftDate(week,weekday);result[entry.userId+':'+day]={...rest,day,mealTicket:false,actualMinutes:null};}return result;}
export function registerScheduleTemplates({app,db,auth,ready,admin,csrf,access,roster,templateRoster=roster,ensureWeek,tools,fail}){
 const read=[auth,ready,access,admin],write=[...read,csrf];
 const id=value=>{const n=Number(value);if(!Number.isSafeInteger(n)||n<1)throw fail(400,'Modèle invalide.');return n;};
 const name=body=>{if(typeof body?.name!=='string'||!body.name.trim()||body.name.trim().length>120)throw fail(400,'Nommez votre semaine type (120 caractères maximum).');return body.name.trim();};
 const revision=body=>{const n=validRevision(body?.revision);if(n<1)throw fail(400,'Actualisez votre semaine type.');return n;};
 const conflict=()=>fail(409,'Le modèle a changé. Rechargez-le avant de continuer.');
 const row=async value=>(await db.query('SELECT id,name,content,revision FROM schedule_templates WHERE id=$1',[id(value)])).rows[0];
 const visiblePeople=(req,content)=>templateRoster(req).then(people=>people.filter(person=>!content?.scope?.assigneeId||person.id===content.scope.assigneeId));
 app.get('/api/schedule-templates/sources',...read,async(req,res)=>{
  const [people,weeks]=await Promise.all([
   visiblePeople(req),
   db.query("SELECT week::text AS week FROM schedule_weeks WHERE draft<>'{}'::jsonb OR published<>'{}'::jsonb ORDER BY week DESC")
  ]);
  res.json({people,weeks:weeks.rows.map(row=>row.week)});
 });
 app.get('/api/schedule-templates',...read,async(req,res)=>res.json((await db.query('SELECT id,name,revision FROM schedule_templates ORDER BY name,id')).rows));
 app.post('/api/schedule-templates',...write,async(req,res)=>{
  const title=name(req.body);
  const userId=req.body.userId==null?null:id(req.body.userId);
  const sourceWeek=req.body.sourceWeek?validWeek(req.body.sourceWeek):null;
  const content={};
  if(userId||sourceWeek){
   const people=await visiblePeople(req);
   if(userId&&!people.some(person=>person.id===userId))throw fail(404,'Collaborateur introuvable.');
   if(userId)content.scope={assigneeId:userId};
   if(sourceWeek){
    const source=(await db.query('SELECT draft,published FROM schedule_weeks WHERE week=$1::date',[sourceWeek])).rows[0];
    const entries=Object.values(Object.keys(source?.draft||{}).length?source.draft:source?.published||{});
    const ids=new Set(people.filter(person=>!userId||person.id===userId).map(person=>person.id));
    for(const entry of entries){
     if(!ids.has(entry.userId))continue;
     const weekday=(new Date(entry.day+'T12:00:00Z').getUTCDay()+6)%7;
     content[entry.userId+':'+weekday]=validateTemplateDay({...entry,weekday});
    }
    if(!Object.values(content).some(entry=>entry.userId))throw fail(400,'Aucun créneau à importer pour cette sélection.');
   }
  }
  const created=(await db.query('INSERT INTO schedule_templates(name,content) VALUES($1,$2::jsonb) RETURNING id,name,revision',[title,JSON.stringify(content)])).rows[0];
  res.status(201).json(created);
 });
 app.get('/api/schedule-templates/:id',...read,async(req,res)=>{const template=await row(req.params.id);if(!template)throw fail(404,'Semaine type introuvable.');const people=await visiblePeople(req,template.content);const ids=new Set(people.map(p=>p.id));res.json({id:template.id,name:template.name,revision:template.revision,people,entries:Object.values(template.content).filter(e=>ids.has(e.userId))});});
 app.put('/api/schedule-templates/:id',...write,async(req,res)=>{const result=(await db.query('UPDATE schedule_templates SET name=$2,revision=revision+1,updated_at=now() WHERE id=$1 AND revision=$3 RETURNING id,name,revision',[id(req.params.id),name(req.body),revision(req.body)])).rows[0];if(!result)throw conflict();res.json(result);});
 app.delete('/api/schedule-templates/:id',...write,async(req,res)=>{const result=(await db.query('DELETE FROM schedule_templates WHERE id=$1 AND revision=$2 RETURNING id',[id(req.params.id),revision(req.body)])).rows[0];if(!result)throw conflict();res.json({ok:true});});
 app.put('/api/schedule-templates/:id/day',...write,async(req,res)=>{const entry=validateTemplateDay(req.body),r=revision(req.body),template=await row(req.params.id);if(!template||template.revision!==r)throw conflict();if(!(await visiblePeople(req,template.content)).some(p=>p.id===entry.userId))throw fail(404,'Collaborateur introuvable.');await tools.validatePostIds(entry,template.content[entry.userId+':'+entry.weekday]||{});const result=(await db.query('UPDATE schedule_templates SET content=jsonb_set(content,ARRAY[$1::text],$2::jsonb),revision=revision+1,updated_at=now() WHERE id=$3 AND revision=$4 RETURNING revision',[entry.userId+':'+entry.weekday,JSON.stringify(entry),id(req.params.id),r])).rows[0];if(!result)throw conflict();res.json(result);});
 app.post('/api/schedule-templates/:id/clear-day',...write,async(req,res)=>{const entry=validateTemplateDay({...req.body,kind:'repos',slots:[],postIds:[]});const result=(await db.query('UPDATE schedule_templates SET content=content-$1::text,revision=revision+1,updated_at=now() WHERE id=$2 AND revision=$3 RETURNING revision',[entry.userId+':'+entry.weekday,id(req.params.id),revision(req.body)])).rows[0];if(!result)throw conflict();res.json(result);});
 app.post('/api/schedule/:week/apply-template',...write,async(req,res)=>{const week=validWeek(req.params.week),r=validRevision(req.body.revision),template=await row(req.body.templateId);if(!template||template.revision!==req.body.templateRevision)throw conflict();if(!Object.keys(template.content).length)throw fail(400,'Cette semaine type est vide.');const content=applyTemplate(template.content,week,(await roster()).filter(p=>!template.content.scope?.assigneeId||p.id===template.content.scope.assigneeId).map(p=>p.id));if(!Object.keys(content).length)throw fail(400,'Ce modèle ne contient aucun collaborateur actif.');for(const entry of Object.values(content))await tools.validatePostIds(entry);await ensureWeek(week);const assigneeId=template.content.scope?.assigneeId;
  const replaceDraft='UPDATE schedule_weeks SET draft=$1::jsonb,revision=revision+1 WHERE week=$2::date AND revision=$3 RETURNING revision';
  const replaceAssignee=`UPDATE schedule_weeks SET draft=COALESCE((
   SELECT jsonb_object_agg(entry.key,entry.value) FROM jsonb_each(draft) AS entry
   WHERE entry.value->>'userId' IS DISTINCT FROM $4::text
  ),'{}'::jsonb)||$1::jsonb,revision=revision+1 WHERE week=$2::date AND revision=$3 RETURNING revision`;
  const values=[JSON.stringify(content),week,r];
  if(assigneeId)values.push(assigneeId);
  const result=(await db.query(assigneeId?replaceAssignee:replaceDraft,values)).rows[0];if(!result)throw fail(409,'Le planning a changé. Rechargez la semaine.');res.json(result);});
}
