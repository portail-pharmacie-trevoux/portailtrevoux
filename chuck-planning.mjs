// Portail+ operational planning review. No external calls, no planning writes.
// Named operational responsibilities are selected privately by an administrator.
import {freshDirectoryCondition,scalingoActiveDirectoryWhere} from './collaborateurs.mjs';
const directoryFilter=(fresh,parameter=1,ownerEmail=null)=>fresh?' AND ('+(ownerEmail?scalingoActiveDirectoryWhere(parameter):freshDirectoryCondition.replace(/\$1/g,'$'+parameter))+')':'';
const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export const time=t=>typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t)?Number(t.slice(0,2))*60+Number(t.slice(3)):NaN;
const clock=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const period=(a,b)=>clock(a)+'–'+clock(b);
const datePlus=(d,n)=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
export const weekStart=d=>datePlus(d,-(new Date(d+'T12:00:00Z').getUTCDay()+6)%7);
const validDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||'')&&Number.isFinite(Date.parse(d+'T12:00:00Z'))&&new Date(d+'T12:00:00Z').toISOString().slice(0,10)===d;
export function requestedWeek(q,day){
 q=norm(q);let d=q.match(/\b(20\d\d-\d\d-\d\d)\b/)?.[1];
 if(!d){const m=q.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(20\d\d))?\b/);if(m)d=(m[3]||day.slice(0,4))+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');}
 if(!d){const m=q.match(/\b(\d{1,2})\s+(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)(?:\s+(20\d\d))?\b/);if(m){const month=1+['janvier','fevrier','mars','avril','mai','juin','juillet','aout','septembre','octobre','novembre','decembre'].indexOf(m[2]);let year=Number(m[3]||day.slice(0,4));if(!m[3]&&Number(day.slice(5,7))===12&&month===1)year++;d=year+'-'+String(month).padStart(2,'0')+'-'+m[1].padStart(2,'0');}}
 if(d)return validDate(d)?weekStart(d):null;
 const iso=q.match(/\bsemaine\s+(\d{1,2})(?:\s+(20\d\d))?\b/);
 if(iso){const n=Number(iso[1]);if(n<1||n>53)return null;let y=Number(iso[2]||day.slice(0,4));if(!iso[2]&&Number(day.slice(5,7))===12&&n<=4)y++;const start=datePlus(weekStart(y+'-01-04'),7*(n-1));return start<weekStart((y+1)+'-01-04')?start:null;}
 const current=weekStart(day);
 if(/\bsemaine (?:prochaine|suivante)\b/.test(q))return datePlus(current,7);
 if(/\bsemaine (?:derniere|precedente)\b/.test(q))return datePlus(current,-7);
 // Sunday is closed; the next operational week is a useful default.
 return new Date(day+'T12:00:00Z').getUTCDay()===0?datePlus(current,7):current;
}
const postType=v=>{const s=norm(v);if(/\bcomptoir\b/.test(s))return 'counter';if(/controle.*ordo/.test(s))return 'control';if(/commande.*prog/.test(s))return 'orders';if(/grossiste/.test(s))return 'wholesale';return 'other';};
const pharmacist=job=>/\bpharmacien(?:ne)?\b/.test(norm(job));
const preparer=job=>/\bpreparat(?:eur|rice)\b/.test(norm(job));
const hoursDefaults=d=>{const w=new Date(d+'T12:00:00Z').getUTCDay();return w===0?[]:w===6?[[510,750],[870,1110]]:[[510,1170]];};
export const opening=(d,settings={})=>Object.hasOwn(settings.exceptions||{},d)?settings.exceptions[d]:hoursDefaults(d);
const safeId=x=>Number.isSafeInteger(Number(x))&&Number(x)>0?Number(x):null;
export function validatePlanningSettings(body){
 const ordersAssignee=safeId(body?.ordersAssignee),wholesaleAssignee=safeId(body?.wholesaleAssignee);
 if(!ordersAssignee||!wholesaleAssignee)throw Error('Sélectionnez les deux responsables.');
 const exceptions={}; const source=String(body?.exceptionText||'').trim();
 if(source.length>4000)throw Error('Exceptions trop longues.');
 for(const line of source.split('\n').map(l=>l.trim()).filter(Boolean)){
  const [day,...rest]=line.split(/\s+/),value=rest.join(' ').trim();
  if(!validDate(day)||Object.hasOwn(exceptions,day))throw Error('Date invalide ou dupliquée : '+day);
  if(/^(a confirmer|inconnu)$/.test(norm(value))){exceptions[day]=null;continue;}
  if(/^ferme$/.test(norm(value))){exceptions[day]=[];continue;}
  const spans=value.split(/\s*[,;]\s*/).map(s=>s.split(/\s*[-–]\s*/).map(time));
  if(!spans.length||spans.length>3||spans.some((s,i)=>s.length!==2||!s.every(Number.isFinite)||s[0]<450||s[1]>1290||s[0]>=s[1]||(i>0&&spans[i-1][1]>s[0])))throw Error('Horaires invalides pour '+day+'. Exemple : 08:30-18:00.');
  exceptions[day]=spans;
 }
 return {ordersAssignee,wholesaleAssignee,exceptions};
}
export function flatten(rows){
 const days=new Map();
 for(const r of rows||[]){if(!validDate(r.day)||!Array.isArray(r.slots))continue;
  const list=days.get(r.day)||[];
  for(let i=0;i<r.slots.length;i++){
   const [start,end]=Array.isArray(r.slots[i])?r.slots[i]:[],a=time(start),b=time(end);
   if(!Number.isFinite(a)||!Number.isFinite(b)||a<450||b>1290||b<=a||(r.slot_kinds?.[i]||r.kind)!=='travail')continue;
   const id=safeId(r.person);if(!id)continue;
   list.push({a,b,id,name:String(r.name||''),pharmacist:pharmacist(r.job),preparer:preparer(r.job),post:postType(r.posts?.[i])});
  }
  days.set(r.day,list);
 }return days;
}
const active=(slots,a,b)=>slots.filter(s=>s.a<=a&&s.b>=b);
const unique=slots=>new Set(slots.map(s=>s.id)).size;
function targetAt(spans,a,b,overrides={}){
 const span=spans.find(([x,y])=>a>=x&&b<=y);
 if(!span)return {open:false,total:0,counter:0,pharmacists:0};
 const [x,y]=span,edge=a<x+60||b>y-60;
 return {open:true,total:edge?3:0,counter:edge?0:a>=750&&b<=870?3:5,pharmacists:1,...overrides};
}
function edges(slots,spans,a,b){
 return [...new Set([a,b,750,870,...spans.flatMap(([x,y])=>[x,y,x+60,y-60]),...slots.flatMap(s=>[s.a,s.b])].filter(x=>x>=a&&x<=b))].sort((a,b)=>a-b);
}
const stat=s=>({total:unique(s),counter:unique(s.filter(x=>x.post==='counter')),pharmacists:unique(s.filter(x=>x.post==='counter'&&x.pharmacist))});
const missing=(actual,expected)=>Math.max(0,expected-actual);
const mandatory=new Set(['control','orders','wholesale']);
function eligibleExtra(s,kind,config){if(kind==='control')return s.pharmacist;if(kind==='wholesale')return s.preparer||s.id===config.wholesaleAssignee;if(kind==='orders')return s.id===config.ordersAssignee;return false;}
function duration(slots,kind,config,a,b,eligible=true){
 const s=slots.filter(x=>x.post===kind&&(!eligible||eligibleExtra(x,kind,config)));
 const e=[...new Set([a,b,...s.flatMap(x=>[Math.max(x.a,a),Math.min(x.b,b)]).filter(x=>x>=a&&x<=b)])].sort((x,y)=>x-y);
 let n=0,longest=0,run=0;for(let i=0;i<e.length-1;i++){if(active(s,e[i],e[i+1]).length){n+=e[i+1]-e[i];run+=e[i+1]-e[i];longest=Math.max(longest,run);}else run=0;}return {n,longest};
}
function canRelieve(slots,spans,person,a,b,kind){
 const e=edges(slots,spans,a,b);
 for(let i=0;i<e.length-1;i++){
  const x=e[i],y=e[i+1],on=active(slots,x,y),current=on.find(s=>s.id===person);
  if(!current||mandatory.has(current.post)&&current.post!==kind)return false;
  if(current.post!=='counter')continue;
  const target=targetAt(spans,x,y),remaining=stat(on.filter(s=>s.id!==person));
  if(target.open&&(remaining.counter<target.counter||remaining.pharmacists<target.pharmacists))return false;
 }return true;
}
function proposal(slots,spans,kind,config,minutes,a,b){
 const by=new Map(slots.filter(s=>eligibleExtra(s,kind,config)).map(s=>[s.id,s]));
 let best=null;
 for(let from=a;from+minutes<=b;from+=5){
  const to=from+minutes;
  for(const [id,p] of by)if(canRelieve(slots,spans,id,from,to,kind)){
   const existing=duration(slots.filter(s=>s.id===id),kind,config,from,to).n;
   const candidate={name:p.name||'collaborateur habilité',from,to,existing};
   if(!best||existing>best.existing)best=candidate;
   if(existing===minutes)return candidate;
  }
 }
 return best;
}
const personSlot=p=>p.name+' '+period(p.from,p.to);
function candidateText(p){return p?(p.existing?' Étendre le créneau de '+personSlot(p)+' (+'+(p.to-p.from-p.existing)+' min).':' Proposé : '+personSlot(p)+'.'):' À placer avec une personne habilitée sans dégarnir le comptoir.';}
function gaps(slots,spans,templates,day,overrides){
 const out=[];
 const usualScore=(id,a,b)=>templates.reduce((n,t)=>n+(t.days.get(day)||[]).filter(s=>s.id===id&&s.post==='counter').reduce((sum,s)=>sum+Math.max(0,Math.min(s.b,b)-Math.max(s.a,a)),0),0);
 for(const [a,b] of spans){
  const e=edges(slots,spans,a,b);
  for(let i=0;i<e.length-1;i++){
   const x=e[i],y=e[i+1],on=active(slots,x,y),expected=targetAt(spans,x,y,overrides),actual=stat(on);
   const p=missing(actual.pharmacists,expected.pharmacists),c=missing(actual.counter,expected.counter),t=missing(actual.total,expected.total);
   if(!p&&!c&&!t)continue;
   const alt=on.filter(s=>s.post!=='counter'&&!mandatory.has(s.post)&& (p?s.pharmacist:(s.pharmacist||s.preparer)));
   const candidates=t?[]:[...new Map(alt.sort((a,b)=>usualScore(b.id,x,y)-usualScore(a.id,x,y)||a.id-b.id).map(s=>[s.id,s.name])).values()].filter(Boolean).slice(0,3);
   // Ignore irrelevant counts and merge adjacent intervals with the same actionable deficit.
   const key=[p,c,t,candidates.join('|')].join(':');
   const previous=out.at(-1);
   if(previous?.b===x&&previous.key===key){previous.b=y;continue;}
   out.push({a:x,b:y,p,c,t,candidates,key});
  }
 }
 // Repeated actions on non-contiguous intervals are listed once.
 const groups=new Map();
 for(const g of out){const group=groups.get(g.key)||{...g,periods:[]};group.periods.push(period(g.a,g.b));groups.set(g.key,group);}
 return [...groups.values()].sort((a,b)=>Boolean(b.p)-Boolean(a.p)||Boolean(b.t)-Boolean(a.t)||b.c-a.c||a.a-b.a).map(g=>{
  const label=g.p?'PRIORITÉ pharmacien : +'+g.p+' au comptoir'+(g.t?' (+'+g.t+' présence totale, pharmacien inclus)':g.c>g.p?' et +'+(g.c-g.p)+' autre(s) au comptoir':''):g.t?'Présence tous postes : +'+g.t:'Comptoir : +'+g.c;
  const rec=g.t?' Ajuster les présences.':g.candidates.length?' Réaffectation à étudier : '+g.candidates.join(' / ')+'.':g.p?' Réserver un pharmacien.':' Décaler un poste flexible ou ajuster les horaires.';
  return label+' · '+g.periods.join(', ')+'.'+rec;
 });
}
export function reviewWeek(rows,{week,settings={},templateRows=[],overrides={}}){
 const days=flatten(rows),templates=templateRows.map(t=>({name:t.name,days:flatten(t.rows)}));
 const items=[],sections=[];let alerts=0,bestOrders=0,ordersProposal=null,wrongOrders=0,hasWork=false;
 const section=(title,lines)=>{sections.push({title,items:lines});items.push(title,...lines);};
 for(let i=0;i<7;i++){
  const day=datePlus(week,i),spans=opening(day,settings),slots=days.get(day)||[],name=['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'][new Date(day+'T12:00:00Z').getUTCDay()]+' '+day.slice(8)+'/'+day.slice(5,7);
  if(slots.length)hasWork=true;
  const wrong=duration(slots.filter(s=>s.id!==settings.ordersAssignee),'orders',settings,450,1290,false).n;
  const properOrders=duration(slots,'orders',settings,450,1290),best=properOrders.longest;
  wrongOrders+=wrong;bestOrders=Math.max(bestOrders,best);
  if(spans===null){section(name,['Horaires exceptionnels à confirmer ; analyse suspendue.']);continue;}
  if(!spans.length)continue;
  const close=spans.at(-1)[1],open=spans[0][0],checks=gaps(slots,spans,templates,day,overrides);
  if(settings.ordersAssignee){const p=proposal(slots,spans,'orders',settings,240,450,close);if(p&&(!ordersProposal||p.existing>ordersProposal.existing))ordersProposal={day:name,...p};}
  const morningEnd=Math.min(750,close),afternoonStart=750;
  for(const [kind,title,need,start,end] of [
   ['control','Contrôle ordonnances matin',45,450,morningEnd],
   ['control','Contrôle ordonnances après-midi',45,afternoonStart,close],
   ['wholesale','Déballage grossistes matin',60,450,morningEnd],
   ['wholesale','Déballage grossistes après-midi',45,afternoonStart,close]
  ]){
   if(end<=start)continue;
   const got=duration(slots,kind,settings,start,end),wrong=duration(slots.filter(s=>!eligibleExtra(s,kind,settings)),kind,settings,start,end,false).n;
   if(got.n<need){const p=proposal(slots,spans,kind,settings,need,start,end);checks.push(title+' : +'+(need-got.n)+' min ('+got.n+'/'+need+')'+(wrong?' ; habilitation à vérifier':'')+'.'+candidateText(p));}
   else if(wrong)checks.push(title+' : '+wrong+' min hors personne habilitée à vérifier.');
   if(kind==='wholesale'&&start===450&&got.n>=need){
    const early=duration(slots,kind,settings,450,Math.min(open+60,end));
    if(early.n<need){const p=proposal(slots,spans,kind,settings,need,450,Math.min(open+60,end));checks.push('Déballage matin : avancer '+(need-early.n)+' min avant '+clock(open+60)+'.'+candidateText(p));}
   }
  }
  if(checks.length){alerts+=checks.length;section(name+' · '+checks.length+' action(s)',checks);}
  else section(name,['Aucun écart identifié.']);
 }
 if(!hasWork)return {items:[],sections:[],alerts:0,hasWork:false};
 const weekly=[];
 if(!settings.ordersAssignee){weekly.push('Commandes programmées : responsable à sélectionner.');alerts++;}
 else if(bestOrders<240){alerts++;weekly.push('Commandes programmées : +'+(240-bestOrders)+' min ('+bestOrders+'/240 min consécutives). '+(ordersProposal?'Proposé : '+ordersProposal.day+' · '+personSlot(ordersProposal)+'.':'Réserver 4 h consécutives sans dégarnir le comptoir.'));}
 if(wrongOrders&&settings.ordersAssignee){alerts++;weekly.push('Commandes programmées : '+wrongOrders+' min par une autre personne ; vérifier.');}
 if(!settings.wholesaleAssignee){weekly.push('Déballage grossistes : sélectionner la personne habilitée hors préparateurs.');}
 if(weekly.length)section('À prévoir cette semaine',weekly);
 return {items,sections,alerts,hasWork:true};
}
export const planningConfigKey='chuck_planning_rules_v1';
export async function readPlanningSettings(db){const r=(await db.query('SELECT value FROM settings WHERE key=$1',[planningConfigKey])).rows[0];try{return r?JSON.parse(r.value):{};}catch{return {};}}
export const settingsText=settings=>Object.entries(settings.exceptions||{}).map(([d,v])=>d+' '+(v===null?'à confirmer':!v.length?'fermé':v.map(([a,b])=>clock(a)+'-'+clock(b)).join(', '))).join('\n');
export async function planningConfig(db,{fresh=false,userId=null,ownerEmail=null}={}){const s=await readPlanningSettings(db);const {rows}=await db.query('SELECT id,name FROM users WHERE active=TRUE'+directoryFilter(fresh,1,ownerEmail)+' ORDER BY name,id',fresh?[ownerEmail??userId]:[]);return {ordersAssignee:s.ordersAssignee||null,wholesaleAssignee:s.wholesaleAssignee||null,exceptionText:settingsText(s),people:rows.map(r=>({id:Number(r.id),name:r.name}))};}
export async function planningAssignees(db,ids,{fresh=false,userId=null,ownerEmail=null}={}){return (await db.query('SELECT id FROM users WHERE active=TRUE AND id=ANY($1::int[])'+directoryFilter(fresh,2,ownerEmail),fresh?[ids,ownerEmail??userId]:[ids])).rows;}
// Only schedule-related fields, and only the active roster's display name and job.
// SQL maps every non-working slot to "autre", never returning absence reasons.
const rowSelect=`e.value->'slots' AS slots,
 (SELECT jsonb_agg(CASE WHEN COALESCE(e.value->'slotKinds'->>(j.ordinality::int-1),e.value->>'kind')='travail' THEN 'travail' ELSE 'autre' END ORDER BY j.ordinality) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.value->'slots')='array' THEN e.value->'slots' ELSE '[]'::jsonb END) WITH ORDINALITY AS j(val,ordinality)) AS slot_kinds,
 CASE WHEN e.value->>'kind'='travail' THEN 'travail' ELSE 'autre' END AS kind,
 u.id AS person,u.name,u.job,
 (SELECT jsonb_agg(p.name ORDER BY j.ordinality) FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(e.value->'postIds')='array' THEN e.value->'postIds' ELSE '[]'::jsonb END) WITH ORDINALITY AS j(val,ordinality) LEFT JOIN schedule_posts p ON p.id::text=j.val) AS posts`;
export async function loadPlanningWeek(db,week,mode,{fresh=false,userId=null,ownerEmail=null}={}){
 const status=(await db.query("SELECT published_at IS NOT NULL AND COALESCE(published,'{}'::jsonb)<>'{}'::jsonb AS published, draft<>'{}'::jsonb AS has_draft, draft IS DISTINCT FROM published AS different FROM schedule_weeks WHERE week=$1::date",[week])).rows[0];
 if(!status)return {rows:[],mode:'absent'};
 const which=mode==='draft'?'draft':mode==='published'?'published':status.has_draft&&status.different?'draft':status.published?'published':'draft';
 if(which==='published'&&!status.published||which==='draft'&&!status.has_draft)return {rows:[],mode:which};
 const {rows}=await db.query(`SELECT e.value->>'day' AS day,${rowSelect}
 FROM schedule_weeks w CROSS JOIN LATERAL jsonb_each(COALESCE(w.${which},'{}'::jsonb)) e JOIN (SELECT id,name,job FROM users WHERE active=TRUE${directoryFilter(fresh,2,ownerEmail)}) u ON u.id::text=e.value->>'userId' WHERE w.week=$1::date`,fresh?[week,ownerEmail??userId]:[week]);
 return {rows,mode:which,different:status.different,hasDraft:status.has_draft};
}
export async function loadPlanningTemplates(db,week,{fresh=false,userId=null,ownerEmail=null}={}){
 const {rows}=await db.query(`SELECT t.name AS template,(($1::date+(e.value->>'weekday')::int)::text) AS day,${rowSelect}
 FROM schedule_templates t CROSS JOIN LATERAL jsonb_each(t.content) e JOIN (SELECT id,name,job FROM users WHERE active=TRUE${directoryFilter(fresh,2,ownerEmail)}) u ON u.id::text=e.value->>'userId'
 WHERE lower(trim(t.name)) IN ('semaine a','semaine b') AND e.value->>'weekday' ~ '^[0-6]$'`,fresh?[week,ownerEmail??userId]:[week]);
 const mapped=new Map();for(const row of rows){const a=mapped.get(row.template)||[];a.push(row);mapped.set(row.template,a);}
 return [...mapped].map(([name,rows])=>({name,rows}));
}
