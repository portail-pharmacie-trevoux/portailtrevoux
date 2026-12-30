import {scalingoActiveDirectoryWhere} from './collaborateurs.mjs';
import {validateProcedureFile} from './procedure-files.mjs';
import {laboratoryNameKey,parseLaboratoryWorkbook} from './laboratory-workbook.mjs';
import express from 'express';
import {exportLaboratories} from './laboratories-export.mjs';
import {canModify} from './security.mjs';
import {emailValid,sameMailAccount} from './invitations.mjs';
const limits={conditions:4000,franco:1000,commercialName:160,commercialRole:160,commercialEmail:254,commercialPhone:50,commercialMobile:50,labAddress:500,labPhone:50,labEmail:254,labWebsite:500,orderEmail:254,customerNumber:100,notes:4000};
export function validateLaboratory(body,fail){
 if(!body||typeof body.name!=='string'||!body.name.trim()||body.name.trim().length>160)throw fail(400,'Renseignez le nom du laboratoire (160 caractères maximum).');
 if(!['pharmacie','groupement'].includes(body.orderMode))throw fail(400,'Choisissez Pharmacie ou Groupement.');
 const responsibleId=body.orderMode==='pharmacie'?Number(body.responsibleId):null;
 if(body.orderMode==='pharmacie'&&(!Number.isSafeInteger(responsibleId)||responsibleId<1))throw fail(400,'Choisissez le collaborateur responsable.');
 const details={};for(const [key,max] of Object.entries(limits)){const value=body[key]??'';if(typeof value!=='string'||value.trim().length>max)throw fail(400,'Champ trop long ou invalide : '+key);details[key]=value.trim();}
 for(const key of ['commercialEmail','labEmail','orderEmail'])if(details[key]&&!/^[^\s<>"\r\n]+@[^\s<>"\r\n]+\.[^\s<>"\r\n]+$/.test(details[key]))throw fail(400,'Adresse e-mail invalide.');
 if(details.labWebsite){try{const url=new URL(details.labWebsite);if(!['https:','http:'].includes(url.protocol)||url.username||url.password)throw Error();}catch{throw fail(400,'Le site internet doit commencer par https:// ou http://.');}}
 const conditionsYear=body.conditionsYear==null||body.conditionsYear===''?null:Number(body.conditionsYear);if(conditionsYear!==null&&(!Number.isInteger(conditionsYear)||conditionsYear<2000||conditionsYear>2100))throw fail(400,'Choisissez une année civile entre 2000 et 2100.');details.conditionsYear=conditionsYear;
 return {name:body.name.trim(),orderMode:body.orderMode,responsibleId,details};
}
export function conditionsWithHistory(details,previous={}){const history={...(previous.conditionsHistory||{})};if(previous.conditions||previous.franco){const key=previous.conditionsYear?String(previous.conditionsYear):'non-datees';history[key]={...history[key],year:previous.conditionsYear||null,conditions:previous.conditions||'',franco:previous.franco||''};}if(details.conditions||details.franco){const key=details.conditionsYear?String(details.conditionsYear):'non-datees';history[key]={...history[key],year:details.conditionsYear,conditions:details.conditions,franco:details.franco};}return {...details,conditionsHistory:history};}
export function registerLaboratories({app,db,auth,ready,csrf,viewUniverse,fail,publish,mailer,adminWrites=false,editUniverse,freshDirectory=false,initialAccessEmail=null}){
 const access=viewUniverse('Laboratoires'),guard=[auth,ready,access,csrf,editUniverse?editUniverse('Laboratoires'):(req,res,next)=>adminWrites&&req.auth.role!=='admin'?next(fail(403,'Modification réservée aux administrateurs.')):next()];
 const rowSQL='SELECT l.id,l.name,l.order_mode,l.responsible_id,l.details,l.revision,l.logo_version,u.name AS responsible_name FROM laboratories l LEFT JOIN users u ON u.id=l.responsible_id';
 const clean=r=>({id:r.id,name:r.name,orderMode:r.order_mode,responsibleId:r.responsible_id,responsibleName:r.responsible_name,revision:r.revision,logoVersion:r.logo_version||0,...r.details});
 app.get('/api/laboratories',auth,ready,access,async(req,res)=>res.json((await db.query(rowSQL+" WHERE NOT (l.details ? 'directoryRemovedAt') ORDER BY lower(l.name),l.id")).rows.map(clean)));
 app.get('/api/laboratories/export.xlsx',auth,ready,access,async(req,res)=>{
  if(req.auth.role!=='admin')throw fail(403,'Export réservé aux administrateurs.');
  const rows=(await db.query("SELECT l.id,l.name,l.order_mode,l.responsible_id,l.details,u.name AS responsible_name,COALESCE((SELECT json_agg(json_build_object('title',d.title,'file_name',d.file_name) ORDER BY d.created_at DESC,d.id DESC) FROM laboratory_documents d WHERE d.laboratory_id=l.id),'[]'::json) AS documents FROM laboratories l LEFT JOIN users u ON u.id=l.responsible_id WHERE NOT (l.details ? 'directoryRemovedAt') ORDER BY lower(l.name),l.id")).rows;
  res.set('Cache-Control','no-store').type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment('PortailPlus-laboratoires-'+new Date().toISOString().slice(0,10)+'.xlsx').send(exportLaboratories(rows));
 });
 app.get('/api/laboratories/responsibles',auth,ready,access,async(req,res)=>res.json((await db.query(freshDirectory?`SELECT id,name FROM users WHERE ${scalingoActiveDirectoryWhere(1)} ORDER BY last_name,first_name,id`:'SELECT id,name FROM users WHERE active=TRUE ORDER BY last_name,first_name,id',freshDirectory?[initialAccessEmail]:[])).rows));
 app.post('/api/laboratories/:id/email',...guard,async(req,res)=>{
  if(adminWrites&&req.auth.role!=='admin')throw fail(403,'Envoi depuis la pharmacie réservé à l’administrateur.');
  const b=req.body,id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1||typeof b?.subject!=='string'||!b.subject.trim()||b.subject.length>200||/[\r\n\x00]/.test(b.subject)||typeof b.text!=='string'||!b.text.trim()||b.text.length>6000||typeof b.requestId!=='string'||!/^[a-f0-9-]{36}$/i.test(b.requestId))throw fail(400,'Renseignez un objet (200 caractères) et un message (6 000 caractères maximum).');
  const lab=(await db.query('SELECT details FROM laboratories WHERE id=$1',[id])).rows[0];if(!lab)throw fail(404,'Laboratoire introuvable.');const contact=b.contact??'commercial';if(!['commercial','laboratory'].includes(contact))throw fail(400,'Contact invalide.');const label=contact==='laboratory'?'laboratoire':'commercial',email=lab.details[contact==='laboratory'?'labEmail':'commercialEmail'];if(!emailValid(email))throw fail(400,'Renseignez l’e-mail du '+label+' dans sa fiche.');if(b.email!==email)throw fail(409,'L’adresse du '+label+' a changé. Rechargez la fiche.');
  const status=await mailer.status();if(!sameMailAccount(status.sender,'pharmacie.trevoux@gmail.com')||!status.connected)throw fail(409,'Connectez Gmail depuis la page Collaborateurs pour envoyer depuis pharmacie.trevoux@gmail.com.');
  const claimed=(await db.query("INSERT INTO laboratory_emails(request_id,laboratory_id,operator_id,sent_to,status) VALUES($1,$2,$3,$4,'sending') ON CONFLICT(request_id) DO NOTHING RETURNING request_id",[b.requestId,id,req.auth.id,email])).rows[0];if(!claimed){const prior=(await db.query('SELECT status FROM laboratory_emails WHERE request_id=$1 AND operator_id=$2 AND laboratory_id=$3',[b.requestId,req.auth.id,id])).rows[0];if(prior?.status==='sent')return res.json({ok:true,email});throw fail(409,'Cet envoi est déjà en cours ou doit être vérifié dans Gmail avant toute nouvelle tentative.');}
  try{const messageId=await mailer.sendText({email,subject:b.subject.trim(),text:b.text.trim()});await db.query("UPDATE laboratory_emails SET status='sent',sent_at=now(),message_id=$2 WHERE request_id=$1",[b.requestId,messageId]);res.json({ok:true,email});}catch(e){await db.query('UPDATE laboratory_emails SET status=$2 WHERE request_id=$1',[b.requestId,e.status===409?'failed':'uncertain']);throw e;}
 });
 app.get('/api/laboratories/:id/logo',auth,ready,access,async(req,res)=>{
  const row=(await db.query('SELECT logo_type,logo_content FROM laboratories WHERE id=$1',[req.params.id])).rows[0];if(!row?.logo_content)throw fail(404,'Logo introuvable.');res.type(row.logo_type).send(row.logo_content);
 });
 app.post('/api/laboratories/:id/logo',...guard,express.json({limit:'3mb'}),async(req,res)=>{
  const raw=req.body?.fileData;if(typeof raw!=='string'||!raw||raw.length>Math.ceil(2*1024*1024/3)*4||raw.length%4!==0||! /^[A-Za-z0-9+/]+={0,2}$/.test(raw))throw fail(400,'Choisissez une image PNG, JPEG ou WebP de 2 Mo maximum.');
  if(!Number.isSafeInteger(req.body.revision)||req.body.revision<1)throw fail(400,'Actualisez la fiche avant de remplacer le logo.');
  const bytes=Buffer.from(raw,'base64');if(bytes.toString('base64')!==raw)throw fail(400,'Le logo n’a pas pu être lu.');if(!bytes.length||bytes.length>2*1024*1024)throw fail(400,'Le logo doit peser au maximum 2 Mo.');
  let type;if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))type='image/png';else if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)type='image/jpeg';else if(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP')type='image/webp';else throw fail(400,'Format du logo invalide : PNG, JPEG ou WebP attendu.');
  const row=(await db.query('UPDATE laboratories SET logo_content=$2,logo_type=$3,logo_version=logo_version+1,revision=revision+1,updated_at=now(),updated_by=$4 WHERE id=$1 AND revision=$5 RETURNING id',[req.params.id,bytes,type,req.auth.id,req.body.revision])).rows[0];if(!row)throw fail(409,'La fiche a changé. Actualisez-la avant de remplacer le logo.');res.json({ok:true});
 });
 app.delete('/api/laboratories/:id/logo',...guard,async(req,res)=>{const row=(await db.query('UPDATE laboratories SET logo_content=NULL,logo_type=NULL,logo_version=0,revision=revision+1,updated_at=now(),updated_by=$2 WHERE id=$1 AND revision=$3 RETURNING id',[req.params.id,req.auth.id,req.body.revision])).rows[0];if(!row)throw fail(409,'La fiche a changé. Actualisez-la.');res.json({ok:true});});
 app.get('/api/laboratories/:id/documents',auth,ready,access,async(req,res)=>res.json((await db.query('SELECT id,title,file_name,created_at FROM laboratory_documents WHERE laboratory_id=$1 ORDER BY created_at DESC,id DESC',[req.params.id])).rows.map(row=>({...row,canRename:canModify(req.auth,'Laboratoires')}))));
 app.post('/api/laboratories/:id/documents',...guard,express.json({limit:'15mb'}),async(req,res)=>{
  if(!(await db.query('SELECT id FROM laboratories WHERE id=$1',[req.params.id])).rows[0])throw fail(404,'Laboratoire introuvable.');
  const file=validateProcedureFile(req.body,fail),title=req.body?.title;if(typeof title!=='string'||!title.trim()||title.trim().length>200)throw fail(400,'Renseignez un nom de document (200 caractères maximum).');
  const row=(await db.query('INSERT INTO laboratory_documents(laboratory_id,title,file_name,file_type,file_content,added_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,title,file_name,created_at',[req.params.id,title.trim(),file.fileName,file.fileType,file.bytes,req.auth.id])).rows[0];res.status(201).json(row);
 });
 app.get('/api/laboratories/:id/documents/:documentId/file',auth,ready,access,async(req,res)=>{
  const row=(await db.query('SELECT file_name,file_type,file_content FROM laboratory_documents WHERE laboratory_id=$1 AND id=$2',[req.params.id,req.params.documentId])).rows[0];if(!row)throw fail(404,'Document introuvable.');res.type(row.file_type).attachment(row.file_name).send(row.file_content);
 });
 app.put('/api/laboratories/:id/documents/:documentId',...guard,async(req,res)=>{
  if(!canModify(req.auth,'Laboratoires'))throw fail(403,'Le renommage nécessite le droit de modification des laboratoires.');
  const lab=Number(req.params.id),document=Number(req.params.documentId),b=req.body;
  if(!Number.isSafeInteger(lab)||lab<1||!Number.isSafeInteger(document)||document<1)throw fail(400,'Document invalide.');
  if(!b||Object.keys(b).some(k=>!['title','previousTitle'].includes(k))||typeof b.title!=='string'||!b.title.trim()||b.title.trim().length>200||/[\x00-\x1f\x7f]/.test(b.title)||typeof b.previousTitle!=='string'||!b.previousTitle||b.previousTitle.length>200||b.previousTitle.includes('\0'))throw fail(400,'Renseignez un intitulé de 1 à 200 caractères et actualisez le document.');
  const row=(await db.query('UPDATE laboratory_documents SET title=$3 WHERE laboratory_id=$1 AND id=$2 AND title=$4 RETURNING id,title,file_name,created_at',[lab,document,b.title.trim(),b.previousTitle])).rows[0];
  if(!row){const exists=(await db.query('SELECT id FROM laboratory_documents WHERE laboratory_id=$1 AND id=$2',[lab,document])).rows.length;throw fail(exists?409:404,exists?'Ce document a été renommé. Actualisez la liste avant de réessayer.':'Document introuvable.');}
  res.json({...row,canRename:true});
 });
 app.delete('/api/laboratories/:id/documents/:documentId',...guard,async(req,res)=>{const row=(await db.query('DELETE FROM laboratory_documents WHERE laboratory_id=$1 AND id=$2 RETURNING id',[req.params.id,req.params.documentId])).rows[0];if(!row)throw fail(404,'Document introuvable.');res.json({ok:true});});
 async function validate(body,labId=null){const data=validateLaboratory(body,fail);if(data.responsibleId&&!(await db.query(freshDirectory?`SELECT id FROM users WHERE id=$1 AND ((${scalingoActiveDirectoryWhere(2)}) OR id=(SELECT responsible_id FROM laboratories WHERE id=$3::int))`:'SELECT id FROM users WHERE id=$1 AND active=TRUE',[data.responsibleId,...(freshDirectory?[initialAccessEmail,labId]:[])])).rows[0])throw fail(400,'Le responsable doit être un collaborateur actif.');return data;}
 app.post('/api/laboratories/import',...guard,(req,res,next)=>{
  if(req.auth.role!=='admin')return next(fail(403,'Import réservé aux administrateurs.'));
  next();
 },express.json({limit:'2mb'}),async(req,res)=>{
  const encoded=req.body?.fileData;
  if(typeof encoded!=='string'||encoded.length>1398104||! /^[A-Za-z0-9+/]+={0,2}$/.test(encoded))throw fail(400,'Choisissez un fichier .xlsx de 1 Mo maximum.');
  let entries;
  try{entries=parseLaboratoryWorkbook(Buffer.from(encoded,'base64'));}catch(error){throw fail(400,error.message);}
  const client=await db.connect();
  let added=0,skipped=0;
  try{
   await client.query('BEGIN');
   await client.query('LOCK TABLE laboratories IN SHARE ROW EXCLUSIVE MODE');
   const existing=new Set((await client.query('SELECT name FROM laboratories')).rows.map(row=>laboratoryNameKey(row.name)));
   const people=(await client.query(freshDirectory?`SELECT id,name,first_name,last_name FROM users WHERE ${scalingoActiveDirectoryWhere(1)}`:'SELECT id,name,first_name,last_name FROM users WHERE active=TRUE',freshDirectory?[initialAccessEmail]:[])).rows;
   for(const entry of entries){
    const key=laboratoryNameKey(entry.name);
    if(existing.has(key)){skipped++;continue;}
    const responsible=laboratoryNameKey(entry.responsibleName);
    const matches=responsible?people.filter(person=>[person.name,[person.first_name,person.last_name].filter(Boolean).join(' ')].some(name=>laboratoryNameKey(name)===responsible)):[];
    const responsibleId=matches.length===1?matches[0].id:null;
    const missingResponsible=entry.orderMode==='pharmacie'&&!responsibleId;
    const data=validateLaboratory({...entry,responsibleId,orderMode:missingResponsible?'groupement':entry.orderMode},(code,message)=>fail(code,entry.name+' : '+message));
    const details=conditionsWithHistory(data.details,{conditionsHistory:entry.conditionsHistory});
    if(missingResponsible&&entry.responsibleName)details.importedResponsibleName=entry.responsibleName;
    await client.query('INSERT INTO laboratories(name,order_mode,responsible_id,details,updated_by) VALUES($1,$2,$3,$4::jsonb,$5)',[data.name,entry.orderMode,data.responsibleId,JSON.stringify(details),req.auth.id]);
    added++;
   }
   await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  res.status(201).json({added,skipped});
 });
 app.post('/api/laboratories',...guard,async(req,res)=>{const d=await validate(req.body);const row=(await db.query('INSERT INTO laboratories(name,order_mode,responsible_id,details,updated_by) VALUES($1,$2,$3,$4::jsonb,$5) RETURNING *',[d.name,d.orderMode,d.responsibleId,JSON.stringify(conditionsWithHistory(d.details)),req.auth.id])).rows[0];await publish('Laboratoires','Laboratoire ajouté : '+d.name);res.status(201).json(clean(row));});
 app.delete('/api/laboratories/:id',...guard,async(req,res)=>{
  if(req.auth.role!=='admin')throw fail(403,'Suppression réservée aux administrateurs.');
  const id=Number(req.params.id),revision=req.body?.revision;
  if(!/^[1-9]\d*$/.test(req.params.id)||!Number.isSafeInteger(id)||!Number.isSafeInteger(revision))throw fail(400,'Actualisez la fiche avant de la supprimer.');
  let removed,archived=false;
  try{
   removed=(await db.query("DELETE FROM laboratories WHERE id=$1 AND revision=$2 AND NOT (details ? 'directoryRemovedAt') RETURNING id",[id,revision])).rows[0];
  }catch(error){
   if(error.code!=='23503')throw error;
   removed=(await db.query(
    "UPDATE laboratories SET details=jsonb_set(details,'{directoryRemovedAt}',to_jsonb(now())), revision=revision+1, updated_at=now(), updated_by=$3 WHERE id=$1 AND revision=$2 AND NOT (details ? 'directoryRemovedAt') RETURNING id",
    [id,revision,req.auth.id]
   )).rows[0];
   archived=Boolean(removed);
  }
  if(!removed)throw fail(409,'La fiche a été modifiée ou retirée. Actualisez le répertoire.');
  res.json({ok:true,archived});
 });
 app.put('/api/laboratories/:id',...guard,async(req,res)=>{const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)throw fail(400,'Laboratoire invalide.');const d=await validate(req.body,id);if(!Number.isSafeInteger(req.body.revision))throw fail(400,'Actualisez la fiche avant de la modifier.');const previous=(await db.query("SELECT id,details,revision FROM laboratories WHERE id=$1 AND NOT (details ? 'directoryRemovedAt')",[id])).rows[0];if(!previous||previous.revision!==req.body.revision)throw fail(409,'Cette fiche a changé. Rechargez-la.');const row=(await db.query('UPDATE laboratories SET name=$2,order_mode=$3,responsible_id=$4,details=$5::jsonb,updated_by=$6,updated_at=now(),revision=revision+1 WHERE id=$1 AND revision=$7 RETURNING *',[id,d.name,d.orderMode,d.responsibleId,JSON.stringify(conditionsWithHistory(d.details,previous.details)),req.auth.id,req.body.revision])).rows[0];if(!row)throw fail(409,'Cette fiche a changé. Revenez au répertoire et ouvrez sa version actuelle.');res.json(clean(row));});
}
