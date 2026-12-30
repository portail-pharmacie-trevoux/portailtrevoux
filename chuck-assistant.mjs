// Portail+ local assistant: intentionally no model, external calls, file reads,
// generic SQL/URL dispatch, employee records, orders, health data or message bodies.
import {canAccess} from './security.mjs';
import {findSupportIntent,answerSupport} from './chuck-support.mjs';
import {newsDeadline} from './news.mjs';
import {requestedWeek,reviewWeek,readPlanningSettings,loadPlanningWeek,loadPlanningTemplates,planningConfig,planningConfigKey,validatePlanningSettings,planningAssignees} from './chuck-planning.mjs';
import {replyTitlePrefix,parisDate,quoteForDate} from './public/chuck-model.js';
import {parseWeeklyHoursQuestion,answerWeeklyHours,modifiesSchedule,containsSchedulePrivateSubject} from './chuck-week-hours.mjs';
const safeCount=v=>Number.isSafeInteger(Number(v))&&Number(v)>=0?Number(v):0;
const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('fr');
const monday=day=>{const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);return d.toISOString().slice(0,10)};
const datePlus=(day,n)=>{const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const label=(n,s,p=s+'s')=>n+' '+(n>1?p:s);
const result=(text,source=null,items=[])=>({text,source,items});
const noAccess=()=>result('Cet univers ne fait pas partie de vos accès de consultation.');
const blocked=()=>result('Je ne consulte pas les commandes patients, les fiches collaborateurs, les dossiers RH ni les données médicales. Pour ces sujets, adressez-vous à un administrateur.');
const protectedQuestion=q=>/\b(patient|patients|ordonnance|ordonnances|dossier medical|dossiers medicaux|commande|commandes|collaborateur|collaborateurs|salaire|salaires|fiche de paie|rh|ressources humaines|arret maladie|securite sociale|nss|nir|prescription|dispensation|delivrance)\b/.test(q);
export async function chuckSummary(db,user,day=parisDate()){
 let unread=null,replies=null,newsAttention=null,tasks=null;
 if(canAccess(user,'Actualités')){
  // Match only the user's retained incoming copies; no free text or other recipients.
  const row=(await db.query(`WITH inbox AS (
   SELECT (NOT r.seen AND NOT r.archived) AS unread, (NOT r.archived AND ${newsDeadline()}>now() AND m.sender_id IS NOT NULL AND m.title LIKE $2 AND NOT EXISTS
      (SELECT 1 FROM team_messages reply WHERE reply.reply_to_id=m.id AND reply.sender_id=$1)) AS awaiting
   FROM team_message_recipients r JOIN team_messages m ON m.id=r.message_id
   WHERE r.user_id=$1 AND (r.archived OR ${newsDeadline()}>now())
  ) SELECT COUNT(*) FILTER(WHERE unread)::int AS unread, COUNT(*) FILTER(WHERE awaiting)::int AS replies,
      COUNT(*) FILTER(WHERE unread OR awaiting)::int AS attention FROM inbox`,[user.id,replyTitlePrefix+'%'])).rows[0];
  unread=safeCount(row?.unread);replies=safeCount(row?.replies);newsAttention=safeCount(row?.attention);
 }
 if(canAccess(user,'Agenda')){
  const row=(await db.query(`SELECT COUNT(*)::int AS pending FROM calendar_tasks t
    WHERE t.user_id=$1 AND t.task_date<=$2::date+7 AND NOT EXISTS
      (SELECT 1 FROM settings WHERE key='calendar_task_done:'||$1::text||':'||t.id::text)`,[user.id,day])).rows[0];
  tasks=safeCount(row?.pending);
 }
 return {date:day,quote:quoteForDate(day),unread,replies,tasks,attention:(newsAttention??0)+(tasks??0)};
}
const words=q=>norm(q).split(/[^a-z0-9]+/).filter(w=>w.length>=3&&!new Set(['quel','quelle','quels','quelles','comment','cherche','trouve','pour','dans','avec','est','les','des','une','sur','document','documents','procedure','procedures','laboratoire','laboratoires','contact','contacts','utile','utiles','formation','formations','telephone','email','franco','remise','conditions','commmerciales','commerciales','reference','references','avoir','peux','puis','voir','donne','numero','montre','moi','renseigne']).has(w));
const matches=(rows,q,fields)=>{const terms=words(q);return rows.map(row=>({row,score:terms.reduce((s,t)=>s+(fields.some(f=>norm(row[f]).includes(t))?1:0),0)})).filter(x=>!terms.length||x.score>0).sort((a,b)=>b.score-a.score).slice(0,5).map(x=>x.row)};
function ownSlots(value){
 return (Array.isArray(value)?value:[]).filter(s=>Array.isArray(s)&&s.length===2&&s.every(h=>typeof h==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(h))).map(s=>s.join('–'));
}
const mins=t=>typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t)?Number(t.slice(0,2))*60+Number(t.slice(3)):NaN;
const clock=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
// Counts only work slots actually assigned at the counter. Never use names,
// absence reasons, comments, actual hours, payroll or employee records.
export function coverage(rows){
 const days=new Map();
 for(const r of rows){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(r.day||'')||!Array.isArray(r.slots))continue;
  for(let i=0;i<r.slots.length;i++){
   const [start,end]=Array.isArray(r.slots[i])?r.slots[i]:[],a=mins(start),b=mins(end);
   if(!Number.isFinite(a)||!Number.isFinite(b)||a>=b||a<450||b>1290||(r.slot_kinds?.[i]||r.kind)!=='travail')continue;
   const day=days.get(r.day)||[];day.push({a,b,person:r.person,pharmacist:/\bpharmacien(?:ne)?\b/.test(norm(r.job)),counter:/\bcomptoir\b/.test(norm(r.posts?.[i]))});days.set(r.day,day);
  }
 }
 return [...days].sort(([a],[b])=>a.localeCompare(b)).map(([day,slots])=>{
  const edges=[...new Set(slots.flatMap(s=>[s.a,s.b]))].sort((a,b)=>a-b),parts=[];
  for(let i=0;i<edges.length-1;i++){
   const a=edges[i],b=edges[i+1],active=slots.filter(s=>s.a<=a&&s.b>=b);
   if(!active.length)continue; // do not infer opening hours or staffing during gaps
   const c=active.filter(s=>s.counter),n=new Set(c.map(s=>s.person)).size,p=new Set(c.filter(s=>s.pharmacist).map(s=>s.person)).size;
   parts.push({start:clock(a),end:clock(b),counter:n,pharmacists:p});
  }
  return {day,parts};
 });
}
export function staffingTargets(body){
 const q=norm(body?.question);
 const ct=q.match(/\b(\d{1,2})\s*(?:personnes?|collaborateurs?|operateurs?)?\s*(?:au\s+)?comptoir\b/);
 const pt=q.match(/\b(\d{1,2})\s*pharmacien(?:s|nes?)?\b/);
 const valid=(value,max)=>Number.isInteger(value)&&value>=1&&value<=max?value:null;
 return {counterTarget:valid(body?.counterTarget,30)??valid(ct?Number(ct[1]):null,30),pharmacistTarget:valid(body?.pharmacistTarget,15)??valid(pt?Number(pt[1]):null,15)};
}
async function staffing(db,day,body,options){
 const q=norm(body.question),week=requestedWeek(q,day);
 if(!week)return result('Indiquez une semaine valide, par exemple « Analyse le planning du 28/12/2026 ».','Emplois du temps');
 const mode=/\bbrouillon\b/.test(q)?'draft':/\bpublie(?:e)?\b/.test(q)?'published':null;
 const settings=await readPlanningSettings(db);
 const data=await loadPlanningWeek(db,week,mode,options);
 if(!data.rows.length)return result('Aucun planning '+(data.mode==='draft'?'en brouillon':data.mode==='published'?'publié':'')+' disponible pour la semaine du '+week+'. Demandez une autre semaine ou choisissez le brouillon / planning publié.','Emplois du temps');
 const templates=await loadPlanningTemplates(db,week,options);
 const report=reviewWeek(data.rows,{week,settings,templateRows:templates});
 const text='Semaine du '+week+' · '+(data.mode==='draft'?'BROUILLON':'PLANNING PUBLIÉ')+'. '+(report.hasWork?(report.alerts?report.alerts+' action(s) à examiner.':'Aucun écart identifié.'):'Aucun créneau de travail renseigné.')+' Conseils indicatifs, aucune modification ni restriction de publication.'+(!settings.ordersAssignee||!settings.wholesaleAssignee?' Saisissez « Paramétrer les règles de planning de Chuck » pour définir les responsables.':'');
 return {...result(text,'Emplois du temps',report.items),sections:report.sections};
}
const isPlanningReview=q=>/\b(effectif|effectifs|renfort|renforts|sureffectif|sous.effectif|couverture|personnel|comptoirs?)\b/.test(q)||(/\b(planning|horaires?|emplois? du temps|semaine)\b/.test(q)&&/\b(analyse|analyser|analyses|recommandations?|propositions?|proposer|personnel|regles?|besoins?|verifie|verifier|controle|organisation|ecarts?|manque|suffisant)\b/.test(q));
const privateAsk=q=>/\b(patients?|dossier medical|ordonnance de|liste des ordonnances|salaire|salaires|fiche de paie|rh|ressources humaines|arret maladie|securite sociale|nss|nir|prescription|dispensation|dossier collaborateur|fiche collaborateur|historique des commandes)\b/.test(q);
export async function answerChuck(db,user,body,day=parisDate(),{menuOnly=false,initialAccessEmail=null}={}){
 const q=norm(body.question).trim();
 const adminPlanning=user.role==='admin'&&canAccess(user,'Emplois du temps');
 if(/^(?:parametrer|configurer) (?:les )?(?:regles|responsables) (?:de |du )?planning(?: de chuck)?[.!?]*$/.test(q)){
  if(!adminPlanning)return noAccess();
  return {...result('Paramètres des règles de planning : sélectionnez les responsables habilités et, si nécessaire, les horaires exceptionnels. Le planning reste en lecture seule.','Emplois du temps'),planningConfig:await planningConfig(db,{fresh:menuOnly,userId:user.id,ownerEmail:initialAccessEmail})};
 }
 // Explicit, individual schedule questions may mention a collaborator's name,
 // but never read employee files, unrelated private subjects, or absence reasons.
 if(modifiesSchedule(q)&&!privateAsk(q)&&!containsSchedulePrivateSubject(q))return result('Je consulte les horaires en lecture seule. Pour modifier un planning, ouvrez Emploi du temps.');
 const weeklyHours=parseWeeklyHoursQuestion(body.question,day);
 if(weeklyHours&&(!isPlanningReview(q)||weeklyHours.self||weeklyHours.target)){
  if(privateAsk(q)||containsSchedulePrivateSubject(q))return blocked();
  if(!canAccess(user,'Emplois du temps'))return noAccess();
  return answerWeeklyHours(db,user,weeklyHours,{fresh:menuOnly,ownerEmail:initialAccessEmail});
 }
 if(isPlanningReview(q)&&!privateAsk(q)&&!/(?:liste|details?|historique) (?:des? |du )?(?:commandes|collaborateurs|ordonnances)/.test(q)){
  if(!adminPlanning)return noAccess();
  return staffing(db,day,body,{fresh:menuOnly,userId:user.id,ownerEmail:initialAccessEmail});
 }

 // A malfunction of an identified device can be answered without examining any patient or employee data.
 const support=findSupportIntent(q,body.contextTopic);
 if(protectedQuestion(q)&&!support)return blocked();
 if(protectedQuestion(q)&&support?.id==='contact')return blocked();
 if(support)return answerSupport(db,user,support,{contactOnly:support.id==='contact'});
 if(/\b(citation|blague|pensee)\b/.test(q))return result(quoteForDate(day));
 if(/\b(economiques?|chiffre d.affaires|ca ht|marge|mdl|tva)\b/.test(q))return user.role==='admin'?result('Consultez les chiffres publiés et les périodes disponibles dans les indicateurs économiques. Je ne déduis pas les résultats manquants.','Indicateurs économiques'):noAccess();
 if(/\b(messages?|messagerie|reponses?|non lus?|sondages?|actions?|rappels?|taches?)\b/.test(q)){
  const s=await chuckSummary(db,user,day);
  const items=[];
  if(s.unread!==null)items.push(label(s.unread,'message non lu','messages non lus'),label(s.replies,'réponse attendue','réponses attendues'));
  if(s.tasks!==null)items.push(label(s.tasks,'action à réaliser','actions à réaliser')+' (en retard ou dans les 7 jours)');
  return result('Voici vos rappels personnels. Les réponses attendues concernent uniquement les messages explicitement marqués. Les sondages ne sont pas encore reliés.',/\b(taches?|actions?)\b/.test(q)?'Agenda':'Actualités',items);
 }
 if(/\b(planning|horaires?|emploi du temps)\b/.test(q)){
  if(!canAccess(user,'Emplois du temps'))return noAccess();
  const start=monday(day),end=datePlus(start,7);
  const {rows}=await db.query(`SELECT e.value->>'day' AS day,e.value->'slots' AS slots FROM schedule_weeks w
    CROSS JOIN LATERAL jsonb_each(w.published) e WHERE w.week=$1::date AND w.published_at IS NOT NULL AND e.value->>'userId'=$2::text ORDER BY e.value->>'day'`,[start,user.id]);
  const items=rows.filter(r=>r.day>=day&&r.day<end&&ownSlots(r.slots).length).map(r=>r.day+' · '+ownSlots(r.slots).join(', '));
  return result(items.length?'Vos créneaux publiés jusqu’à dimanche :':'Aucun créneau horaire publié trouvé pour vous jusqu’à dimanche.','Emplois du temps',items);
 }
 if(/\b(agenda|rendez.vous)\b/.test(q))return canAccess(user,'Agenda')?result('L’agenda présente vos événements et rappels personnels. Consultez-le pour connaître les détails.','Agenda'):noAccess();
 if(/\b(procedures?|protocoles?|qualite)\b/.test(q)){
  if(!canAccess(user,'Procédures'))return noAccess();
  const {rows}=await db.query('SELECT title,category FROM procedure_documents WHERE active=TRUE ORDER BY lower(title) LIMIT 500');
  const found=matches(rows,q,['title','category']);
  return result(found.length?'Voici les procédures correspondant à votre recherche. Consultez le document de référence.':'Aucune procédure correspondante trouvée.','Procédures',found.map(r=>r.title+' · '+r.category));
 }
 if(/\b(formations?|documents?|references?)\b/.test(q)){
  if(!canAccess(user,'Formations'))return noAccess();
  const {rows}=await db.query('SELECT title,category FROM training_documents WHERE removed_at IS NULL ORDER BY lower(title) LIMIT 500');
  const found=matches(rows,q,['title','category']);
  return result(found.length?'Documents de référence disponibles :':'Aucun document correspondant trouvé.','Formations',found.map(r=>r.title));
 }
 if(/\b(laboratoires?|franco|remises?|conditions commerciales)\b/.test(q)){
  if(!canAccess(user,'Laboratoires'))return noAccess();
  const {rows}=await db.query(`SELECT name,details->>'franco' AS franco,details->>'conditionsYear' AS year FROM laboratories WHERE NOT (details ? 'directoryRemovedAt') ORDER BY lower(name) LIMIT 500`);
  const found=matches(rows,q,['name']);
  return result(found.length?'Fiches laboratoires correspondantes ; vérifiez l’année et les conditions inscrites dans la fiche.':'Aucun laboratoire correspondant trouvé.','Laboratoires',found.map(r=>r.name+(r.franco?' · Franco : '+r.franco:'')+(r.year?' ('+r.year+')':'')));
 }
 if(/\b(contacts?|telephone|coordonnees|email)\b/.test(q)){
  if(!canAccess(user,'Contacts utiles'))return noAccess();
  const {rows}=await db.query('SELECT name,scope,person,phone,email FROM useful_contacts WHERE active=TRUE ORDER BY lower(name) LIMIT 500');
  const found=matches(rows,q,['name','scope']);
  return result(found.length?'Contacts utiles enregistrés :':'Aucun contact correspondant trouvé.','Contacts utiles',found.map(r=>[r.name,r.person,r.scope,r.phone,r.email].filter(Boolean).join(' · ')));
 }
 if(/\b(merchandising|promotion|promotions)\b/.test(q))return canAccess(user,"Outils d'aide au merchandising")?result('Consultez les opérations et les emplacements dans votre espace merchandising.',"Outils d'aide au merchandising"):noAccess();
 if(/\b(challenge|challenges)\b/.test(q))return canAccess(user,'Challenges')?result('Consultez les challenges auxquels vous avez accès, sans modifier les résultats.','Challenges'):noAccess();
 return result('Je suis actuellement un assistant local à Portail+. Je peux vous renseigner sur vos rappels, horaires, contacts, procédures, documents et laboratoires selon vos droits. Par exemple : « Horaires de [prénom] semaine 2 de 2027 ». Les réponses sont locales, sans API payante. Reformulez si un sujet n’est pas reconnu.');
}
export function registerChuckAssistant({app,db,auth,ready,csrf,fail,menuOnly=false,initialAccessEmail=null}){
 app.get('/api/chuck/summary',auth,ready,async(req,res)=>res.set('Cache-Control','private, no-store').json(await chuckSummary(db,req.auth)));
 // This is a separate, explicit administrator-only settings action. It changes
 // assistant rules configuration only, never the planning or collaborator records.
 app.put('/api/chuck/planning-settings',auth,ready,csrf,async(req,res)=>{
  if(req.auth.role!=='admin'||!canAccess(req.auth,'Emplois du temps'))throw fail(403,'Paramètres réservés aux administrateurs du planning.');
  let config;try{config=validatePlanningSettings(req.body);}catch(e){throw fail(400,e.message);}
  const ids=[...new Set([config.ordersAssignee,config.wholesaleAssignee])];
  const rows=await planningAssignees(db,ids,{fresh:menuOnly,userId:req.auth.id,ownerEmail:initialAccessEmail});
  if(rows.length!==ids.length)throw fail(400,'Sélectionnez des personnes du planning actif.');
  await db.query('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[planningConfigKey,JSON.stringify(config)]);
  res.set('Cache-Control','private, no-store').json({ok:true});
 });

 // POST keeps free text out of URLs and is protected by session, origin and CSRF.
 // No question or response is persisted; question handlers run SELECT only.
 app.post('/api/chuck/question',auth,ready,csrf,async(req,res)=>{
  const body=req.body;
  if(!body||typeof body.question!=='string'||!body.question.trim()||body.question.length>350)throw fail(400,'Saisissez une question de 1 à 350 caractères.');
  res.set('Cache-Control','private, no-store').json(await answerChuck(db,req.auth,body,parisDate(),{menuOnly,initialAccessEmail}));
 });
}
