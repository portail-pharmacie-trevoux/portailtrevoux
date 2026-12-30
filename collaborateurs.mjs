import {randomUUID} from 'node:crypto';
import {deleteScalingoEmployee} from './scripts/scalingo-employee-deletion.mjs';
import {parseContactsWorkbook} from './contacts-xlsx.mjs';
import {invitationAddress} from './invitations.mjs';
import { readFile } from 'node:fs/promises';
import { readEmployeeDetails, saveEmployeeDetails, validateEmployeeDetails } from './employee-details.mjs';
import { hashPassword, passwordValid, universes, digest, canAccess } from './security.mjs';

export const sarahDirectoryIdentity="lower(btrim(email))='factures.phdt@gmail.com' AND lower(btrim(first_name))='sarah' AND lower(btrim(last_name))='dias'";
export const freshDirectoryCondition=`directory_key LIKE 'scalingo-new-directory:%' OR id=$1 OR ($1 IS NOT NULL AND email='admin-test@portailplus.invalid' AND role='admin') OR ($1 IS NOT NULL AND (${sarahDirectoryIdentity}))`;
// Operational dropdowns exclude inactive, legacy and test profiles while preserving the original personal administrator.
export function scalingoActiveDirectoryWhere(ownerParam,alias=''){
 const p=alias?alias+'.':'';
 const identity=sarahDirectoryIdentity.replace(/\b(email|first_name|last_name)\b/g,field=>p+field);
 return `${p}active=TRUE AND (${p}directory_key LIKE 'scalingo-new-directory:%' OR (${p}role='admin' AND ${p}email=$${ownerParam}) OR (${identity})) AND COALESCE(lower(btrim(${p}email)),'')<>'admin-test@portailplus.invalid'`;
}
export const normalizeName=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
export function parisDate(now=new Date()) {
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(p=>[p.type,p.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
const dateText=d=>d instanceof Date?d.toISOString().slice(0,10):String(d||'').slice(0,10);
export function publicPerson(p,isAdmin,selfId) {
  const base={id:p.id,firstName:p.first_name,lastName:p.last_name,phone:p.phone,job:p.job,active:p.active,isSelf:p.id===selfId};
  // Keep the full name for administrator pages opened before the directory update.
  return isAdmin?{...base,name:p.first_name&&p.last_name?p.first_name+' '+p.last_name.toLocaleUpperCase('fr-FR'):p.name,birthday:dateText(p.birthday),email:p.email||'',rights:p.rights,editRights:p.edit_rights||[],permissionsConfigured:!!p.permissions_configured,role:p.role,passwordConfigured:!!p.password_hash&&!p.must_change,invitationSentAt:p.invitation_sent_at||null,...(p.directory_key?.startsWith('scalingo-manual:')?{previewManualRecord:true}:{})}:base;
}
export function validatePerson(data,fail) {
  const text=(key,max=100)=>{const v=data[key]??'';if(typeof v!=='string'||v.length>max)throw fail(400,'Champ invalide : '+key);return v.trim();};
  const firstName=text('firstName'),lastName=text('lastName');
  if(!firstName||!lastName)throw fail(400,'Renseignez le prénom et le nom.');
  const phone=text('phone',30),birthday=text('birthday',10),job=text('job');
  if(phone&&!/^[+\d().\s-]{7,30}$/.test(phone))throw fail(400,'Numéro de téléphone invalide.');
  if(birthday&&(!/^\d{4}-\d{2}-\d{2}$/.test(birthday)||!Number.isFinite(Date.parse(birthday))||new Date(birthday).toISOString().slice(0,10)!==birthday||birthday<'1900-01-01'||birthday>parisDate()))throw fail(400,'Date de naissance invalide.');
  if(data.active!==undefined&&typeof data.active!=='boolean')throw fail(400,'Statut invalide.');
  return {firstName,lastName,phone,birthday,job,active:data.active!==false,name:firstName+' '+lastName};
}
export function requestedEmployeeRole(data,existing,fail){
  if(data.administratorRights===undefined)return existing?.role||'employee';
  if(typeof data.administratorRights!=='boolean')throw fail(400,'Droits administrateur invalides.');
  if(existing?.role==='admin'&&!data.administratorRights)throw fail(400,'Ce compte administrateur est protégé.');
  return data.administratorRights?'admin':'employee';
}
export function createFeastCalendar({fetchImpl=fetch,now=()=>new Date()}={}) {
  let cache=null,pending=null;
  return async()=>{
    const day=parisDate(now());if(cache?.day===day&&cache.until>Date.now())return cache;
    if(pending)return pending;
    pending=(async()=>{
      const [year,month,date]=day.split('-');
      try{
        const response=await fetchImpl('https://nominis.cef.fr/json/nominis.php?'+new URLSearchParams({jour:date,mois:month,annee:year}),{signal:AbortSignal.timeout(8000),redirect:'error'});
        if(!response.ok)throw Error('Fête indisponible');
        const data=await response.json(),prenoms=data.response?.prenoms;
        const majors=Object.keys(prenoms?.majeurs||prenoms?.majeur||{});
        const names=[...new Set([...majors,...Object.keys(prenoms?.derives||{})])];
        if(!majors.length||names.some(n=>n.length>100))throw Error('Réponse invalide');
        cache={day,feasts:majors,names,available:true,until:Date.now()+86400000};
      }catch{cache={day,feasts:[],names:[],available:false,until:Date.now()+5*60000};}
      return cache;
    })().finally(()=>{pending=null;});return pending;
  };
}
export function registerCollaborateurs({app,db,auth,ready,admin,csrf,fail,secret,feastCalendar=createFeastCalendar(),scalingoAccountCreation=false,scalingoAccountManagement=false,freshDirectory=false,workbookParser,initialAccessEmail=null}) {
  app.get('/api/collaborateurs/registration-form',auth,ready,admin,async(req,res)=>{
    const pdf=await readFile(new URL('./assets/fiche-inscription-salarie.pdf',import.meta.url));
    res.type('application/pdf').attachment('fiche-inscription-salarie.pdf').send(pdf);
  });
  const all=async(ownId=null)=>(await db.query('SELECT * FROM users '+(freshDirectory?`WHERE ${freshDirectoryCondition} `:'')+'ORDER BY active DESC,last_name,first_name',freshDirectory?[ownId]:[])).rows;
  const view=(person,req)=>({...publicPerson(person,req.auth.role==='admin',req.auth.id),...(scalingoAccountCreation&&req.auth.role==='admin'?{temporaryPasswordRequired:!!person.password_hash&&person.must_change===true}:{})});
  const directoryAccess=(req,res,next)=>canAccess(req.auth,'Collaborateurs')?next():next(fail(403,'Accès à l’annuaire refusé.'));
  app.get('/api/users',auth,ready,directoryAccess,async(req,res)=>{if(req.query.scope==='active'){const people=freshDirectory?(await db.query(`SELECT id,name,active FROM users WHERE ${scalingoActiveDirectoryWhere(1)} ORDER BY lower(name),id`,[initialAccessEmail])).rows:(await all()).filter(p=>p.active).map(({id,name,active})=>({id,name,active}));return res.json(people);}const people=freshDirectory&&req.auth.role!=='admin'?(await db.query(`SELECT * FROM users WHERE ${scalingoActiveDirectoryWhere(1)} ORDER BY last_name,first_name`,[initialAccessEmail])).rows:await all(req.auth.role==='admin'?req.auth.id:null);if(req.auth.role!=='admin')return res.json(people.map(p=>view(p,req)));res.json(await Promise.all(people.map(async p=>({...view(p,req),invitationEmail:await invitationAddress(db,p,secret)}))));});
  app.get('/api/collaborateurs/celebrations',auth,ready,directoryAccess,async(req,res)=>{
    const calendar=await feastCalendar(),day=calendar.day,people=freshDirectory?(await db.query(`SELECT * FROM users WHERE ${scalingoActiveDirectoryWhere(1)} ORDER BY last_name,first_name`,[initialAccessEmail])).rows:(await all()).filter(p=>p.active);
    res.json({day,feasts:calendar.feasts,feastsAvailable:calendar.available,
      birthdays:people.filter(p=>dateText(p.birthday).slice(5)===day.slice(5)).map(p=>p.first_name+' '+p.last_name.toLocaleUpperCase('fr-FR')),
      nameDays:calendar.available?people.filter(p=>calendar.names.some(name=>normalizeName(p.first_name)===normalizeName(name))).map(p=>p.first_name+' '+p.last_name.toLocaleUpperCase('fr-FR')):[]});
  });
  // The employee session decides whose payroll access this is. No arbitrary person ID or document is accepted.
  app.get('/api/collaborateurs/me/payroll',auth,ready,(req,res)=>res.json({name:req.auth.name,url:'https://my.silae.fr/',mode:'external',integrated:false}));
  const managedFields=new Set(['firstName','lastName','phone','birthday','job','active','email','password','administratorRights','rights','editRights','details','detailsRevision']);
  function managedBody(body){if(!scalingoAccountManagement)return;if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!managedFields.has(k))||body.password!==undefined&&typeof body.password!=='string')throw fail(400,'Champs de compte invalides.');}
  async function account(data,existing=null) {
    const email=data.email===undefined?(existing?.email||''):data.email;
    const rights=data.rights===undefined?(existing?.rights||[]):data.rights;
    const editRights=data.editRights===undefined?(existing?.edit_rights||[]):data.editRights;
    const configured=data.editRights!==undefined||existing?.permissions_configured===true;
    if(scalingoAccountManagement&&typeof email==='string'&&email&&!/^[^\s<>"\r\n]+@[^\s<>"\r\n]+\.[^\s<>"\r\n]+$/.test(email.trim()))throw fail(400,'Adresse e-mail invalide.');
    if(typeof email!=='string'||email.length>254||(email&&!/^\S+@\S+\.\S+$/.test(email.trim())))throw fail(400,'Adresse e-mail invalide.');
    if(!Array.isArray(rights)||rights.some(r=>!universes.includes(r)))throw fail(400,'Droits invalides.');
    if(!Array.isArray(editRights)||editRights.some(r=>!universes.includes(r)||['Collaborateurs','Ressources humaines'].includes(r)||!rights.includes(r)))throw fail(400,'La modification nécessite un droit de consultation. La gestion des collaborateurs et des documents RH reste réservée à l’administrateur.');
    if(existing?.email&&!email)throw fail(400,'Archivez le collaborateur pour désactiver son accès.');
    if(data.password){if(!passwordValid(data.password))throw fail(400,'Le mot de passe provisoire doit comporter au moins 12 caractères.');}
    if(!email&&data.password)throw fail(400,'Renseignez une adresse e-mail pour créer un accès.');
    return {email:email.trim().toLowerCase()||null,rights:scalingoAccountManagement&&existing&&data.rights===undefined?existing.rights:[...new Set([...rights,'Actualités','Agenda'])],editRights:scalingoAccountManagement&&existing&&data.editRights===undefined?existing.edit_rights:[...new Set([...editRights.filter(r=>r!=='Emplois du temps'),'Actualités'])],configured:scalingoAccountManagement&&(!existing||data.administratorRights===true)?true:configured,hash:data.password?await hashPassword(data.password):existing?.password_hash||null};
  }
  app.get('/api/users/:id/details',auth,ready,admin,async(req,res)=>{
    const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)throw fail(400,'Profil invalide.');
    const person=(await db.query('SELECT * FROM users WHERE id=$1',[id])).rows[0];if(!person)throw fail(404,'Collaborateur introuvable.');
    res.json({person:view(person,req),...await readEmployeeDetails(db,id,secret)});
  });
  async function checkAccountDuplicates(client,profile,email,excludedId=null,ownId=null){
    await client.query('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
    const rows=(await client.query('SELECT id,email,first_name,last_name,name,directory_key FROM users')).rows;
    if(email&&rows.some(p=>p.id!==excludedId&&p.email?.trim().toLowerCase()===email))throw fail(409,'Un compte utilise déjà cette adresse e-mail.');
    if(rows.some(p=>p.id!==excludedId&&(!freshDirectory||p.id===ownId||p.directory_key?.startsWith('scalingo-new-directory:'))&&normalizeName(p.first_name&&p.last_name?p.first_name+' '+p.last_name:p.name)===normalizeName(profile.name)))throw fail(409,'Une fiche existe déjà pour cette identité. Aucun doublon créé.');
  }
  async function transaction(work){
    const client=db.connect?await db.connect():db;
    try{await client.query('BEGIN');const result=await work(client);await client.query('COMMIT');return result;}
    catch(e){await client.query('ROLLBACK');throw e;}finally{client.release?.();}
  }
  if(freshDirectory&&workbookParser)app.post('/api/collaborateurs/import-excel',auth,ready,admin,csrf,workbookParser,async(req,res)=>{
    if(!['preview','import'].includes(req.query.mode)||!Buffer.isBuffer(req.body))throw fail(400,'Choisissez un fichier Excel .xlsx.');
    let sheet;
    try{sheet=parseContactsWorkbook(req.body);}catch(error){throw fail(400,'Fichier Excel illisible. Utilisez un classeur .xlsx de 1 Mo maximum et 100 fiches au plus.');}
    const columns=sheet[0].map(value=>normalizeName(value).replace(/[^a-z0-9]/g,''));
    const indices=[['nom','noms'],['prenom','prenoms'],['telephone','tel'],['mail','email','courriel','adressemail','adresseemail','adresseelectronique']].map(names=>columns.findIndex(column=>names.includes(column)));
    if(indices.includes(-1))throw fail(400,'La première feuille doit contenir Nom, Prénom, Téléphone et E-mail.');
    const rows=[];
    for(const [index,cells] of sheet.slice(1).entries()){
      const [lastName,firstName,phone,email]=indices.map(column=>(cells[column]||'').trim());
      try{
        const person=validatePerson({firstName,lastName,phone},fail);
        const access=await account({email});
        rows.push({...person,email:access.email,line:index+2});
      }catch(error){throw fail(400,'Fiche '+(index+1)+' : '+error.message);}
    }
    const result=await transaction(async client=>{
      if(req.query.mode==='import')await client.query('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
      const existing=(await client.query('SELECT id,email,first_name,last_name,name,directory_key FROM users')).rows;
      const normalizeIdentity=row=>normalizeName(row.first_name&&row.last_name?row.first_name+' '+row.last_name:row.name);
      const existingEmails=new Set(existing.map(row=>row.email?.trim().toLowerCase()).filter(Boolean));
      const existingNames=new Set(existing.filter(row=>row.id===req.auth.id||row.directory_key?.startsWith('scalingo-new-directory:')).map(normalizeIdentity));
      const names=new Set(),emails=new Set(),pending=[],skipped=[];
      for(const row of rows){
        const name=normalizeName(row.name);
        const reason=row.email&&existingEmails.has(row.email)?'Adresse e-mail déjà utilisée':
          existingNames.has(name)?'Fiche déjà présente dans l’annuaire':
          names.has(name)||row.email&&emails.has(row.email)?'Doublon dans le fichier':null;
        if(reason){skipped.push({...row,reason});continue;}
        names.add(name);
        if(row.email)emails.add(row.email);
        pending.push(row);
      }
      const format=({firstName,lastName,phone,email,reason})=>({firstName,lastName,phone,email,...(reason?{reason}:{})});
      if(req.query.mode==='preview')return {people:pending.map(format),skipped:skipped.map(format)};
      for(const row of pending){
        await client.query(`INSERT INTO users(name,first_name,last_name,phone,email,active,role,rights,edit_rights,permissions_configured,directory_key)
          VALUES($1,$2,$3,$4,$5,TRUE,'employee',$6::jsonb,$7::jsonb,TRUE,$8)`,
          [row.name,row.firstName,row.lastName,row.phone,row.email,JSON.stringify(['Agenda','Actualités']),JSON.stringify(['Actualités']),'scalingo-new-directory:'+randomUUID()]);
      }
      return {count:pending.length,skipped:skipped.map(format)};
    });
    res.set('Cache-Control','private, no-store').json(result);
  });
  app.post('/api/users',auth,ready,admin,csrf,async(req,res)=>{
    managedBody(req.body);
    const d=validatePerson(req.body,fail),a=await account(req.body),role=requestedEmployeeRole(req.body,null,fail),details=req.body.details===undefined?undefined:validateEmployeeDetails(req.body.details,fail);
    if(role==='admin'&&(!d.active||!a.email))throw fail(400,'Pour donner les droits administrateur, renseignez une adresse de connexion et gardez le collaborateur actif.');
    const person=await transaction(async client=>{
      if(scalingoAccountManagement)await checkAccountDuplicates(client,d,a.email,null,req.auth.id);
      const {rows}=await client.query(`INSERT INTO users(name,first_name,last_name,phone,birthday,job,active,email,password_hash,rights,edit_rights,permissions_configured,role${scalingoAccountManagement?',directory_key':''})
        VALUES($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13${scalingoAccountManagement?',$14':''}) RETURNING *`,[d.name,d.firstName,d.lastName,d.phone,d.birthday||null,d.job,d.active,a.email,a.hash,JSON.stringify(scalingoAccountManagement&&role==='admin'?universes:a.rights),JSON.stringify(scalingoAccountManagement&&role==='admin'?universes:a.editRights),a.configured,role,...(scalingoAccountManagement?[(freshDirectory?'scalingo-new-directory:':'scalingo-manual:')+randomUUID()]:[])]);
      if(details!==undefined)await saveEmployeeDetails(client,rows[0].id,details,0,secret,req.auth.id,fail);
      return rows[0];
    });res.status(201).json(view(person,req));
  });
  app.put('/api/users/:id',auth,ready,admin,csrf,async(req,res)=>{
    managedBody(req.body);
    const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)throw fail(400,'Profil invalide.');
    if(scalingoAccountManagement&&req.body&&Object.keys(req.body).length&&Object.keys(req.body).every(k=>['rights','editRights'].includes(k))){
      const result=await transaction(async client=>{
        await client.query('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
        const existing=(await client.query('SELECT * FROM users WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!existing)throw fail(404,'Collaborateur introuvable.');if(existing.role==='admin')throw fail(403,'Compte administrateur protégé.');
        const a=await account(req.body,existing);
        const row=(await client.query('UPDATE users SET rights=$2::jsonb,edit_rights=$3::jsonb,permissions_configured=TRUE WHERE id=$1 RETURNING *',[id,JSON.stringify(a.rights),JSON.stringify(a.editRights)])).rows[0];await client.query('DELETE FROM sessions WHERE user_id=$1',[id]);return row;
      });return res.json(view(result,req));
    }
    const d=validatePerson(req.body,fail),details=req.body.details===undefined?undefined:validateEmployeeDetails(req.body.details,fail);
    const person=await transaction(async client=>{
      if(scalingoAccountManagement)await client.query('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
      const existing=(await client.query('SELECT * FROM users WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!existing)throw fail(404,'Collaborateur introuvable.');
      if(scalingoAccountManagement){if(req.body.active===undefined)d.active=existing.active;if(!d.job&&existing.job)d.job=existing.job;if(req.body.phone===undefined)d.phone=existing.phone||'';if(req.body.birthday===undefined)d.birthday=dateText(existing.birthday);}
      const role=requestedEmployeeRole(req.body,existing,fail);
      // Save the private record and public contact fields atomically, with conflict protection.
      if(details!==undefined){const stored=scalingoAccountManagement?(await readEmployeeDetails(client,id,secret)).details:{};await saveEmployeeDetails(client,id,{...stored,...details},req.body.detailsRevision,secret,req.auth.id,fail);}
      if(existing.role==='admin'){
        return (await client.query('UPDATE users SET name=$1,first_name=$2,last_name=$3,phone=$4,birthday=$5::date,job=$6 WHERE id=$7 RETURNING *',[d.name,d.firstName,d.lastName,d.phone,d.birthday||null,d.job,id])).rows[0];
      }
      const a=await account(req.body,existing);
      if(scalingoAccountManagement){if(req.body.active!==undefined&&d.active!==existing.active)throw fail(400,'Utilisez Désactiver ou Réactiver pour changer le statut.');await checkAccountDuplicates(client,d,a.email,id,req.auth.id);}
      if(role==='admin'&&(!d.active||!a.email))throw fail(400,'Pour donner les droits administrateur, renseignez une adresse de connexion et gardez le collaborateur actif.');
      const {rows}=await client.query(`UPDATE users SET name=$1,first_name=$2,last_name=$3,phone=$4,birthday=$5::date,job=$6,active=$7,email=$8,password_hash=$9,rights=$10::jsonb,
        edit_rights=$11::jsonb,permissions_configured=$12,must_change=CASE WHEN $13 THEN TRUE ELSE must_change END,role=$15 WHERE id=$14 RETURNING *`,[d.name,d.firstName,d.lastName,d.phone,d.birthday||null,d.job,d.active,a.email,a.hash,JSON.stringify(scalingoAccountManagement&&role==='admin'?universes:a.rights),JSON.stringify(scalingoAccountManagement&&role==='admin'?universes:a.editRights),a.configured,!!req.body.password,id,role]);
      if(scalingoAccountManagement&&(a.email!==existing.email||!!req.body.password))await client.query('DELETE FROM employee_invitations WHERE user_id=$1 AND used_at IS NULL',[id]);
      if(role!==existing.role||!d.active||a.email!==existing.email||a.hash!==existing.password_hash||JSON.stringify(a.rights)!==JSON.stringify(existing.rights)||JSON.stringify(a.editRights)!==JSON.stringify(existing.edit_rights)||a.configured!==existing.permissions_configured)await client.query('DELETE FROM sessions WHERE user_id=$1',[id]);
      return rows[0];
    });res.json(view(person,req));
  });
  app.delete('/api/users/:id',auth,ready,admin,csrf,async(req,res)=>{
    const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)throw fail(400,'Profil invalide.');
    if(freshDirectory&&id!==req.auth.id){
      const result=await db.query(`WITH retired AS (
        UPDATE users SET active=FALSE
        WHERE id=$1 AND email='admin-test@portailplus.invalid' AND role='admin' AND active
          AND EXISTS (SELECT 1 FROM users WHERE id=$2 AND role='admin' AND active AND NOT must_change)
        RETURNING id
      ), revoked AS (DELETE FROM sessions WHERE user_id IN (SELECT id FROM retired))
      SELECT id FROM retired`,[id,req.auth.id]);
      if(result.rows.length)return res.json({ok:true});
    }
    const {rows}=await db.query("UPDATE users SET active=FALSE WHERE id=$1 AND role='employee' RETURNING id",[id]);
    if(!rows[0])throw fail(404,'Collaborateur introuvable ou compte administrateur protégé.');
    await db.query('DELETE FROM sessions WHERE user_id=$1',[id]);res.json({ok:true});
  });
  app.delete('/api/users/:id/permanent',auth,ready,admin,csrf,async(req,res)=>{
    const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1||req.body?.confirmation!==id)throw fail(400,'Confirmez le collaborateur à supprimer.');
    if(freshDirectory){if(req.body.confirmationText!=='SUPPRIMER')throw fail(400,'Saisissez exactement SUPPRIMER.');return res.json(await deleteScalingoEmployee({db,id,actorId:req.auth.id}));}
    await transaction(async client=>{
      const person=(await client.query('SELECT id,active,role FROM users WHERE id=$1 FOR UPDATE',[id])).rows[0];
      if(!person)throw fail(404,'Collaborateur introuvable.');
      if(person.active||person.role==='admin')throw fail(409,'Seul un collaborateur inactif sans droits administrateur peut être supprimé définitivement.');
      // Remove JSON planning entries as well as relational records, atomically.
      await client.query(`UPDATE schedule_weeks SET
        draft=COALESCE((SELECT jsonb_object_agg(key,value) FROM jsonb_each(draft) WHERE value->>'userId' IS DISTINCT FROM $1::text),'{}'::jsonb),
        published=CASE WHEN published IS NULL THEN NULL ELSE COALESCE((SELECT jsonb_object_agg(key,value) FROM jsonb_each(published) WHERE value->>'userId' IS DISTINCT FROM $1::text),'{}'::jsonb) END,
        revision=revision+1,published_revision=CASE WHEN published_revision=revision THEN published_revision+1 ELSE published_revision END
        WHERE EXISTS(SELECT 1 FROM jsonb_each(draft) WHERE value->>'userId'=$1::text)
          OR EXISTS(SELECT 1 FROM jsonb_each(COALESCE(published,'{}'::jsonb)) WHERE value->>'userId'=$1::text)`,[id]);
      try{await client.query("DELETE FROM users WHERE id=$1 AND active=FALSE AND role='employee'",[id]);}catch(e){if(e.code==='23503')throw fail(409,'Des documents personnels sont encore rattachés à ce collaborateur. Conservez sa fiche inactive et vérifiez leur conservation avant toute suppression définitive.');throw e;}
    });res.json({ok:true});
  });
  app.post('/api/users/:id/restore',auth,ready,admin,csrf,async(req,res)=>{
    const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)throw fail(400,'Profil invalide.');
    const {rows}=await db.query("UPDATE users SET active=TRUE WHERE id=$1 AND role='employee' RETURNING *",[id]);
    if(!rows[0])throw fail(404,'Collaborateur introuvable.');res.json(view(rows[0],req));
  });
  app.post('/api/collaborateurs/import',auth,ready,admin,csrf,async(req,res)=>{
    if(!Array.isArray(req.body.people)||!req.body.people.length||req.body.people.length>100)throw fail(400,'Liste invalide (1 à 100 personnes).');
    const people=req.body.people.map(p=>validatePerson(p,fail)),keys=new Set();
    for(const p of people){p.key=digest(normalizeName(p.name));if(keys.has(p.key))throw fail(400,'Un collaborateur apparaît plusieurs fois dans le fichier.');keys.add(p.key);}
    const client=db.connect?await db.connect():db;
    try{
      await client.query('BEGIN');
      const existing=(await client.query('SELECT id,name,role FROM users')).rows;
      for(const p of people){
        const matches=existing.filter(u=>normalizeName(u.name)===normalizeName(p.name));
        if(matches.length>1)throw fail(409,'Plusieurs fiches correspondent à '+p.name+'. Import annulé.');
        if(matches.length){
          await client.query(`UPDATE users SET first_name=$1,last_name=$2,birthday=$3::date,
            active=CASE WHEN role='admin' THEN TRUE ELSE $4 END,directory_key=$5,
            job=CASE WHEN $6='' THEN job ELSE $6 END,phone=CASE WHEN $8='' THEN phone ELSE $8 END WHERE id=$7`,[p.firstName,p.lastName,p.birthday||null,p.active,p.key,p.job,matches[0].id,p.phone]);
        }else{
          await client.query(`INSERT INTO users(name,first_name,last_name,birthday,job,active,directory_key,phone)
            VALUES($1,$2,$3,$4::date,$5,$6,$7,$8) ON CONFLICT(directory_key) DO UPDATE SET
            first_name=EXCLUDED.first_name,last_name=EXCLUDED.last_name,birthday=EXCLUDED.birthday,active=EXCLUDED.active`,[p.name,p.firstName,p.lastName,p.birthday||null,p.job,p.active,p.key,p.phone]);
        }
      }
      await client.query('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE active=FALSE)');
      await client.query('COMMIT');res.json({count:people.length,active:people.filter(p=>p.active).length,inactive:people.filter(p=>!p.active).length});
    }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release?.();}
  });
}

