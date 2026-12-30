// Named weekly schedule lookup, entirely local. Only schedule display identities
// and working intervals are selected; no absence reasons or employee files.
import {scalingoActiveDirectoryWhere} from './collaborateurs.mjs';
import {requestedWeek,weekStart,time} from './chuck-planning.mjs';
import {timedWorkKinds} from './public/schedule-model.js';

const norm=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const nameKey=value=>norm(value).replace(/[^a-z0-9]+/g,' ').replace(/\s+/g,' ').trim();
const dayPlus=(date,n)=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const dateLabel=date=>date.split('-').reverse().join('/');
const dayLabel=new Intl.DateTimeFormat('fr-FR',{weekday:'long',day:'2-digit',month:'2-digit',timeZone:'UTC'});
const hours=m=>Math.floor(m/60)+' h'+(m%60?' '+String(m%60).padStart(2,'0'):'');
const clock=m=>String(Math.floor(m/60)).padStart(2,'0')+'h'+String(m%60).padStart(2,'0');
const result=(text,items=[])=>({text,source:'Emplois du temps',items});

const planningWords=/\b(?:horaires?|creneaux?|planning|emplois? du temps|heures? (?:de travail|travaillees?)|travaille(?:r|ra|nt|z|s)?)\b/;
const dateWords='janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre';
const datePattern='(?:20\\d{2}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}(?:/20\\d{2})?|\\d{1,2}\\s+(?:'+dateWords+')(?:\\s+20\\d{2})?)';
const dateRE=new RegExp('\\b'+datePattern+'\\b','g');
const explicitDate=new RegExp('\\b'+datePattern+'\\b');
const weekly=/\bsemaine\b/;
const relative=/\b(?:semaine\s+(?:prochaine|suivante|derniere|precedente|actuelle)|cette semaine)\b/;
const numbered=/\bsemaine\s+(\d{1,2})(?:\s+(20\d{2}))?\b/;
const reviewWords=/\b(?:effectifs?|renforts?|sureffectif|sous.effectif|couverture|analyse[rs]?|regles?|recommandations?|organisation|propositions?|panne|ne fonctionne|ne marche|erreur|bloque|probleme|assistance|support|imprimante|contacts?)\b/;
export const modifiesSchedule=q=>planningWords.test(norm(q))&&(/\b(?:modifi(?:e|er|es)|change(?:r|s)?|deplace(?:r)?|efface(?:r)?|supprime(?:r)?|ajoute(?:r)?|annule(?:r)?|valider|publier|enregistre(?:r)?)\b/.test(norm(q))||/^(?:(?:peux.tu|pourrais.tu|merci de)\s+)?(?:publie|valide)\s/.test(norm(q).trim()));
export const containsSchedulePrivateSubject=q=>/\b(?:patients?|ordonnances?|prescriptions?|delivrance|dispensation|commandes?|dossiers?|rh|ressources humaines|salaires?|paie|motif[s]?|maladie|absence[s]? injustifiee[s]?|securite sociale|nss|nir|telephone|email|adresse|fiches?|contrats?)\b/.test(norm(q));

function canonicalPeriod(q){
 return q.replace(/\b(?:sem\.?|s)\s*(?=\d)/g,'semaine ')
  .replace(/\b(20\d{2})-w(\d{1,2})\b/g,'semaine $2 $1')
  .replace(/\bsemaine\s*(?:n[°o.]|numero|no)\s*(?=\d)/g,'semaine ')
  .replace(/\bsemaine\s+(\d{1,2})\s*(?:de|en|[,/–-])\s*(20\d{2})\b/g,'semaine $1 $2')
  .replace(new RegExp('\\b(\\d{1,2})\\s+au\\s+\\d{1,2}\\s+('+dateWords+')(\\s+20\\d{2})?\\b','g'),'$1 $2$3');
}

export function parseWeeklyHoursQuestion(question,day){
 let q=canonicalPeriod(norm(question).replace(/[’']/g,' ')).replace(/\b(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\s+(?=\d)/g,'');
 if(!planningWords.test(q)||reviewWords.test(q))return null;
 const period=weekly.test(q)||explicitDate.test(q);
 // A dated request must not quietly fall back to some unrelated week.
 const reference=numbered.test(q)||explicitDate.test(q)||relative.test(q);
 const hasISO=/\b20\d{2}-w\d{1,2}\b/i.test(question);
 const periodInvalid=period&&!reference;
 // The legacy planning review has a Sunday operational default; explicit
 // "cette semaine" and individual queries refer to the real ISO week.
 let week;
 if(periodInvalid)week=null;
 else if(!period||/\b(?:cette semaine|semaine actuelle)\b/.test(q))week=weekStart(day);
 else{
  // December-to-January shorthand such as "4/1" means the coming January.
  const date=q.match(/\b(\d{1,2})\/(\d{1,2})(?![\d/])\b/);
  const dated= date&&Number(day.slice(5,7))===12&&Number(date[2])===1?q.replace(date[0],date[0]+'/'+(Number(day.slice(0,4))+1)):q;
  week=requestedWeek(dated,day);
 }
 const requestedMode=/\bbrouillon\b/.test(q)?'draft':/\bpublie(?:e|s|es)?\b/.test(q)?'published':null;
 const self=/\b(?:mes (?:horaires?|creneaux?|heures?)|mon (?:planning|emploi du temps)|je travaille(?:rai)?|mes jours de travail)\b/.test(q);
 // Do not change the existing undated "Mes horaires" shortcut.
 if(self&&!period&&!hasISO&&!/\btravaille(?:r|ra|nt|z|s)?\b/.test(q))return null;
 if(self)return {week,self:true,mode:requestedMode,target:''};
 // Remove only recognized dates and request boilerplate, not words within
 // a person's name (for instance "Le Gall" or "de la Cruz").
 let target=q.replace(/\b(?:cette\s+|la\s+)?semaine\s+(?:prochaine|suivante|derniere|precedente|actuelle|\d{1,2}(?:\s+20\d{2})?|[ab]\b)/g,' ')
  .replace(/\bcette semaine\b/g,' ')
  .replace(new RegExp('\\b(?:du|le|au|a partir du)\\s+'+datePattern+'\\b','g'),' ')
  .replace(dateRE,' ')
  .replace(/\b(?:cette|la)?\s*semaine(?:\s+du)?\b/g,' ')
  .replace(/\b(?:brouillon|publie(?:e|s|es)?|s il te plait|s il vous plait|merci|stp|svp)\b/g,' ')
  .replace(/[?!,;:.()]+/g,' ').replace(/\s+/g,' ').trim();
 // Strip dangling connectors left by a removed period.
 target=target.replace(/(?:\s+(?:pour la|pour le|pour|du|au|de la|dans la|sur la|la|le|en|sur))+$/,'').trim();
 const label='(?:horaires?|creneaux?|planning|emplois? du temps|heures? de travail|heures? travaillees?)';
 let name='';
 const after=target.match(new RegExp('\\b'+label+'(?: de travail)?\\s+(.+)$'));
 if(after)name=after[1];
 else{
  const afterVerb=target.match(/\b(?:travaille|travaillera|travaillent)\s+(.+)$/);
  const beforeVerb=target.match(/^(?:quand\s+|quels jours\s+|a quelle heure\s+|est ce que\s+|est-ce que\s+|combien d heures\s+)?(.+?)\s+(?:travaille|travaillera)(?:\s+(?:quand|comment|combien|quels jours))?$/);
  const beforeLabel=target.match(new RegExp('^(.+?)\\s+'+label+'$'));
  if(afterVerb&&!/^(?:quand|comment|combien|quels jours)$/.test(afterVerb[1]))name=afterVerb[1];
  else if(beforeVerb)name=beforeVerb[1];
  else if(beforeLabel)name=beforeLabel[1];
 }
 name=name.replace(/^(?:de |du |d |pour )/,'').replace(/^(?:(?:le|la|un|une)\s+)?(?:collaborateur|collaboratrice)\s+/,'').replace(/\s+(?:sur|pour|dans|de|du|au|la)$/,'').trim();
 // Generic undated planning questions keep their existing behavior. A named
 // question or a dated question never falls back to the signed-in user.
 // A leftover question phrase is not a name.
 if(/^(?:quels?|quelles?|quelle|les|le|la|de|du|d|pour|de travail|cette|ma|mon|mes|donne moi|montre moi)$/.test(name)||/^(?:quel(?:le)?s? (?:sont|est)|donne moi|montre moi|affiche|je voudrais|peux tu|pourrais tu)\b/.test(name))name='';
 if(!name&&!period&&!hasISO)return null;
 return {week,self:false,mode:requestedMode,target:nameKey(name)};
}

export function resolveWeeklyPerson(people,target){
 const key=nameKey(target),matches=[];
 if(!key)return matches;
 for(const p of people){
  const first=nameKey(p.first_name),last=nameKey(p.last_name),full=nameKey(p.name);
  const aliases=new Set([full,first,last]);
  if(first&&last){aliases.add(first+' '+last);aliases.add(last+' '+first);}
  else if(full){const parts=full.split(' ');if(parts.length>1){aliases.add(parts[0]);aliases.add(parts.at(-1));}}
  if(aliases.has(key))matches.push(p);
 }
 return matches;
}

export function formatWeeklyIntervals(rows,week){
 const allowed=new Set(timedWorkKinds),byDay=new Map(),end=dayPlus(week,7);
 for(const row of rows){
  if(typeof row.day!=='string'||row.day<week||row.day>=end||!allowed.has(row.kind)||!Array.isArray(row.slot)||row.slot.length!==2)continue;
  const [a,b]=row.slot.map(time);
  if(!Number.isFinite(a)||!Number.isFinite(b)||a<450||b>1290||b<=a)continue;
  const spans=byDay.get(row.day)||[];spans.push([a,b]);byDay.set(row.day,spans);
 }
 let total=0;
 const items=Array.from({length:7},(_,i)=>{
  const day=dayPlus(week,i),merged=[];
  for(const [a,b] of (byDay.get(day)||[]).sort((a,b)=>a[0]-b[0])){
   const previous=merged.at(-1);
   if(previous&&a<=previous[1])previous[1]=Math.max(previous[1],b);
   else merged.push([a,b]);
  }
  total+=merged.reduce((sum,[a,b])=>sum+b-a,0);
  return dayLabel.format(new Date(day+'T12:00:00Z'))+' : '+(merged.length?merged.map(([a,b])=>clock(a)+'–'+clock(b)).join(' · '):'Aucun créneau de travail renseigné');
 });
 return {items,total};
}

export async function answerWeeklyHours(db,user,request,{fresh=false,ownerEmail=null}={}){
 const {week,mode,self,target}=request;
 if(!week)return result('Précisez une semaine valide, par exemple « Horaires de [prénom] semaine 1 de 2027 ».');
 if(!self&&!target)return result('Pour quel collaborateur souhaitez-vous connaître les horaires ? Indiquez son prénom ou son nom, et la semaine.');
 if(mode==='draft'&&user.role!=='admin')return result('Seul un administrateur peut consulter les brouillons. Demandez les horaires du planning publié.');
 let person={id:user.id,name:null};
 if(!self){
  const {rows}=await db.query('SELECT id,name,first_name,last_name FROM users WHERE '+(fresh?scalingoActiveDirectoryWhere(1):'active=TRUE')+' ORDER BY name,id',fresh?[ownerEmail]:[]);
  const matches=resolveWeeklyPerson(rows,target);
  if(matches.length!==1)return result(matches.length?'Plusieurs collaborateurs correspondent. Précisez le prénom et le nom de famille.':'Je n’ai trouvé aucun collaborateur actif correspondant. Vérifiez le prénom et le nom.');
  person=matches[0];
 }
 const dateRange='du '+dateLabel(week)+' au '+dateLabel(dayPlus(week,6));
 // For an employee neither the status query nor the slots query mentions draft.
 const admin=user.role==='admin';
 const status=(await db.query('SELECT published_at IS NOT NULL AS published'+(admin?", COALESCE(draft,'{}'::jsonb)<>'{}'::jsonb AS has_draft":'')+' FROM schedule_weeks WHERE week=$1::date',[week])).rows[0];
 const which=admin&&(mode==='draft'||(!mode&&!status?.published&&status?.has_draft))?'draft':'published';
 const personLabel=self?'Votre planning':('Planning de '+person.name);
 if(!status||(which==='draft'?!status.has_draft:!status.published))return result(personLabel+' : aucun planning '+(which==='draft'?'en brouillon':'publié')+' pour la semaine '+dateRange+'.');
 const kind="COALESCE(e.value->'slotKinds'->>(j.ordinality::int-1),e.value->>'kind')";
 const {rows}=await db.query(`SELECT e.value->>'day' AS day,j.val AS slot,${kind} AS kind
 FROM schedule_weeks w CROSS JOIN LATERAL jsonb_each(COALESCE(w.${which},'{}'::jsonb)) e
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.value->'slots')='array' THEN e.value->'slots' ELSE '[]'::jsonb END) WITH ORDINALITY AS j(val,ordinality)
 WHERE w.week=$1::date AND e.value->>'userId'=$2::text${which==='published'?' AND w.published_at IS NOT NULL':''}
 AND ${kind} IN ('travail','formation','ecole_cfa','reunion')
 ORDER BY e.value->>'day',j.ordinality`,[week,person.id]);
 const data=formatWeeklyIntervals(rows,week);
 return result(personLabel+' — semaine '+dateRange+' · '+(which==='draft'?'BROUILLON, non définitif':'PLANNING PUBLIÉ')+'. Total des créneaux de travail : '+hours(data.total)+'. Les motifs d’absence ne sont pas consultés.',data.items);
}
