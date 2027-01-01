import {createHash} from 'node:crypto';
const format='portailplus-referents-render-2026-v1';
const normalized=value=>String(value??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').replace(/[’‘]/g,"'").trim().replace(/\s+/g,' ').toLowerCase();
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const goodText=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
const iconMime=bytes=>{
 if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'image/png';
 if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
 if(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP')return 'image/webp';
 return null;
};
export function validateServiceHistoryBundle(bundle,fail){
 const invalid=message=>{throw fail(400,message);};
 if(!bundle||bundle.format!==format||!Array.isArray(bundle.records)||!bundle.records.length||bundle.records.length>100)invalid('Sélectionnez un export des référents Render 2026 valide.');
 const seen=new Set();
 return bundle.records.map(raw=>{
  if(!raw||!goodText(raw.service,200)||!goodText(raw.collaborator,300))invalid('Service ou référent absent de l’export.');
  const service=raw.service.trim(),collaborator=raw.collaborator.trim(),key=normalized(service)+'\u0000'+normalized(collaborator);
  if(seen.has(key))invalid('Fiche en doublon dans l’export : '+service);
  seen.add(key);
  let icon=null,evaluation=null;
  if(raw.icon!==null&&raw.icon!==undefined){
   const {data,type,md5}=raw.icon;
   if(typeof data!=='string'||!data.length||data.length>2800000||data.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(data)||!['image/png','image/jpeg','image/webp'].includes(type)||typeof md5!=='string'||!/^[a-f0-9]{32}$/i.test(md5))invalid('Icône invalide : '+service);
   const bytes=Buffer.from(data,'base64');
   if(!bytes.length||bytes.length>2*1024*1024||bytes.toString('base64')!==data||iconMime(bytes)!==type||createHash('md5').update(bytes).digest('hex')!==md5.toLowerCase())invalid('Icône altérée ou format invalide : '+service);
   icon={type,bytes,md5:md5.toLowerCase()};
  }
  if(raw.evaluation!==null&&raw.evaluation!==undefined){
   const {year,evaluatedAt,evaluator,missionScores}=raw.evaluation;
   if(year!==2026||typeof evaluatedAt!=='string'||!Number.isFinite(Date.parse(evaluatedAt))||new Date(evaluatedAt).toISOString()!==evaluatedAt||!Array.isArray(missionScores)||missionScores.length>200||missionScores.some(score=>!score||!goodText(score.mission,5000)||!Number.isInteger(score.percent)||score.percent<0||score.percent>100)||!(evaluator===null||goodText(evaluator,300)))invalid('Évaluation 2026 invalide : '+service);
   // Preserve the actual date and mission descriptions, including legacy missions.
   evaluation={evaluatedAt,evaluator,missionScores:missionScores.map(({mission,percent})=>({mission,percent}))};
  }
  if(!icon&&!evaluation)invalid('Aucune donnée à reprendre : '+service);
  return {service,collaborator,icon,evaluation};
 });
}
const targetsSql=`SELECT s.id,s.service,s.revision,COALESCE(u.name,s.collaborator_name) AS person_name,
 (s.icon_content IS NOT NULL) AS has_icon,
 EXISTS(SELECT 1 FROM quality_service_evaluations e WHERE e.service_id=s.id AND e.year=2026) AS has_evaluation
 FROM quality_services s LEFT JOIN users u ON u.id=s.collaborator_id ORDER BY s.id`;
export async function planServiceHistoryImport(db,records){
 const targets=(await db.query(targetsSql)).rows;
 const users=(await db.query('SELECT id,name,active FROM users ORDER BY id')).rows;
 const rows=records.map(record=>{
  const matches=targets.filter(row=>normalized(row.service)===normalized(record.service)&&normalized(row.person_name)===normalized(record.collaborator));
  const target=matches.length===1?matches[0]:null;
  const evaluatorMatches=record.evaluation?.evaluator?users.filter(u=>normalized(u.name)===normalized(record.evaluation.evaluator)):[],active=evaluatorMatches.filter(u=>u.active);
  const evaluator=active.length===1?active[0]:evaluatorMatches.length===1?evaluatorMatches[0]:null;
  const icon=record.icon?(target?(target.has_icon?'present':'add'):'unmatched'):'absent';
  const evaluation=record.evaluation?(target?(target.has_evaluation?'present':'add'):'unmatched'):'absent';
  return {service:record.service,collaborator:record.collaborator,targetId:target?.id??null,revision:target?.revision??null,icon,evaluation,evaluatorId:evaluator?.id??null,evaluatorMatched:!!evaluator,match:matches.length===1?'matched':matches.length?'ambiguous':'unmatched'};
 });
 // Includes the actual input data (rather than only the service names) and the
 // current destination revisions. Stale previews require another comparison.
 const input=records.map(record=>({service:record.service,collaborator:record.collaborator,icon:record.icon?{type:record.icon.type,sha256:createHash('sha256').update(record.icon.bytes).digest('hex')}:null,evaluation:record.evaluation}));
 const fingerprint=hash({input,rows});
 const counts={icons:rows.filter(r=>r.icon==='add').length,evaluations:rows.filter(r=>r.evaluation==='add').length,preservedIcons:rows.filter(r=>r.icon==='present').length,preservedEvaluations:rows.filter(r=>r.evaluation==='present').length,unmatched:rows.filter(r=>r.match!=='matched').length};
 return {rows,counts,fingerprint};
}
export function registerServiceHistoryImport({app,db,write,uploadParser,fail}){
 app.post('/api/quality/services/import-render-history',...write,uploadParser,async(req,res)=>{
  const b=req.body;
  if(!b||!['preview','apply'].includes(b.action))throw fail(400,'Choisissez Aperçu ou Importer.');
  const records=validateServiceHistoryBundle(b.bundle,fail);
  if(b.action==='preview'){
   const plan=await planServiceHistoryImport(db,records);
   return res.set('Cache-Control','private, no-store').json(plan);
  }
  if(typeof b.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(b.fingerprint))throw fail(400,'Vérifiez d’abord l’aperçu de l’import.');
  const client=await db.connect();
  try{
   await client.query('BEGIN');
   await client.query("SET LOCAL lock_timeout='5s'");
   // Serialize against service edits and annual evaluation writes. No source
   // account ids or service ids are ever used as destination ids.
   await client.query('LOCK TABLE quality_services IN SHARE ROW EXCLUSIVE MODE');
   await client.query('LOCK TABLE quality_service_evaluations IN SHARE ROW EXCLUSIVE MODE');
   const plan=await planServiceHistoryImport(client,records);
   if(plan.fingerprint!==b.fingerprint)throw fail(409,'Les fiches ont changé depuis l’aperçu. Vérifiez à nouveau les correspondances.');
   let icons=0,evaluations=0;
   for(let i=0;i<plan.rows.length;i++){
    const row=plan.rows[i],record=records[i];
    if(row.icon==='add'){
     const changed=await client.query('UPDATE quality_services SET icon_content=$2,icon_type=$3,icon_version=icon_version+1,revision=revision+1 WHERE id=$1 AND icon_content IS NULL RETURNING id',[row.targetId,record.icon.bytes,record.icon.type]);
     if(!changed.rows.length)throw fail(409,'Une icône a changé. Vérifiez de nouveau l’aperçu.');
     icons++;
    }
    if(row.evaluation==='add'){
     const changed=await client.query('INSERT INTO quality_service_evaluations(service_id,year,evaluated_at,evaluated_by,mission_scores) VALUES($1,2026,$2,$3,$4::jsonb) ON CONFLICT(service_id,year) DO NOTHING RETURNING service_id',[row.targetId,record.evaluation.evaluatedAt,row.evaluatorId,JSON.stringify(record.evaluation.missionScores)]);
     if(!changed.rows.length)throw fail(409,'Une évaluation a changé. Vérifiez de nouveau l’aperçu.');
     if(row.icon!=='add')await client.query('UPDATE quality_services SET revision=revision+1 WHERE id=$1',[row.targetId]);
     evaluations++;
    }
   }
   await client.query('COMMIT');
   res.set('Cache-Control','private, no-store').json({ok:true,icons,evaluations,unmatched:plan.counts.unmatched});
  }catch(error){await client.query('ROLLBACK');throw error;}
  finally{client.release();}
 });
}
