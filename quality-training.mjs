import {scalingoActiveDirectoryWhere} from './collaborateurs.mjs';
const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export const isTrainingProfession=job=>/^(?:pharmacien(?:ne)?|preparateur|preparatrice)(?:$| (?:cienne|ne|trice|en pharmacie|en officine|adjoint|titulaire)\b)/.test(normalize(String(job||'')));
export function parseTrainingAttestation(doc){
 if(doc.training_title&&doc.training_date&&['Classique','DPC'].includes(doc.training_kind)){
  const date=String(doc.training_date).slice(0,10);if(!/^20\d{2}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T12:00:00Z'))||new Date(date+'T12:00:00Z').toISOString().slice(0,10)!==date)return null;
  return {title:doc.training_title,date,kind:doc.training_kind,ownerId:Number(doc.owner_id),key:normalize(doc.training_title)};
 }
 const match=/^Attestation (DPC|de formation) — (.+) — (\d{2})\/(\d{2})\/(\d{4})$/.exec(doc.title||'');if(!match)return null;
 const [,kind,title,day,month,year]=match,date=`${year}-${month}-${day}`,parsed=new Date(date+'T12:00:00Z');
 if(!Number.isFinite(+parsed)||parsed.toISOString().slice(0,10)!==date)return null;
 return {title,date,kind:kind==='DPC'?'DPC':'Classique',ownerId:Number(doc.owner_id),key:normalize(title)};
}
export function trainingOverview(people,documents,year,today){
 const parsed=documents.map(parseTrainingAttestation).filter(Boolean),rows=people.map(person=>{
  // Group the same course's classic and DPC certificates within a quarter.
  // Classic completion dates take precedence over DPC administrative period end dates.
  const groups=new Map();for(const f of parsed.filter(f=>f.ownerId===person.id&&f.date.slice(0,4)===String(year)&&f.date<=today)){
   const key=Math.floor((Number(f.date.slice(5,7))-1)/3)+'|'+f.key;let group=groups.get(key);
   if(!group){group={title:f.title,date:f.date,kinds:new Set(),classicDate:null};groups.set(key,group);}group.kinds.add(f.kind);
   if(f.kind==='Classique'&&(!group.classicDate||f.date<group.classicDate))group.classicDate=f.date;
   if(f.date<group.date)group.date=f.date;
  }
  const courses=[...groups.values()].map(f=>({title:f.title,date:f.classicDate||f.date,kinds:[...f.kinds].sort()})).sort((a,b)=>a.date.localeCompare(b.date));
  const quarters=Array.from({length:4},(_,q)=>{const end=new Date(Date.UTC(year,q*3+3,0)).toISOString().slice(0,10),start=`${year}-${String(q*3+1).padStart(2,'0')}-01`,list=courses.filter(f=>f.date>=start&&f.date<=end);return {number:q+1,count:list.length,status:list.length?'done':start>today?'future':end<today?'missed':'pending',end};});
  return {id:person.id,name:person.name,quarters,courses,months:Array.from({length:12},(_,i)=>courses.filter(f=>Number(f.date.slice(5,7))===i+1))};
 });
 return {year,today,people:rows,unrecognized:documents.filter(d=>!parseTrainingAttestation(d)).length};
}
// Scalingo may still use the original RH schema. Inspect only column metadata,
// never load the contents of personal documents or attempt a production migration.
const trainingMetadataColumns=['training_title','training_date','training_kind'];
const importRequirements={
 hr_documents:['training_title','training_date','training_kind','training_verified_by','training_verified_at'],
 training_attestation_imports:['id','owner_id','added_by','file_name','file_type','file_content','file_hash','proposal','expires_at'],
 training_attestation_reads:['user_id','requested_at']
};
const legacyTrainingQuery="SELECT owner_id,title FROM hr_documents WHERE active=TRUE AND scope='personal' AND owner_id=ANY($1::int[]) AND title LIKE 'Attestation%'";
export async function readTrainingMetadata(db,ids,structuredFields){
 if(!structuredFields)return {documents:(await db.query(legacyTrainingQuery,[ids])).rows,importAvailable:false,metadataMode:'titles'};
 const columns=(await db.query("SELECT table_name,column_name,data_type FROM information_schema.columns WHERE table_schema=current_schema() AND table_name IN ('hr_documents','training_attestation_imports','training_attestation_reads')")).rows;
 const available=new Map(columns.map(c=>[c.table_name+'.'+c.column_name,c.data_type]));
 const field=name=>available.has('hr_documents.'+name);
 // Preserve every available structured field. SQL expressions are selected from
 // fixed names, not from externally supplied schema or document values.
 const dateType=available.get('hr_documents.training_date')||'';
 const dateExpression=field('training_date')?(/^(date|timestamp)/.test(dateType)?"to_char(training_date,'YYYY-MM-DD')":"training_date::text"):'NULL::text';
 const fields=[field('training_title')?'training_title::text':'NULL::text',dateExpression,field('training_kind')?'training_kind::text':'NULL::text'].map((value,index)=>value+' AS '+trainingMetadataColumns[index]).join(',');
 const fullMetadata=trainingMetadataColumns.every(field);
 const importAvailable=Object.entries(importRequirements).every(([table,names])=>names.every(name=>available.has(table+'.'+name)))&&dateType==='date';
 const predicate=field('training_date')?"(training_date IS NOT NULL OR title LIKE 'Attestation%')":"title LIKE 'Attestation%'";
 try{
  const documents=(await db.query(`SELECT owner_id,title,${fields} FROM hr_documents WHERE active=TRUE AND scope='personal' AND owner_id=ANY($1::int[]) AND ${predicate}`,[ids])).rows;
  return {documents,importAvailable,metadataMode:fullMetadata?'structured':'titles'};
 }catch(error){
  if(error.code!=='42703')throw error;
  // A concurrent schema change must not leave the report unavailable. The
  // fallback keeps the same ownership restriction and uses dated RH titles.
  console.warn('Training metadata columns unavailable:',error.code);
  return {documents:(await db.query(legacyTrainingQuery,[ids])).rows,importAvailable:false,metadataMode:'titles'};
 }
}
export function registerQualityTraining({app,db,auth,ready,viewUniverse,fail,structuredFields=false,now=()=>new Date(),freshDirectory=false,initialAccessEmail=null}){
 app.get('/api/quality/training',auth,ready,viewUniverse("Outils d'aide à la démarche qualité"),async(req,res)=>{
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now()).map(p=>[p.type,p.value])),today=parts.year+'-'+parts.month+'-'+parts.day;
  const year=Number(req.query.year??parts.year);if(!Number.isInteger(year)||year<2025||year>Number(parts.year))throw fail(400,'Choisissez une année entre 2025 et l’année en cours.');
  const isAdmin=req.auth.role==='admin';
  const owners=(await db.query(`SELECT id,name,job FROM users WHERE ${freshDirectory?scalingoActiveDirectoryWhere(3):'active=TRUE'} AND ($1::boolean OR id=$2) ORDER BY lower(last_name),lower(first_name),id`,[isAdmin,req.auth.id,...(freshDirectory?[initialAccessEmail]:[])])).rows,people=owners.filter(person=>isTrainingProfession(person.job));
  const {documents,importAvailable,metadataMode}=await readTrainingMetadata(db,people.map(p=>p.id),structuredFields);
  res.set('Cache-Control','no-store').json({...trainingOverview(people,documents,year,today),isAdmin,importAvailable,metadataMode,importOwners:owners.filter(p=>isAdmin||p.id===req.auth.id).map(p=>({id:p.id,name:p.name})),currentUserId:req.auth.id});
 });
}
