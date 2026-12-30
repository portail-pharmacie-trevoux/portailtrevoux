import {createHash} from 'node:crypto';
import {validWeek,validateDay} from './schedule.mjs';
import {scalingoActiveDirectoryWhere} from './collaborateurs.mjs';
const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[-'’]+/g,' ').replace(/\s+/g,' ').trim();
const timed=new Set(['travail','formation','ecole_cfa','reunion']);
const plainObject=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const sha=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const empty=v=>!v||Object.keys(v).length===0;
const locked=v=>Object.values(v||{}).some(Boolean);
const nameKeys=p=>[...new Set([norm(p.name),norm([p.first_name,p.last_name].filter(Boolean).join(' '))].filter(Boolean))];
function findOne(rows,value,key){
 const n=norm(value),found=rows.filter(row=>key(row).includes(n));
 return n&&found.length===1?found[0]:null;
}
export function normalizeWeekImport(body,people,posts,fail){
 if(!plainObject(body)||!Array.isArray(body.entries)||body.entries.length<1||body.entries.length>700)throw fail(400,'Le fichier doit contenir 1 à 700 journées de planning.');
 const week=validWeek(body.week),entries={},errors=[],usedPosts=new Set(),usedPeople=new Set();
 for(const row of body.entries){
  const prefix=String(row?.person||'Personne non renseignée').slice(0,150)+' · '+String(row?.day||'date inconnue').slice(0,12)+': ';
  try{
   if(!plainObject(row)||typeof row.person!=='string'||row.person.length>180)throw Error('Nom manquant.');
   const p=findOne(people,row.person,nameKeys);if(!p)throw Error('Collaborateur introuvable ou ambigu.');
   if(!Array.isArray(row.slots))throw Error('Créneaux manquants.');
   const postNames=row.posts??row.slots.map(()=>null);
   if(!Array.isArray(postNames)||postNames.length!==row.slots.length)throw Error('Nombre de postes différent du nombre de créneaux.');
   const postIds=postNames.map(name=>{if(name===null||name==='')return null;if(typeof name!=='string'||name.length>180)throw Error('Poste invalide.');const p=findOne(posts,name,r=>[norm(r.name)]);if(!p)throw Error('Poste introuvable ou ambigu : '+name);usedPosts.add(p.name);return p.id;});
   let slotKinds=row.slot_kinds??undefined,durations=row.durations??undefined;
   // Legacy schedules sometimes described absence hours without per-slot kinds.
   // Preserve the actual time spans, using the existing typed schedule format.
   if(!slotKinds&&row.slots.length&&!timed.has(row.kind))slotKinds=row.slots.map(()=>row.kind);
   if(durations!==undefined){if(!Array.isArray(durations))throw Error('Durées invalides.');durations=durations.map(d=>({kind:d.kind,minutes:d.minutes}));}
   const value=validateDay({userId:p.id,day:row.day,kind:row.kind,slots:row.slots,postIds,...(slotKinds===undefined?{}:{slotKinds}),...(durations===undefined?{}:{durations})},week);
   if(['morning','afternoon','day','full'].includes(row.leave_part))value.leavePart=row.leave_part;
   const key=p.id+':'+value.day;if(Object.hasOwn(entries,key))throw Error('Journée en double.');
   entries[key]=value;usedPeople.add(p.id);
  }catch(e){errors.push(prefix+e.message);}
 }
 return {week,entries,errors,people:usedPeople.size,posts:[...usedPosts].sort(),sourceCount:body.entries.length};
}
export function registerScheduleWeekImport({app,db,auth,ready,admin,csrf,viewUniverse,fail,uploadParser,freshDirectory=false,initialAccessEmail=null}){
 const guard=[auth,ready,admin,viewUniverse('Emplois du temps'),csrf,uploadParser];
 const load=async(q,body,userId,forUpdate=false)=>{
  const week=validWeek(body?.week);
  const [roster,posts,row]=await Promise.all([
    q.query(`SELECT id,name,first_name,last_name FROM users WHERE ${freshDirectory?scalingoActiveDirectoryWhere(1):'active=TRUE'}`,freshDirectory?[initialAccessEmail]:[]),
    q.query('SELECT id,name FROM schedule_posts WHERE active=TRUE'),
    q.query('SELECT draft,published,revision,locked_days FROM schedule_weeks WHERE week=$1::date'+(forUpdate?' FOR UPDATE':''),[week])
  ]);
  const result=normalizeWeekImport(body,roster.rows,posts.rows,fail),existing=row.rows[0];
  const errors=[...result.errors];
  if(existing&&(!empty(existing.draft)||!empty(existing.published)))errors.push('Cette semaine contient déjà des journées : aucun écrasement autorisé.');
  if(locked(existing?.locked_days))errors.push('Cette semaine comporte une journée verrouillée.');
  const revision=existing?.revision??0;
  const fingerprint=errors.length?null:sha({week,entries:result.entries,revision});
  return {...result,errors,revision,fingerprint};
 };
 const visible=p=>({week:p.week,sourceCount:p.sourceCount,matched:Object.keys(p.entries).length,people:p.people,posts:p.posts,errors:p.errors,revision:p.revision,fingerprint:p.fingerprint});
 app.post('/api/schedule/import-week/preview',...guard,async(req,res)=>res.set('Cache-Control','private, no-store').json(visible(await load(db,req.body,req.auth.id))));
 app.post('/api/schedule/import-week/commit',...guard,async(req,res)=>{
  const body=req.body;if(typeof body?.fingerprint!=='string'||!/^([a-f0-9]{64})$/.test(body.fingerprint))throw fail(400,'Effectuez un aperçu avant l’import.');
  const week=validWeek(body.week),client=await db.connect();
  try{
   await client.query('BEGIN');
   // The entire operation is reversible and isolated to the selected draft.
   await client.query("INSERT INTO schedule_weeks(week) VALUES($1::date) ON CONFLICT(week) DO NOTHING",[week]);
   const p=await load(client,body,req.auth.id,true);
   if(p.errors.length||p.fingerprint!==body.fingerprint)throw fail(409,'L’aperçu, les correspondances ou le brouillon ont changé. Aucun import effectué.');
   const r=await client.query("UPDATE schedule_weeks SET draft=$2::jsonb,revision=revision+1 WHERE week=$1::date AND revision=$3 AND draft='{}'::jsonb AND (published IS NULL OR published='{}'::jsonb) RETURNING revision",[week,JSON.stringify(p.entries),p.revision]);
   if(!r.rows.length)throw fail(409,'Le brouillon a changé. Aucun import effectué.');
   await client.query('COMMIT');
   res.set('Cache-Control','private, no-store').json({week,imported:Object.keys(p.entries).length,people:p.people,revision:r.rows[0].revision,published:false});
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
 });
}
