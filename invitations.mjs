import {token,digest,encrypt,decrypt,passwordValid,hashPassword} from './security.mjs';
import {readEmployeeDetails} from './employee-details.mjs';
export const gmailSendScope='https://www.googleapis.com/auth/gmail.send';
export function sameMailAccount(a,b){
 const normalize=value=>String(value||'').toLowerCase().replace(/^([^@]+)@gmail\.com$/,(_,local)=>local.replace(/\./g,'')+'@gmail.com');
 return !!a&&!!b&&normalize(a)===normalize(b);
}
export const emailValid=email=>typeof email==='string'&&email.length<=254&&/^[^\s<>"\r\n]+@[^\s<>"\r\n]+\.[^\s<>"\r\n]+$/.test(email);
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export async function invitationAddress(db,person,secret){
 if(person.email)return person.email;
 const {details}=await readEmployeeDetails(db,person.id,secret);
 return details.personalEmail||details.workEmail||'';
}
export function welcomeMessage({sender,email,firstName,url}){
 if(!emailValid(sender)||!emailValid(email))throw Error('Invalid mail address');
 const subject='Bienvenue sur Portail+ HDS — Activez votre accès';
 const text=`Bonjour ${firstName},\n\nBienvenue sur Portail+ HDS, version 3.1, l’espace de travail de l’équipe de la Pharmacie de Trévoux.\n\nPour répondre aux exigences de protection des données personnelles et d’hébergement des données de santé, nous transférons les informations du portail vers cette nouvelle version, hébergée dans un environnement certifié HDS (Hébergement de données de santé).\n\nPour activer votre accès personnel, choisissez votre mot de passe en ouvrant le lien ci-dessous.\n\n${url}\n\nVotre identifiant est l’adresse e-mail à laquelle vous recevez cette invitation. Le lien est valable 72 heures et utilisable une seule fois. S’il a expiré, demandez une nouvelle invitation à l’administrateur.\n\nÀ bientôt sur Portail+ !\nPharmacie de Trévoux`;
 const html=`<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#182d3d"><h1 style="color:#006a60">Bienvenue sur Portail+ HDS</h1><p>Bonjour ${escape(firstName)},</p><p>Bienvenue sur Portail+ HDS, version 3.1, l’espace de travail de l’équipe de la Pharmacie de Trévoux.</p><p>Pour répondre aux exigences de protection des données personnelles et d’hébergement des données de santé, nous transférons les informations du portail vers cette nouvelle version, hébergée dans un environnement certifié <strong>HDS (Hébergement de données de santé)</strong>.</p><p>Pour activer votre accès personnel, choisissez votre mot de passe en cliquant sur le bouton ci-dessous.</p><p><a href="${escape(url)}" style="display:inline-block;background:#006a60;color:white;padding:14px 22px;border-radius:8px;text-decoration:none">Créer mon mot de passe</a></p><p>Votre identifiant est l’adresse e-mail à laquelle vous recevez cette invitation.</p><p>Le lien est <strong>valable 72 heures</strong> et utilisable une seule fois. S’il a expiré, demandez une nouvelle invitation à l’administrateur.</p><p>À bientôt sur Portail+ !<br>Pharmacie de Trévoux</p><p style="font-size:12px;color:#62727f">Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br>${escape(url)}</p></div>`;
 const boundary='portal_'+token(),encode=value=>Buffer.from(value,'utf8').toString('base64').match(/.{1,76}/g).join('\r\n');
 const mime=[`From: Pharmacie de Trevoux <${sender}>`,`To: ${email}`,`Subject: =?UTF-8?B?${Buffer.from(subject).toString('base64')}?=`,`MIME-Version: 1.0`,`Content-Type: multipart/alternative; boundary="${boundary}"`,'',`--${boundary}`,'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',encode(text),`--${boundary}`,'Content-Type: text/html; charset=UTF-8','Content-Transfer-Encoding: base64','',encode(html),`--${boundary}--`,''].join('\r\n');
 return {raw:Buffer.from(mime).toString('base64url')};
}
export function documentMessage({sender,email,subject,text,fileName,bytes}){
 if(!emailValid(sender)||!emailValid(email)||typeof subject!=='string'||/[\r\n]/.test(subject)||typeof fileName!=='string'||/[\r\n\x00]/.test(fileName)||!Buffer.isBuffer(bytes))throw Error('Invalid mail attachment');
 const boundary='portal_'+token(),encode=value=>Buffer.from(value).toString('base64').match(/.{1,76}/g)?.join('\r\n')||'';
 const mime=[`From: Pharmacie de Trevoux <${sender}>`,`To: ${email}`,`Subject: =?UTF-8?B?${Buffer.from(subject).toString('base64')}?=`,`MIME-Version: 1.0`,`Content-Type: multipart/mixed; boundary="${boundary}"`,'',`--${boundary}`,'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',encode(text),`--${boundary}`,'Content-Type: application/pdf',`Content-Disposition: attachment; filename="bilan-challenge.pdf"; filename*=UTF-8''${encodeURIComponent(fileName)}`,'Content-Transfer-Encoding: base64','',encode(bytes),`--${boundary}--`,''].join('\r\n');
 return {raw:Buffer.from(mime).toString('base64url')};
}
export function textMessage({sender,email,subject,text,html}){
 if(!emailValid(sender)||!emailValid(email)||typeof subject!=='string'||/[\r\n\x00]/.test(subject)||typeof text!=='string')throw Error('Invalid mail message');
 if(html!==undefined){
  if(typeof html!=='string')throw Error('Invalid HTML message');const boundary='portal_'+token(),encode=value=>Buffer.from(value).toString('base64').match(/.{1,76}/g)?.join('\r\n')||'';
  const mime=[`From: Pharmacie de Trevoux <${sender}>`,`To: ${email}`,`Subject: =?UTF-8?B?${Buffer.from(subject).toString('base64')}?=`,`MIME-Version: 1.0`,`Content-Type: multipart/alternative; boundary="${boundary}"`,'',`--${boundary}`,'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',encode(text),`--${boundary}`,'Content-Type: text/html; charset=UTF-8','Content-Transfer-Encoding: base64','',encode(html),`--${boundary}--`,''].join('\r\n');return {raw:Buffer.from(mime).toString('base64url')};
 }
 const mime=[`From: Pharmacie de Trevoux <${sender}>`,`To: ${email}`,`Subject: =?UTF-8?B?${Buffer.from(subject).toString('base64')}?=`,`MIME-Version: 1.0`,`Content-Type: text/plain; charset=UTF-8`,`Content-Transfer-Encoding: base64`,'',Buffer.from(text).toString('base64').match(/.{1,76}/g)?.join('\r\n')||''].join('\r\n');
 return {raw:Buffer.from(mime).toString('base64url')};
}
export function createInvitationMailer({getSetting,setSetting,secret,clientId,clientSecret,sender='pharmacie.trevoux@gmail.com',fail,fetchImpl=fetch}){
 let refreshing=null;
 async function authorization(force=false){
  const stored=await getSetting('mail_tokens');if(!stored)throw fail(409,'Connectez d’abord la messagerie des invitations dans la page Collaborateurs.');
  let tokens=decrypt(stored,secret);
  if(tokens.sender!==sender||!(tokens.scope||'').split(' ').includes(gmailSendScope))throw fail(409,'Reconnectez la messagerie de la pharmacie en autorisant l’envoi des e-mails.');
  if(!force&&tokens.expires_at>Date.now()+60000)return tokens;
  if(!refreshing)refreshing=(async()=>{
   if(!tokens.refresh_token||!clientId||!clientSecret)throw fail(409,'Reconnectez la messagerie des invitations.');
   let response;try{response=await fetchImpl('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,refresh_token:tokens.refresh_token,grant_type:'refresh_token'}),signal:AbortSignal.timeout(20000)});}catch{throw fail(502,'La messagerie est momentanément indisponible.');}
   if(!response.ok)throw fail(response.status===429||response.status>=500?502:409,response.status===429||response.status>=500?'La messagerie est momentanément indisponible.':'L’autorisation Gmail a expiré. Reconnectez la messagerie des invitations.');
   const fresh=await response.json();tokens={...tokens,...fresh,expires_at:Date.now()+fresh.expires_in*1000};await setSetting('mail_tokens',encrypt(tokens,secret));return tokens;
  })().finally(()=>{refreshing=null;});
  return refreshing;
 }
 return {
  checkConnection:async()=>{await authorization(true);return {ok:true};},
  sendText:async(payload)=>{
   const tokens=await authorization();let response;
   try{response=await fetchImpl('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+tokens.access_token,'Content-Type':'application/json'},body:JSON.stringify(textMessage({...payload,sender})),signal:AbortSignal.timeout(20000)});}catch{throw fail(502,'Gmail n’a pas confirmé l’envoi. Vérifiez les messages envoyés avant de réessayer.');}
   if(!response.ok){if([401,403].includes(response.status))throw fail(409,'Reconnectez Gmail et autorisez l’envoi depuis la pharmacie.');throw fail(502,'Gmail n’a pas confirmé l’envoi. Vérifiez les messages envoyés.');}
   const sent=await response.json();if(!sent.id)throw fail(502,'Gmail n’a pas confirmé l’envoi. Vérifiez les messages envoyés.');return sent.id;
  },
  sendDocument:async(payload)=>{
   const tokens=await authorization();let response;
   try{response=await fetchImpl('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+tokens.access_token,'Content-Type':'application/json'},body:JSON.stringify(documentMessage({sender,...payload})),signal:AbortSignal.timeout(20000)});}catch{throw fail(502,'Gmail n’a pas confirmé l’envoi. Vérifiez les messages envoyés avant de réessayer.');}
   if(!response.ok){if([401,403].includes(response.status))throw fail(409,'Reconnectez Gmail et autorisez l’envoi depuis la pharmacie.');throw fail(502,'Gmail n’a pas confirmé l’envoi du PDF. Vérifiez les messages envoyés.');}
   const sent=await response.json();if(!sent.id)throw fail(502,'Gmail n’a pas confirmé l’envoi.');return sent.id;
  },
  status:async()=>({configured:!!(clientId&&clientSecret),connected:!!await getSetting('mail_tokens'),sender}),
  send:async({email,firstName,url})=>{
   const tokens=await authorization();let response;
   try{response=await fetchImpl('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+tokens.access_token,'Content-Type':'application/json'},body:JSON.stringify(welcomeMessage({sender,email,firstName,url})),signal:AbortSignal.timeout(20000)});}catch{throw fail(502,'Gmail n’a pas confirmé l’envoi. Vérifiez les messages envoyés avant de réessayer.');}
   if(!response.ok){if(response.status===401)throw fail(409,'Reconnectez la messagerie des invitations.');if(response.status===403){
    const body=await response.json().catch(()=>null);
    const reasons=[
     ...(Array.isArray(body?.error?.details)?body.error.details:[]),
     ...(Array.isArray(body?.error?.errors)?body.error.errors:[])
    ].map(entry=>entry?.reason);
    if(reasons.some(reason=>['SERVICE_DISABLED','accessNotConfigured'].includes(reason)))throw fail(409,'Gmail API est désactivée dans le projet Google associé au client OAuth du portail.');
    if(reasons.some(reason=>['ACCESS_TOKEN_SCOPE_INSUFFICIENT','insufficientPermissions'].includes(reason)))throw fail(409,'Gmail indique que l’autorisation d’envoi est insuffisante. Renouvelez l’autorisation Gmail en acceptant l’envoi des messages.');
    if(reasons.includes('domainPolicy'))throw fail(409,'La politique Google du compte expéditeur interdit l’accès à Gmail depuis Portail+.');
    if(reasons.some(reason=>['dailyLimitExceeded','rateLimitExceeded','userRateLimitExceeded','quotaExceeded','RATE_LIMIT_EXCEEDED'].includes(reason)))throw fail(409,'Gmail refuse temporairement l’envoi en raison d’une limite d’utilisation.');
    throw fail(409,'Gmail a refusé l’envoi (403), sans motif reconnu par Portail+.');
   }throw fail(502,'Gmail n’a pas accepté le message. Réessayez plus tard.');}
   const sent=await response.json();if(!sent.id)throw fail(502,'L’envoi du message n’a pas été confirmé.');return sent.id;
  }
 };
}
export function registerInvitations({app,db,auth,ready,admin,csrf,fail,secret,origin,mailer,newSession,sendEnabled=true,previewEnabled=false,acceptEnabled=true,allowsInvitee=()=>true}){
 const bad=()=>fail(400,'Ce lien est invalide, expiré ou déjà utilisé. Demandez une nouvelle invitation à la pharmacie.');
 async function transaction(work){const client=db.connect?await db.connect():db;try{await client.query('BEGIN');const result=await work(client);await client.query('COMMIT');return result;}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release?.();}}
 const checkedToken=raw=>{if(typeof raw!=='string'||!/^[-\w]{43}$/.test(raw))throw bad();return digest(raw);};
 const validRow=async(client,hash,lock=false)=>(await client.query(`SELECT u.*,i.email AS invitation_email FROM employee_invitations i JOIN users u ON u.id=i.user_id
  WHERE i.token_hash=$1 AND i.sent_at IS NOT NULL AND i.used_at IS NULL AND i.expires_at>now() AND u.active=TRUE AND u.email=i.email AND (u.password_hash IS NULL OR u.must_change=TRUE)${lock?' FOR UPDATE OF i,u':''}`,[hash])).rows[0];
 async function limit(req,kind,max){const row=(await db.query("INSERT INTO login_attempts(key,count,until_at) VALUES($1,1,now()+interval '15 minutes') ON CONFLICT(key) DO UPDATE SET count=CASE WHEN login_attempts.until_at<now() THEN 1 ELSE login_attempts.count+1 END,until_at=CASE WHEN login_attempts.until_at<now() THEN EXCLUDED.until_at ELSE login_attempts.until_at END RETURNING count",[digest(kind+':'+req.ip)])).rows[0];if(row.count>max)throw fail(429,'Trop de tentatives. Réessayez dans 15 minutes.');}
 app.get('/api/mail/status',auth,ready,admin,async(req,res)=>res.json(await mailer.status()));
 if(previewEnabled)app.post('/api/users/:id/invitation-preview',auth,ready,admin,csrf,async(req,res)=>{
  const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)throw fail(400,'Collaborateur invalide.');
  const person=(await db.query('SELECT * FROM users WHERE id=$1',[id])).rows[0];if(!person)throw fail(404,'Collaborateur introuvable.');
  const email=(await invitationAddress(db,person,secret)).trim().toLowerCase();
  if(req.body?.email!==undefined&&(typeof req.body.email!=='string'||req.body.email.trim().toLowerCase()!==email))throw fail(409,'L’adresse e-mail a changé. Actualisez l’annuaire.');
  const eligible=allowsInvitee(person)&&person.active&&emailValid(email)&&(!person.password_hash||person.must_change);
  res.set('Cache-Control','no-store').json({personId:id,email,eligible:!!eligible,deliveryEnabled:sendEnabled,reason:!person.active?'Collaborateur inactif.':!emailValid(email)?'Renseignez une adresse e-mail valide.':person.password_hash&&!person.must_change?'Ce compte est déjà activé.':null,tokenCreated:false,emailSent:false,authorizationRequired:!sendEnabled});
 });
 app.post('/api/users/:id/invitation',auth,ready,admin,csrf,async(req,res)=>{
  if(!sendEnabled)return res.status(409).json({code:'INVITATIONS_NOT_AUTHORIZED',error:'L’envoi réel des invitations attend une autorisation explicite. Utilisez la prévisualisation.'});
  const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)throw fail(400,'Collaborateur invalide.');
  if(!(await mailer.status()).connected)throw fail(409,'Connectez d’abord la messagerie des invitations dans la page Collaborateurs.');
  const result=await transaction(async client=>{
   const person=(await client.query('SELECT * FROM users WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!person)throw fail(404,'Collaborateur introuvable.');
   if(!allowsInvitee(person))throw fail(403,'Cette fiche ne peut pas recevoir d’invitation.');
   if(!person.active)throw fail(409,'Réactivez le collaborateur avant de l’inviter.');
   if(person.password_hash&&!person.must_change)throw fail(409,'Ce collaborateur a déjà défini son mot de passe.');
   if(person.invitation_sent_at&&new Date(person.invitation_sent_at)>new Date(Date.now()-60000))throw fail(429,'Une invitation vient d’être envoyée. Patientez une minute avant de la renvoyer.');
   const email=(await invitationAddress(client,person,secret)).trim().toLowerCase();if(!emailValid(email))throw fail(400,'Renseignez une adresse e-mail valide dans la fiche du collaborateur.');
   if(req.body?.email!==undefined&&(typeof req.body.email!=='string'||req.body.email.trim().toLowerCase()!==email))throw fail(409,'L’adresse e-mail a changé. Actualisez l’annuaire avant d’envoyer l’invitation.');
   const raw=token(),hash=digest(raw),url=origin+'/#invitation='+raw;
   await client.query('DELETE FROM employee_invitations WHERE user_id=$1 AND used_at IS NULL',[id]);
   await client.query("INSERT INTO employee_invitations(token_hash,user_id,email,expires_at,requested_by) VALUES($1,$2,$3,now()+interval '72 hours',$4)",[hash,id,email,req.auth.id]);
   // A pending account cannot log in until its owner chooses their own password.
   await client.query('UPDATE users SET email=$1,password_hash=NULL,must_change=TRUE WHERE id=$2',[email,id]);
   await mailer.send({email,firstName:person.first_name,url});
   await client.query('UPDATE employee_invitations SET sent_at=now() WHERE token_hash=$1',[hash]);
   await client.query('UPDATE users SET invitation_sent_at=now() WHERE id=$1',[id]);
   await client.query('DELETE FROM sessions WHERE user_id=$1',[id]);
   return {email};
  });res.json({ok:true,email:result.email});
 });
 app.post('/api/invitations/check',async(req,res)=>{
  if(!acceptEnabled)throw fail(403,'Activation des invitations temporairement indisponible.');
  const hash=checkedToken(req.body?.token);await limit(req,'invitation-check',80);const person=await validRow(db,hash);if(!person||!allowsInvitee(person))throw bad();
  res.json({firstName:person.first_name,email:person.invitation_email});
 });
 app.post('/api/invitations/accept',async(req,res)=>{
  if(!acceptEnabled)throw fail(403,'Activation des invitations temporairement indisponible.');
  const hash=checkedToken(req.body?.token);await limit(req,'invitation-accept',20);
  if(!passwordValid(req.body.password))throw fail(400,'Choisissez un mot de passe de 12 caractères minimum (256 octets maximum).');
  const person=await transaction(async client=>{
   const user=await validRow(client,hash,true);if(!user||!allowsInvitee(user))throw bad();const passwordHash=await hashPassword(req.body.password);
   const row=(await client.query('UPDATE users SET password_hash=$1,must_change=FALSE WHERE id=$2 RETURNING *',[passwordHash,user.id])).rows[0];
   await client.query('UPDATE employee_invitations SET used_at=now() WHERE user_id=$1 AND used_at IS NULL',[user.id]);
   await client.query('DELETE FROM sessions WHERE user_id=$1',[user.id]);return row;
  });res.json(await newSession(person,res));
 });
}
