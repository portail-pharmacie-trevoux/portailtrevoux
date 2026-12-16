import {newsDeadline} from './news.mjs';
const stamp=/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d$/;
export function validatePoll(body,fail){
 const question=typeof body?.question==='string'?body.question.trim():'';
 if(!question||Array.from(question).length>200)throw fail(400,'Saisissez une question de 1 à 200 caractères.');
 if(!Array.isArray(body.recipients)||!body.recipients.length||body.recipients.length>200||body.recipients.some(x=>!Number.isSafeInteger(x)||x<1))throw fail(400,'Sélectionnez des collaborateurs actifs.');
 if(!Array.isArray(body.slots)||body.slots.length<2||body.slots.length>30)throw fail(400,'Proposez entre 2 et 30 créneaux.');
 const seen=new Set(),slots=body.slots.map(slot=>{const start=slot?.start,end=slot?.end;for(const value of [start,end])if(typeof value!=='string'||!stamp.test(value)||Number.isNaN(Date.parse(value+'Z'))||new Date(value+'Z').toISOString().slice(0,16)!==value)throw fail(400,'Date ou heure invalide.');if(end<=start)throw fail(400,'La fin doit être après le début du créneau.');const key=start+'/'+end;if(seen.has(key))throw fail(400,'Deux créneaux sont identiques.');seen.add(key);return {start,end};});
 return {question,recipients:[...new Set(body.recipients)],slots};
}
export function registerNewsPolls({app,db,auth,ready,csrf,viewUniverse,fail}){
 const access=viewUniverse('Actualités');
 app.get('/api/news-polls',auth,ready,access,async(req,res)=>{
  const rows=(await db.query(`SELECT p.message_id,p.question,p.slots,m.sender_id,m.sender_name,m.created_at,
   EXISTS(SELECT 1 FROM team_message_recipients rr WHERE rr.message_id=m.id AND rr.user_id=$1 AND (rr.archived OR ${newsDeadline()}>now())) AS can_vote,
   COALESCE((SELECT jsonb_agg(jsonb_build_object('name',u.name,'choices',v.choices,'own',v.user_id=$1) ORDER BY u.name) FROM news_poll_votes v JOIN users u ON u.id=v.user_id WHERE v.message_id=m.id),'[]'::jsonb) AS votes
   FROM news_polls p JOIN team_messages m ON m.id=p.message_id WHERE (m.sender_id=$1 AND ${newsDeadline()}>now()) OR EXISTS(SELECT 1 FROM team_message_recipients r WHERE r.message_id=m.id AND r.user_id=$1 AND (r.archived OR ${newsDeadline()}>now())) ORDER BY m.created_at DESC,m.id DESC`,[req.auth.id])).rows;res.json(rows);
 });
 app.post('/api/news-polls',auth,ready,access,csrf,async(req,res)=>{
  const p=validatePoll(req.body,fail),message='Sondage : '+p.question+' — Consultez la rubrique Sondages dans la messagerie pour indiquer vos disponibilités.';
  const rows=(await db.query(`WITH targets AS MATERIALIZED (SELECT id FROM users WHERE active=TRUE AND id=ANY($1::int[]) FOR SHARE), message AS (
    INSERT INTO team_messages(sender_id,sender_name,title,text,priority) SELECT $2,$3,'Sondage',$4,'normal' WHERE (SELECT COUNT(*) FROM targets)=cardinality($1::int[]) RETURNING id
   ), deliveries AS (INSERT INTO team_message_recipients(message_id,user_id) SELECT message.id,targets.id FROM message CROSS JOIN targets RETURNING message_id),
   poll AS (INSERT INTO news_polls(message_id,question,slots) SELECT id,$5,$6::jsonb FROM message RETURNING message_id)
   SELECT poll.message_id,(SELECT COUNT(*)::int FROM deliveries) AS sent FROM poll`,[p.recipients,req.auth.id,req.auth.name,message,p.question,JSON.stringify(p.slots)])).rows;
  if(!rows.length)throw fail(409,'Un destinataire n’est plus actif. Actualisez la page.');res.status(201).json({ok:true,id:rows[0].message_id,sent:rows[0].sent});
 });
 app.put('/api/news-polls/:id/vote',auth,ready,access,csrf,async(req,res)=>{
  const id=Number(req.params.id),choices=req.body?.choices;if(!Number.isSafeInteger(id)||id<1||!Array.isArray(choices)||choices.length>30||choices.some(n=>!Number.isSafeInteger(n)||n<0)||new Set(choices).size!==choices.length)throw fail(400,'Réponse invalide.');
  const result=await db.query(`INSERT INTO news_poll_votes(message_id,user_id,choices,updated_at)
   SELECT p.message_id,$2,$3::jsonb,now() FROM news_polls p JOIN team_messages m ON m.id=p.message_id JOIN team_message_recipients r ON r.message_id=m.id AND r.user_id=$2
   WHERE p.message_id=$1 AND (r.archived OR ${newsDeadline()}>now()) AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text($3::jsonb) AS choice(value) WHERE choice.value::int>=jsonb_array_length(p.slots))
   ON CONFLICT(message_id,user_id) DO UPDATE SET choices=EXCLUDED.choices,updated_at=now() RETURNING message_id`,[id,req.auth.id,JSON.stringify(choices)]);
  if(!result.rows.length)throw fail(404,'Sondage indisponible ou réponse invalide.');res.json({ok:true});
 });
}
