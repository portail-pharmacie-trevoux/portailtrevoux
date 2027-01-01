import {registerScheduleWeekImport} from './schedule-week-import.mjs';
import {registerChuckAssistant} from './chuck-assistant.mjs';
import {registerEconomicIndicators} from './economic-indicators.mjs';
import {registerTrainingAttestationImport} from './training-attestation-import.mjs';
import {registerPortalQuickLinks} from './portal-quick-links.mjs';
import {registerContactDocuments} from './contact-documents.mjs';
import {migrateProcedureFiles} from './procedure-file-migration.mjs';
import {createGoogleConnectionHealth} from './google-connection-health.mjs';
import {merchandisingFreeReminders} from './merchandising-free-reminders.mjs';
import {registerMusicCSV} from './music-csv.mjs';
import {orderReminderEmails} from './order-reminder-emails.mjs';
import {registerMerchDocuments} from './merchandising-documents.mjs';
import {orderWeeklyReminders,sendOrderExample} from './order-reminders.mjs';
import {registerCalendarTasks} from './calendar-tasks.mjs';
import {challengeMonthlyReminders} from './challenge-reminders.mjs';
import {qualityMonthlyReminders} from './quality-reminders.mjs';
import {registerTiersPayant} from './quality-tiers-payant.mjs';
import {announceVersion11} from './version-announcement.mjs';
import {registerTemperatures} from './temperatures.mjs';
import {temperatureMaintenance} from './temperature-maintenance.mjs';
import {registerQualityErrors} from './quality-errors.mjs';
import {registerQualityColdChain} from './quality-cold-chain.mjs';
import {registerQualityTraining} from './quality-training.mjs';
import {registerQualityServices} from './quality-services.mjs';
import {importPortalManuals} from './portal-manuals.mjs';
import {registerMerchandising} from './merchandising.mjs';
import {registerOrderMFA} from './order-mfa.mjs';
import {registerOrderPlanning} from './order-planning.mjs';
import {registerCalendarReminders} from './calendar-reminders.mjs';
import {importLaboratories,importLaboratoryLogos} from './laboratory-import.mjs';
import {registerChallenges} from './challenges.mjs';
import {registerLaboratories} from './laboratories.mjs';
import {createYoutrust} from './youtrust.mjs';
import {registerHRDocuments} from './hr-documents.mjs';
import {registerNews,purgeNews,unreadNews} from './news.mjs';
import {registerMessageAutomationAdmin} from './message-automation-admin.mjs';
import {createInvitationMailer,registerInvitations,gmailSendScope,sameMailAccount} from './invitations.mjs';
import {registerEmployeeImport} from './employee-import.mjs';
import express from 'express';
import { importProcedureDocuments } from './procedure-import.mjs';
import {registerTrainingDocuments} from './training-documents.mjs';
import { registerProcedures } from './procedures.mjs';
import {procedureUploadJsonLimit,maxProcedureDocumentMiB} from './public/procedure-upload-limits.js';
import { registerContacts } from './contacts.mjs';
import { registerDirectoryCapabilities } from './employee-details.mjs';
import { registerCollaborateurs } from './collaborateurs.mjs';
import { createProductSources } from './product-sources.mjs';
import { registerSchedule } from './schedule.mjs';
import { createYouTube } from './youtube.mjs';
import { validateMusic, musicKey } from './music.mjs';
import pg from 'pg';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { hashPassword, verifyPassword, passwordValid, token, digest, encrypt, decrypt, universes, canAccess, canModify } from './security.mjs';

const root=fileURLToPath(new URL('.',import.meta.url));
const cleanUser=u=>({id:u.id,name:u.name,job:u.job,phone:u.phone||'',email:u.email,role:u.role,rights:u.rights,editRights:u.edit_rights||[],permissionsConfigured:!!u.permissions_configured,mustChange:u.must_change});
const fail=(status,message)=>Object.assign(new Error(message),{status});
export function createApp(db,config) {
  const allowsPortalUser=config.allowsPortalUser??(()=>true);
  const sessionFeatures=config.employeeAccountsReadOnly===true?{features:{employeeAccountsReadOnly:true,...(config.scalingoEmployeeLifecycle===true?{scalingoEmployeeLifecycle:true}:{}),...(config.scalingoAccountCreation===true?{scalingoAccountCreation:true}:{})}}:{};
  if(config.menuOnly===true)(sessionFeatures.features??={}).menuOnly=true;
  if(config.separateLeavePlanning===true)(sessionFeatures.features??={}).separateLeavePlanning=true;
  if(config.chuckAssistant===true)(sessionFeatures.features??={}).chuckAssistant=true;
  if(config.scalingoAutomationRuntime===true)(sessionFeatures.features??={}).automaticNewsArchive=true;
  if(config.scalingoAccountManagement===true)Object.assign(sessionFeatures.features??={}, {scalingoAccountManagement:true,invitationPreview:true,invitationSendingEnabled:config.invitationSendingEnabled===true});
  const app=express(), secret=config.secret, origin=new URL(config.origin).origin;
  const allowedOrigins=new Set([origin,...(config.allowedOrigins||[])]);
  const secure=origin.startsWith('https:');
  app.set('trust proxy',1); app.disable('x-powered-by');
  app.use((req,res,next)=>{
    res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'Permissions-Policy':'camera=(), microphone=(), geolocation=()'});
    if(secure)res.set('Strict-Transport-Security','max-age=31536000');
    next();
  });
  const jsonBody=express.json({limit:'16kb'});
  // Parse larger file uploads only after checking their session and edit rights.
  app.use((req,res,next)=>req.method==='POST'&&(['/api/contacts/parse-xlsx','/api/contacts/import','/api/order-planning/calendar-transfer/preview','/api/order-planning/calendar-transfer/apply','/api/schedule/import-week/preview','/api/schedule/import-week/commit','/api/laboratories/import','/api/economic-indicators/preview','/api/music/import','/api/merchandising/documents/import','/api/quality/tiers-payant/import','/api/quality/temperatures/import','/api/news','/api/training/documents/import','/api/procedures/import','/api/collaborateurs/scan','/api/collaborateurs/import-excel','/api/hr/documents/import','/api/quality/training/imports/analyze'].includes(req.path)||/^\/api\/merchandising\/promotions\/[1-9]\d*\/documents$/.test(req.path)||/^\/api\/quality\/services\/\d+\/icon$/.test(req.path)||/^\/api\/contacts\/\d+\/documents$/.test(req.path)||/^\/api\/laboratories\/\d+\/(logo|documents)$/.test(req.path)||/^\/api\/challenges\/\d+\/reports$/.test(req.path))?next():jsonBody(req,res,next));
  app.use((req,res,next)=>{
    if(['POST','PUT','PATCH','DELETE'].includes(req.method) && !allowedOrigins.has(req.get('origin')))return next(fail(403,'Origine de la demande refusée.'));
    next();
  });
  app.use(async(req,res,next)=>{
    const cookie=req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith('trevoux_session='))?.slice(16);
    if(cookie && /^[\w-]{43}$/.test(cookie)){
      const {rows}=await db.query('SELECT s.id AS session_id,s.csrf,u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=$1 AND s.expires_at>now() AND u.active=TRUE',[digest(cookie)]);
      if(rows[0]&&allowsPortalUser(rows[0]))req.auth=rows[0];
    }
    next();
  });
  const auth=(req,res,next)=>req.auth?next():next(fail(401,'Connectez-vous pour continuer.'));
  const ready=(req,res,next)=>req.auth?.must_change?next(fail(403,'Changez votre mot de passe provisoire.')):next();
  const admin=(req,res,next)=>req.auth?.role==='admin'?next():next(fail(403,'Accès réservé à l’administrateur.'));
  const csrf=(req,res,next)=>req.get('x-csrf-token')===req.auth?.csrf?next():next(fail(403,'Session à actualiser.'));
  const viewUniverse=name=>(req,res,next)=>canAccess(req.auth,name)?next():next(fail(403,'Accès refusé.'));
  const editUniverse=name=>(req,res,next)=>canModify(req.auth,name)?next():next(fail(403,'Cet univers est en consultation seule pour votre compte.'));
  const getSetting=async key=>(await db.query('SELECT value FROM settings WHERE key=$1',[key])).rows[0]?.value;
  const setSetting=async(key,value)=>db.query('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[key,value]);
  async function publish(universe,title,key=null) {
    await db.query('INSERT INTO publications(universe,title,source_key) VALUES($1,$2,$3) ON CONFLICT(source_key) DO NOTHING',[universe,title,key]);
  }
  if(config.chuckAssistant===true)registerChuckAssistant({app,db,auth,ready,csrf,fail,menuOnly:config.menuOnly===true,initialAccessEmail:config.initialAccessEmail});
  registerPortalQuickLinks({app,db,auth,ready,admin,csrf,fail});
  registerTrainingDocuments({app,db,auth,ready,csrf,viewUniverse,editUniverse,fail,publish,uploadParser:express.json({limit:'15mb'})});
  registerProcedures({app,db,auth,ready,admin,adminManagement:config.procedureAdminManagement===true&&!config.menuOnly,csrf,viewUniverse,editUniverse,fail,publish,uploadParser:express.json({limit:procedureUploadJsonLimit})});
  registerMerchDocuments({app,db,auth,ready,csrf,viewUniverse,editUniverse,canModify,fail,uploadParser:express.json({limit:'70mb'})});
  registerMerchandising({app,db,auth,ready,csrf,viewUniverse,editUniverse,fail,canModify,searchWeb:config.merchandisingSearch,uploadParser:express.json({limit:'15mb'})});
  registerTemperatures({app,db,auth,ready,admin,csrf,viewUniverse,fail,assessmentCompatibility:config.temperatureAssessmentCompatibility===true,uploadParser:express.json({limit:'22mb'})});
  registerTiersPayant({app,db,auth,ready,csrf,viewUniverse,fail,uploadParser:express.json({limit:'200kb'})});
  registerQualityErrors({app,db,auth,ready,csrf,viewUniverse,fail,freshDirectory:config.menuOnly===true,initialAccessEmail:config.initialAccessEmail});
  registerQualityColdChain({app,db,auth,ready,csrf,viewUniverse,fail});
  registerQualityTraining({app,db,auth,ready,viewUniverse,fail,structuredFields:config.trainingAttestationsEnabled===true,freshDirectory:config.menuOnly===true,initialAccessEmail:config.initialAccessEmail});
  if(config.trainingAttestationsEnabled===true)registerTrainingAttestationImport({app,db,auth,ready,csrf,viewUniverse,fail,freshDirectory:config.menuOnly===true,initialAccessEmail:config.initialAccessEmail});
  registerQualityServices({app,db,auth,ready,admin,csrf,viewUniverse,fail,freshDirectory:config.menuOnly===true,initialAccessEmail:config.initialAccessEmail,uploadParser:express.json({limit:'3mb'})});
  registerContacts({app,db,auth,ready,admin,csrf,viewUniverse,fail,publish,uploadParser:express.json({limit:'2mb'}),...(config.menuOnly?{editUniverse,canModify}:{})});
  registerContactDocuments({app,db,auth,ready,admin,csrf,viewUniverse,fail,uploadParser:express.json({limit:'15mb'}),...(config.menuOnly?{editUniverse,canModify}:{})});
  const orderMFA=registerOrderMFA({app,db,auth,ready,csrf,viewUniverse,fail,secret,freshDirectory:config.menuOnly===true,initialAccessEmail:config.initialAccessEmail});
  app.use('/api/order-planning',auth,ready,viewUniverse("Outils d'aide aux commandes"),orderMFA.guard);
  registerOrderPlanning({app,db,auth,ready,csrf,viewUniverse,editUniverse,fail,secret,allowTeamOrderTracking:config.menuOnly===true});
  if(config.menuOnly===true)registerEconomicIndicators({app,db,auth,ready,admin,csrf,fail,editUniverse,marketWatchReader:config.marketWatchReader,uploadParser:express.json({limit:'28mb'})});
  registerNews({app,db,auth,ready,csrf,viewUniverse,fail,freshDirectory:config.menuOnly===true,initialAccessEmail:config.initialAccessEmail,purgeOnRead:config.purgeNewsOnRead!==false,autoArchive:config.scalingoAutomationRuntime===true,automationFields:config.messageAutomationAdminEnabled===true,uploadParser:express.json({limit:'15mb'})});
   // Scalingo has a single automation catalog and a persisted global control.
   if(config.messageAutomationAdminEnabled===true)registerMessageAutomationAdmin({app,db,auth,ready,admin,csrf,fail,scalingoRuntime:config.scalingoAutomationRuntime===true,allowRecipient:config.scalingoAutomationRuntime?config.allowsPortalUser:undefined});
  const youtrust=config.youtrustClient||createYoutrust({getSetting,setSetting,deleteSetting:key=>db.query('DELETE FROM settings WHERE key=$1',[key]),secret,origin,fail,config,fetchImpl:config.youtrustFetch});
  registerHRDocuments({app,db,auth,ready,admin,csrf,viewUniverse,fail,secret,publish,uploadParser:express.json({limit:'15mb'}),youtrust,freshDirectory:config.menuOnly===true,initialAccessEmail:config.initialAccessEmail});
  const allowedPublications=user=>universes.filter(name=>!['Collaborateurs','Actualités'].includes(name)&&canAccess(user,name));
  app.get('/api/publications',auth,ready,async(req,res)=>{
    const allowed=allowedPublications(req.auth);
    const {rows}=await db.query(`SELECT p.universe,COUNT(*) FILTER(WHERE p.id>COALESCE(r.last_id,0))::int AS unread,
      MAX(p.id)::text AS latest FROM publications p LEFT JOIN publication_reads r ON r.user_id=$1 AND r.universe=p.universe
      WHERE p.universe=ANY($2::text[]) AND COALESCE(p.source_key,'') NOT LIKE 'joke:%' GROUP BY p.universe`,[req.auth.id,allowed]);
    if(canAccess(req.auth,'Actualités'))rows.push({universe:'Actualités',unread:await unreadNews(db,req.auth.id,{autoArchive:config.scalingoAutomationRuntime===true})});
    res.json(rows);
  });
  app.get('/api/publications/:name',auth,ready,async(req,res)=>{
    if(!allowedPublications(req.auth).includes(req.params.name))throw fail(403,'Accès refusé.');
    const {rows}=await db.query(`SELECT p.id::text,p.title,p.created_at,p.id>COALESCE(r.last_id,0) AS unread
      FROM publications p LEFT JOIN publication_reads r ON r.user_id=$1 AND r.universe=p.universe
      WHERE p.universe=$2 AND COALESCE(p.source_key,'') NOT LIKE 'joke:%' ORDER BY p.id DESC LIMIT 20`,[req.auth.id,req.params.name]);
    res.json(rows);
  });
  app.post('/api/publications/:name/read',auth,ready,csrf,async(req,res)=>{
    const name=req.params.name,id=req.body.id;
    if(!allowedPublications(req.auth).includes(name))throw fail(403,'Accès refusé.');
    if(typeof id!=='string'||!/^\d{1,18}$/.test(id))throw fail(400,'Parution invalide.');
    await db.query(`INSERT INTO publication_reads(user_id,universe,last_id)
      SELECT $1,$2,COALESCE(MAX(id),0) FROM publications WHERE universe=$2 AND id<=$3::bigint
      ON CONFLICT(user_id,universe) DO UPDATE SET last_id=GREATEST(publication_reads.last_id,EXCLUDED.last_id)`,[req.auth.id,name,id]);
    res.json({ok:true});
  });
  registerSchedule({app,db,auth,ready,admin,csrf,canAccess,canModify,fail,freshDirectory:config.menuOnly===true,separateLeavePlanning:config.separateLeavePlanning===true,initialAccessEmail:config.initialAccessEmail});
  if(config.chuckAssistant===true)registerScheduleWeekImport({app,db,auth,ready,admin,csrf,viewUniverse,fail,uploadParser:express.json({limit:'256kb'}),freshDirectory:config.menuOnly===true,initialAccessEmail:config.initialAccessEmail});
  const callback=origin+'/auth/google/callback';
  const mailSender=config.mailEmail||'pharmacie.trevoux@gmail.com';
  const mailer=config.invitationMailer||createInvitationMailer({getSetting,setSetting,secret,clientId:config.googleId,clientSecret:config.googleSecret,sender:mailSender,fail,fetchImpl:config.mailFetch});
  registerLaboratories({app,db,auth,ready,csrf,viewUniverse,fail,publish,mailer,adminWrites:config.menuOnly===true,freshDirectory:config.menuOnly===true,initialAccessEmail:config.initialAccessEmail,...(config.menuOnly?{editUniverse}:{})});
  registerChallenges({app,db,auth,ready,csrf,viewUniverse,editUniverse,fail,secret,allowDelete:config.scalingoChallengeDeletion===true,freshDirectory:config.menuOnly===true,initialAccessEmail:config.initialAccessEmail,apiKey:config.openaiKey,model:config.employeeScanModel,mailer,fetchImpl:config.employeeScanFetch});
  const cookieOptions={httpOnly:true,secure,sameSite:'lax',path:'/',maxAge:8*60*60*1000};
  async function newSession(user,res){
    const raw=token(),session=digest(raw),csrfToken=token();
    await db.query("INSERT INTO sessions(id,user_id,csrf,expires_at) VALUES($1,$2,$3,now()+interval '8 hours')",[session,user.id,csrfToken]);
    res.cookie('trevoux_session',raw,cookieOptions);
    return {user:cleanUser(user),csrf:csrfToken,...sessionFeatures};
  }
  registerInvitations({app,db,auth,ready,admin,csrf,fail,secret,origin,mailer,newSession,sendEnabled:config.scalingoAccountManagement===true?config.invitationSendingEnabled===true:config.invitationSendingEnabled!==false,previewEnabled:config.scalingoAccountManagement===true,acceptEnabled:true,allowsInvitee:config.allowsInvitedUser});
  app.get('/health',async(req,res)=>{await db.query('SELECT 1');res.json({ok:true});});
  app.post('/api/login',async(req,res)=>{
    const email=typeof req.body.email==='string'?req.body.email.trim().toLowerCase():'';
    if(!email||email.length>254||typeof req.body.password!=='string'||Buffer.byteLength(req.body.password)>256)throw fail(400,'Adresse ou mot de passe invalide.');
    const keys=[digest('ip:'+req.ip),digest('email:'+email)];
    for(const key of keys){
      const {rows}=await db.query("INSERT INTO login_attempts(key,count,until_at) VALUES($1,1,now()+interval '15 minutes') ON CONFLICT(key) DO UPDATE SET count=CASE WHEN login_attempts.until_at<now() THEN 1 ELSE login_attempts.count+1 END,until_at=CASE WHEN login_attempts.until_at<now() THEN EXCLUDED.until_at ELSE login_attempts.until_at END RETURNING count",[key]);
      if(rows[0].count>20)throw fail(429,'Trop de tentatives. Réessayez dans 15 minutes.');
    }
    const user=(await db.query('SELECT * FROM users WHERE email=$1',[email])).rows[0];
    const valid=await verifyPassword(req.body.password,user?.password_hash||config.dummyHash);
    if(!user||!valid||!user.active||!allowsPortalUser(user))throw fail(401,'Adresse ou mot de passe incorrect.');
    if(req.auth)await db.query('DELETE FROM sessions WHERE id=$1',[req.auth.session_id]);
    res.json(await newSession(user,res));
  });
  app.get('/api/me',auth,(req,res)=>res.json({user:cleanUser(req.auth),csrf:req.auth.csrf,...sessionFeatures}));
  app.post('/api/logout',auth,csrf,async(req,res)=>{await db.query('DELETE FROM sessions WHERE id=$1',[req.auth.session_id]);res.clearCookie('trevoux_session',{...cookieOptions,maxAge:undefined});res.json({ok:true});});
  app.post('/api/password',auth,csrf,async(req,res)=>{
    if(!passwordValid(req.body.password))throw fail(400,'Choisissez un mot de passe de 12 caractères minimum (256 octets maximum).');
    if(!await verifyPassword(req.body.currentPassword,req.auth.password_hash))throw fail(400,'Mot de passe actuel incorrect.');
    if(req.body.password===req.body.currentPassword)throw fail(400,'Choisissez un nouveau mot de passe.');
    const hash=await hashPassword(req.body.password);
    await db.query('UPDATE users SET password_hash=$1,must_change=FALSE WHERE id=$2',[hash,req.auth.id]);
    await db.query('DELETE FROM sessions WHERE user_id=$1',[req.auth.id]);
    res.json(await newSession({...req.auth,password_hash:hash,must_change:false},res));
  });
  registerEmployeeImport({app,db,auth,ready,admin,csrf,fail,secret,apiKey:config.openaiKey,model:config.employeeScanModel,fetchImpl:config.employeeImportFetch??config.employeeScanFetch,requireConsent:config.employeeImportConsentRequired===true,previewRestrictions:config.employeeAccountsReadOnly?{accountReadOnly:config.scalingoAccountManagement!==true}:undefined,uploadParser:express.json({limit:'15mb'})});
  if(config.scalingoAccountManagement===true&&!config.menuOnly)registerDirectoryCapabilities({app,db,secret,auth,ready,directoryAccess:viewUniverse('Collaborateurs')});
  registerCollaborateurs({app,db,auth,ready,admin,csrf,fail,secret,feastCalendar:config.feastCalendar,scalingoAccountCreation:config.scalingoAccountCreation===true,scalingoAccountManagement:config.scalingoAccountManagement===true,freshDirectory:config.menuOnly===true,initialAccessEmail:config.initialAccessEmail,workbookParser:express.raw({type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',limit:'1mb'})});
  const calendarFetch=config.calendarFetch||fetch;
  async function googleTokens(){
    const stored=await getSetting('google_tokens');if(!stored)throw fail(409,'Google Agenda n’est pas connecté.');
    let tokens=decrypt(stored,secret);
    if(tokens.expires_at>Date.now()+60000)return tokens;
    if(!tokens.refresh_token)throw fail(409,'Reconnectez Google Agenda.');
    const result=await calendarFetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({client_id:config.googleId,client_secret:config.googleSecret,refresh_token:tokens.refresh_token,grant_type:'refresh_token'}),signal:AbortSignal.timeout(20000)});
    if(!result.ok)throw fail(result.status===429||result.status>=500?502:409,result.status===429||result.status>=500?'Google Agenda est momentanément indisponible. Nouvelle tentative automatique.':'L’autorisation Google doit être renouvelée.');
    const fresh=await result.json();tokens={...tokens,...fresh,expires_at:Date.now()+fresh.expires_in*1000};
    await setSetting('google_tokens',encrypt(tokens,secret));return tokens;
  }
  async function googleGet(path){
    const tokens=await googleTokens();const result=await calendarFetch('https://www.googleapis.com/calendar/v3/'+path,{headers:{Authorization:'Bearer '+tokens.access_token},signal:AbortSignal.timeout(20000)});
    if(!result.ok)throw fail(502,'Google Agenda est momentanément indisponible, ou cet agenda n’est pas accessible.');
    return result.json();
  }
  let syncing=null;
  async function sync(){
    if(syncing)return syncing;
    syncing=(async()=>{
      const calendar=await getSetting('calendar_id');if(!calendar)return;
      const now=Date.now(),events=[];let page;
      do {
        const params=new URLSearchParams({singleEvents:'true',orderBy:'startTime',maxResults:'2500',timeMin:new Date(now-30*86400000).toISOString(),timeMax:new Date(now+180*86400000).toISOString()});if(page)params.set('pageToken',page);
        const data=await googleGet('calendars/'+encodeURIComponent(calendar)+'/events?'+params);
        events.push(...(data.items||[]).filter(e=>e.status!=='cancelled').map(e=>({id:e.id,title:e.summary||'Événement',start:e.start,end:e.end,location:e.location||'',description:e.description||''})));page=data.nextPageToken;
        if(events.length>20000)throw fail(502,'Agenda trop volumineux pour la période sélectionnée.');
      }while(page);
      const previous=(await db.query('SELECT events FROM calendar_cache WHERE singleton=TRUE')).rows[0]?.events;
      if(previous&&!config.menuOnly){
        const ids=new Set(previous.map(e=>e.id));
        const fresh=events.filter(e=>!ids.has(e.id)&&(e.end?.date||e.end?.dateTime||e.start?.date||e.start?.dateTime)>=new Date(now).toISOString().slice(0,10));
        for(const event of fresh)await publish('Agenda',event.title,'calendar:'+calendar+':'+event.id);
      }
      await db.query('INSERT INTO calendar_cache(singleton,events,synced_at) VALUES(TRUE,$1::jsonb,now()) ON CONFLICT(singleton) DO UPDATE SET events=EXCLUDED.events,synced_at=EXCLUDED.synced_at',[JSON.stringify(events)]);
      await setSetting('sync_error','');
    })().catch(async error=>{await setSetting('sync_error',error.status?error.message:'Échec de la synchronisation. Réessayez plus tard.');throw error;}).finally(()=>{syncing=null;});return syncing;
  }
  const youtube=createYouTube({db,config,secret,getSetting,setSetting,fail,encrypt,decrypt,fetchImpl:config.youtubeFetch||fetch});
  const youtubeMusic=createYouTube({db,config,secret,getSetting,setSetting,fail,encrypt,decrypt,playlistTarget:'music',fetchImpl:config.youtubeFetch||fetch});
  app.get('/api/youtube-music/status',auth,ready,viewUniverse('Fun'),async(req,res)=>res.json(await youtubeMusic.status()));
  app.get('/api/youtube-music/playlists',auth,ready,admin,async(req,res)=>{const selected=await youtubeMusic.status();res.json(selected.playlistId?[{id:selected.playlistId,name:selected.playlistName}]:[]);});
  app.post('/api/youtube-music/playlist',auth,ready,admin,csrf,async(req,res)=>{const selected=await youtubeMusic.status();if(!selected.playlistId||req.body.id!==selected.playlistId)throw fail(409,'La playlist équipe est la seule destination autorisée.');res.json(await youtubeMusic.choosePlaylist(req.body.id));});
  app.post('/api/youtube-music/playlists',auth,ready,admin,csrf,async(req,res)=>{throw fail(409,'Utilisez la playlist équipe déjà configurée, créée dans YouTube Music.');});
  app.get('/api/youtube/status',auth,ready,viewUniverse('Fun'),async(req,res)=>res.json(await youtube.status()));
  app.post('/api/youtube/connect',auth,ready,admin,csrf,async(req,res)=>{
    if(config.enforceOAuthCanonicalOrigin===true&&req.get('host')!==new URL(origin).host)throw fail(409,'Ouvrez la session administrateur sur '+origin+'/trevoux pour établir cette connexion.');
    if(!config.googleId||!config.googleSecret)throw fail(409,'La configuration Google du portail doit être complétée.');
    const state='youtube_'+token(),verifier=token();
    await db.query("UPDATE sessions SET oauth_state=$1,oauth_expires=now()+interval '10 minutes',oauth_verifier=$2 WHERE id=$3",[digest(state),verifier,req.auth.session_id]);
    const params=new URLSearchParams({client_id:config.googleId,redirect_uri:callback,response_type:'code',scope:youtube.scope,access_type:'offline',prompt:'select_account consent',state,code_challenge:Buffer.from(digest(verifier),'hex').toString('base64url'),code_challenge_method:'S256'});
    res.json({url:'https://accounts.google.com/o/oauth2/v2/auth?'+params});
  });
  app.get('/api/youtube/playlists',auth,ready,admin,async(req,res)=>res.json(await youtube.playlists()));
  app.post('/api/youtube/playlist',auth,ready,admin,csrf,async(req,res)=>res.json(await youtube.choosePlaylist(req.body.id)));
  app.post('/api/youtube/playlists',auth,ready,admin,csrf,async(req,res)=>res.status(201).json(await youtube.createPlaylist(req.body.title)));
  app.post('/api/youtube/disconnect',auth,ready,admin,csrf,async(req,res)=>{
    await db.query("DELETE FROM settings WHERE key IN ('youtube_tokens','youtube_channel_id','youtube_channel_name','youtube_playlist_id','youtube_playlist_name','youtube_music_playlist_id','youtube_music_playlist_name')");
    res.json({ok:true});
  });
  app.post('/api/mail/connect',auth,ready,admin,csrf,async(req,res)=>{
    if(config.enforceOAuthCanonicalOrigin===true&&req.get('host')!==new URL(origin).host)throw fail(409,'Ouvrez la session administrateur sur '+origin+'/trevoux pour établir cette connexion.');
    if(!config.googleId||!config.googleSecret)throw fail(409,'La configuration Google du portail doit être complétée.');
    const state='mail_'+token(),verifier=token();
    await db.query("UPDATE sessions SET oauth_state=$1,oauth_expires=now()+interval '10 minutes',oauth_verifier=$2 WHERE id=$3",[digest(state),verifier,req.auth.session_id]);
    const params=new URLSearchParams({client_id:config.googleId,redirect_uri:callback,response_type:'code',scope:'openid email '+gmailSendScope,access_type:'offline',prompt:'consent',login_hint:mailSender,state,code_challenge:Buffer.from(digest(verifier),'hex').toString('base64url'),code_challenge_method:'S256'});
    res.json({url:'https://accounts.google.com/o/oauth2/v2/auth?'+params});
  });
  app.post('/api/mail/disconnect',auth,ready,admin,csrf,async(req,res)=>{await db.query("DELETE FROM settings WHERE key='mail_tokens'");res.json({ok:true});});
  app.post('/api/google/connect',auth,ready,admin,csrf,async(req,res)=>{
    if(config.enforceOAuthCanonicalOrigin===true&&req.get('host')!==new URL(origin).host)throw fail(409,'Ouvrez la session administrateur sur '+origin+'/trevoux pour établir cette connexion.');
    if(!config.googleId||!config.googleSecret)throw fail(409,'La configuration Google du portail doit être complétée.');
    const state=token(),verifier=token();
    await db.query("UPDATE sessions SET oauth_state=$1,oauth_expires=now()+interval '10 minutes',oauth_verifier=$2 WHERE id=$3",[digest(state),verifier,req.auth.session_id]);
    const params=new URLSearchParams({client_id:config.googleId,redirect_uri:callback,response_type:'code',scope:'openid email https://www.googleapis.com/auth/calendar.events.readonly https://www.googleapis.com/auth/calendar.calendarlist.readonly',access_type:'offline',prompt:'consent',login_hint:config.googleEmail,state,code_challenge:Buffer.from(digest(verifier),'hex').toString('base64url'),code_challenge_method:'S256'});
    res.json({url:'https://accounts.google.com/o/oauth2/v2/auth?'+params});
  });
  app.get('/auth/google/callback',auth,ready,admin,async(req,res)=>{
    const state=typeof req.query.state==='string'?req.query.state:'';
    const {rows}=await db.query('UPDATE sessions SET oauth_state=NULL,oauth_expires=NULL,oauth_verifier=NULL WHERE id=$1 AND oauth_state=$2 AND oauth_expires>now() RETURNING $3::text AS verifier',[req.auth.session_id,digest(state),(await db.query('SELECT oauth_verifier FROM sessions WHERE id=$1',[req.auth.session_id])).rows[0]?.oauth_verifier]);
    if(!state||!rows[0])throw fail(400,'Autorisation expirée. Relancez la connexion Google.');
    const forYouTube=state.startsWith('youtube_'),forMail=state.startsWith('mail_');
    const calendarReturn=config.menuOnly?'/trevoux':'/';
    if(req.query.error)return res.redirect(forMail?'/?mail=refused':forYouTube?'/?youtube=refused':calendarReturn+'?google=refused');
    if(typeof req.query.code!=='string')throw fail(400,'Autorisation Google invalide.');
    const oauthFetch=config.oauthFetch||calendarFetch;
    const result=await oauthFetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({client_id:config.googleId,client_secret:config.googleSecret,code:req.query.code,grant_type:'authorization_code',redirect_uri:callback,code_verifier:rows[0].verifier}),signal:AbortSignal.timeout(20000)});
    if(!result.ok)throw fail(400,'Connexion Google impossible. Vérifiez les réglages puis réessayez.');
    const tokens=await result.json();
    if(forYouTube){await youtube.connect(tokens);return res.redirect('/?youtube=connected');}
    const identity=await oauthFetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+tokens.access_token},signal:AbortSignal.timeout(20000)});
    const profile=identity.ok?await identity.json():{};
    if(!profile.email_verified||(forMail?!sameMailAccount(profile.email,mailSender):profile.email?.toLowerCase()!==config.googleEmail.toLowerCase()))throw fail(403,'Connectez le compte Google de la pharmacie.');
    const scopes=new Set((tokens.scope||'').split(' '));
    if(forMail){
      if(!scopes.has(gmailSendScope)||!tokens.refresh_token)throw fail(400,'Autorisez l’envoi des e-mails depuis la pharmacie.');
      tokens.sender=mailSender;tokens.expires_at=Date.now()+tokens.expires_in*1000;
      await setSetting('mail_tokens',encrypt(tokens,secret));await setSetting('mail_connection_health','');return res.redirect('/?mail=connected');
    }
    if(!scopes.has('https://www.googleapis.com/auth/calendar.events.readonly')||!scopes.has('https://www.googleapis.com/auth/calendar.calendarlist.readonly'))throw fail(400,'Autorisez la lecture des agendas et des événements.');
    if(!tokens.refresh_token)throw fail(400,'Autorisation automatique absente. Relancez la connexion Google.');
    tokens.expires_at=Date.now()+tokens.expires_in*1000;
    await setSetting('google_tokens',encrypt(tokens,secret));res.redirect(calendarReturn+'?google=connected');
  });
  const connectionHealth=createGoogleConnectionHealth({getSetting,setSetting,mailer,configured:!!(config.googleId&&config.googleSecret),readCalendar:async()=>({tokens:!!await getSetting('google_tokens'),calendarId:await getSetting('calendar_id'),error:await getSetting('sync_error')||'',syncedAt:(await db.query('SELECT synced_at FROM calendar_cache WHERE singleton=TRUE')).rows[0]?.synced_at})});
  app.get('/api/integrations/google-health',auth,ready,admin,async(req,res)=>{res.set('Cache-Control','no-store');res.json(await connectionHealth.status());});
  app.get('/api/google/status',auth,ready,admin,async(req,res)=>res.json({configured:!!(config.googleId&&config.googleSecret),connected:!!await getSetting('google_tokens'),calendarId:await getSetting('calendar_id')||'',calendarName:await getSetting('calendar_name')||'',error:await getSetting('sync_error')||'',callback}));
  if(config.bentoAgenda)app.post('/api/google/verify-calendar',auth,ready,admin,csrf,async(req,res)=>{
    const calendar=await getSetting('calendar_id');
    if(!calendar)throw fail(409,'Aucun agenda Google n’est sélectionné.');
    const tokens=await googleTokens();
    const headers={Authorization:'Bearer '+tokens.access_token};
    const identity=await config.oauthFetch('https://openidconnect.googleapis.com/v1/userinfo',{headers,signal:AbortSignal.timeout(20000)});
    if(!identity.ok)throw fail(502,'Impossible de vérifier le compte Google associé à l’autorisation.');
    const profile=await identity.json();
    if(!profile.email_verified||profile.email?.toLowerCase()!==config.googleEmail.toLowerCase())throw fail(403,'L’autorisation Google correspond à un autre compte.');
    const events=await calendarFetch('https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(calendar)+'/events?maxResults=1',{headers,signal:AbortSignal.timeout(20000)});
    if(events.status===401)throw fail(409,'L’autorisation Google doit être renouvelée.');
    if(!events.ok)throw fail(502,'Google ne permet pas de lire les événements de l’agenda sélectionné.');
    res.set('Cache-Control','no-store').json({ok:true});
  });
  app.get('/api/google/calendars',auth,ready,admin,async(req,res)=>{
    const items=[];let page;
    do{const d=await googleGet('users/me/calendarList?maxResults=250'+(page?'&pageToken='+encodeURIComponent(page):''));items.push(...(d.items||[]).map(c=>({id:c.id,name:c.summary})));page=d.nextPageToken;}while(page);
    res.json(items);
  });
  app.post('/api/google/calendar',auth,ready,admin,csrf,async(req,res)=>{
    if(typeof req.body.id!=='string'||req.body.id.length>500)throw fail(400,'Agenda invalide.');
    const calendar=await googleGet('users/me/calendarList/'+encodeURIComponent(req.body.id));
    if(syncing){try{await syncing;}catch{}}
    await setSetting('calendar_id',calendar.id);await setSetting('calendar_name',calendar.summary||'Agenda équipe');
    await db.query('DELETE FROM calendar_cache');await sync();res.json({ok:true});
  });
  app.post('/api/google/disconnect',auth,ready,admin,csrf,async(req,res)=>{
    // Remove the local authorization and cached events, even if Google is unavailable.
    if(syncing){try{await syncing;}catch{}}
    const stored=await getSetting('google_tokens');
    await db.query("DELETE FROM settings WHERE key IN ('google_tokens','calendar_id','calendar_name','sync_error')");await db.query('DELETE FROM calendar_cache');
    if(stored){const t=decrypt(stored,secret);try{await calendarFetch('https://oauth2.googleapis.com/revoke',{method:'POST',body:new URLSearchParams({token:t.refresh_token||t.access_token}),signal:AbortSignal.timeout(10000)});}catch{}}
    res.json({ok:true});
  });
  app.post('/api/google/sync',auth,ready,admin,csrf,async(req,res)=>{await sync();res.json({ok:true});});
  registerCalendarTasks({app,db,auth,ready,csrf,viewUniverse,fail,taskCompletion:config.bentoAgenda,personalOnly:config.menuOnly,initialAccessEmail:config.initialAccessEmail});
  const personalCalendarEvents=registerCalendarReminders({app,db,auth,ready,csrf,viewUniverse,fail,getSetting,taskCompletion:config.bentoAgenda});
  app.get('/api/calendar',auth,ready,async(req,res)=>{
    if(!canAccess(req.auth,'Agenda'))throw fail(403,'Vous n’avez pas accès à l’agenda.');
    const cached=(await db.query('SELECT * FROM calendar_cache WHERE singleton=TRUE')).rows[0];
    if((config.calendarReadThrough!==false||config.menuOnly&&config.capabilities?.calendar)&&(!cached||Date.now()-new Date(cached.synced_at).getTime()>15*60000)){try{await sync();}catch{}}
    const current=(await db.query('SELECT * FROM calendar_cache WHERE singleton=TRUE')).rows[0];
    res.json({name:await getSetting('calendar_name')||'Agenda équipe',events:await personalCalendarEvents(req.auth.id,current?.events||[]),syncedAt:current?.synced_at||null,error:await getSetting('sync_error')||'',connected:!!await getSetting('google_tokens')});
  });


  registerMusicCSV({app,db,auth,ready,admin,csrf,fail});
  app.post('/api/music/import',auth,ready,admin,csrf,express.json({limit:'64kb'}),async(req,res)=>{
    if(!Array.isArray(req.body.tracks)||!req.body.tracks.length||req.body.tracks.length>25)throw fail(400,'Importez de 1 à 25 morceaux par lot.');
    const tracks=req.body.tracks.map(validateMusic);
    const {rows}=await db.query(`INSERT INTO music_tracks(artist,title,track_key,contributor,source)
      SELECT item->>'artist',item->>'title',item->>'trackKey','','import'
      FROM jsonb_array_elements($1::jsonb) item
      ON CONFLICT(track_key) DO NOTHING RETURNING id`,[JSON.stringify(tracks)]);
    if(rows.length)await publish('Fun',rows.length+' nouveau'+(rows.length>1?'x titres importés':' titre importé'));
    res.json({added:rows.length,duplicates:tracks.length-rows.length});
  });
  app.get('/api/music',auth,ready,viewUniverse('Fun'),async(req,res)=>{
    res.json((await db.query(`SELECT t.id,t.artist,t.title,t.contributor,t.source,t.created_at,
      CASE WHEN t.source='proposal' THEN t.created_at::text ELSE p.value END AS proposed_at
      FROM music_tracks t LEFT JOIN settings p ON p.key='music-proposed-at:'||t.id
      WHERE $1::boolean OR t.source<>'proposal' ORDER BY t.created_at DESC,t.id DESC`,[config.menuOnly===true])).rows);
  });
  if(config.menuOnly){
    app.post('/api/music/proposals',auth,ready,viewUniverse('Fun'),csrf,async(req,res)=>{
      const {artist,title,trackKey}=validateMusic(req.body);
      const {rows}=await db.query(`INSERT INTO music_tracks(artist,title,track_key,contributor,added_by,source)
        VALUES($1,$2,$3,$4,$5,'proposal') ON CONFLICT(track_key) DO NOTHING
        RETURNING id,artist,title,contributor,source,created_at,created_at AS proposed_at`,[artist,title,trackKey,req.auth.name,req.auth.id]);
      if(!rows[0])throw fail(409,'Ce morceau est déjà dans la liste ou en attente de validation.');
      res.status(201).json(rows[0]);
    });
    app.post('/api/music/proposals/:id/approve',auth,ready,admin,csrf,async(req,res)=>{
      const id=Number(req.params.id);
      if(!Number.isInteger(id)||id<1||id>2147483647)throw fail(400,'Proposition invalide.');
      const {rows}=await db.query(`WITH proposal AS (
          SELECT id,created_at FROM music_tracks WHERE id=$1 AND source='proposal' FOR UPDATE
        ), approved AS (
          UPDATE music_tracks t SET source='validated',created_at=now() FROM proposal p WHERE t.id=p.id
          RETURNING t.id,t.artist,t.title,t.contributor,t.source,t.created_at,p.created_at AS proposed_at
        ), recorded AS (
          INSERT INTO settings(key,value) SELECT 'music-proposed-at:'||id,proposed_at::text FROM approved
        ) SELECT * FROM approved`,[id]);
      if(!rows[0])throw fail(409,'Cette proposition a déjà été traitée.');
      res.json(rows[0]);
    });
  }
  app.post('/api/music',auth,ready,editUniverse('Fun'),csrf,async(req,res)=>{
    const {artist,title,trackKey}=validateMusic(req.body);
    const {rows}=await db.query("INSERT INTO music_tracks(artist,title,track_key,contributor,added_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(track_key) DO NOTHING RETURNING id,artist,title,contributor,source,created_at",[artist,title,trackKey,req.auth.name,req.auth.id]);
    if(!rows[0])throw fail(409,'Ce morceau figure déjà dans la liste partagée.');
    await publish('Fun',title+' — '+artist,'music:'+rows[0].id);
    res.status(201).json(rows[0]);
  });
  app.delete('/api/music/:id',auth,ready,admin,csrf,async(req,res)=>{
    const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)throw fail(400,'Morceau invalide.');
    const {rowCount}=await db.query('DELETE FROM music_tracks WHERE id=$1',[id]);
    if(!rowCount)throw fail(404,'Ce morceau ne figure plus dans la sélection.');
    res.json({ok:true});
  });
  const products=createProductSources({origin,serpKey:config.serpKey});
  app.get('/api/promoflash/product/:ean',auth,ready,viewUniverse('Outils de calculs rapides'),async(req,res)=>{const result=await products.product(req.params.ean);res.json({...result,image:result.image?'/api/promoflash/image/'+req.params.ean:''});});
  app.get('/api/promoflash/image/:ean',auth,ready,viewUniverse('Outils de calculs rapides'),async(req,res)=>{const result=await products.image(req.params.ean);res.type(result.type).send(Buffer.from(result.bytes));});
  app.get('/api/promoflash/prices/:ean',auth,ready,viewUniverse('Outils de calculs rapides'),async(req,res)=>res.json(await products.prices(req.params.ean)));
  app.get('/api/universes/:name',auth,ready,(req,res)=>{if(!canAccess(req.auth,req.params.name))throw fail(403,'Accès refusé.');res.json({items:[]});});
  if(config.homepageHTML)app.get(['/','/index.html'],(req,res)=>res.type('html').send(config.homepageHTML));
  app.use(express.static(root+'public',{index:'index.html',etag:false}));
  app.use((error,req,res,next)=>{
    if(error.code==='23505')return res.status(409).json({error:'Cette adresse e-mail est déjà utilisée.'});
    const status=error.status||500;
    if(status===413)return res.status(413).json({error:req.path==='/api/economic-indicators/preview'?'Le PDF dépasse la limite de 20 Mo.':req.path==='/api/music/import'?'Lot d’import trop volumineux : 64 Ko maximum.':req.path==='/api/procedures/import'?`Le fichier dépasse la limite de ${maxProcedureDocumentMiB} Mo.`:/^\/api\/laboratories\/[1-9]\d*\/logo$/.test(req.path)?'Le logo dépasse la limite de 2 Mo.':'Le fichier dépasse la limite de 10 Mo.'});
    if(status>=500)console.error('Erreur du portail:',error.code||error.name); // Do not log tokens or request bodies.
    res.status(status).json({error:status===500?'Le service est momentanément indisponible.':error.message,...(error.code==='MFA_REQUIRED'?{code:'MFA_REQUIRED'}:{})});
  });
  return {app,sync,mailer,connectionHealth};
}

export async function initialize(db,config,{technicalOnly=false}={}){
  await db.query(await readFile(new URL('./schema.sql',import.meta.url),'utf8'));
  if(technicalOnly)return;
  await orderWeeklyReminders(db,config.secret);
  await sendOrderExample(db,config.secret);
  await qualityMonthlyReminders(db);
  await challengeMonthlyReminders(db);
  await temperatureMaintenance(db);
  await purgeNews(db);
  await importProcedureDocuments(db,config.procedureImport);
  const procedureFiles=await migrateProcedureFiles(db,config.procedureFilesImport);if(procedureFiles.failed.length)console.error('Fichiers de procédures à réimporter : '+procedureFiles.failed.join(','));
  await importPortalManuals(db);
  await importLaboratories(db,config.laboratoryImport);
  await importLaboratoryLogos(db,config.laboratoryLogosImport);
  const initialMusic=JSON.parse(await readFile(new URL('./music-seed.json',import.meta.url),'utf8'));
  const seed=initialMusic.map(t=>({...t,trackKey:musicKey(t.artist,t.title)}));
  await db.query(`INSERT INTO music_tracks(artist,title,track_key,contributor,source)
    SELECT item->>'artist',item->>'title',item->>'trackKey',item->>'contributor','import'
    FROM jsonb_array_elements($1::jsonb) item ON CONFLICT(track_key) DO NOTHING`,[JSON.stringify(seed)]);
  await db.query("UPDATE users SET name='Nicolas Marchand',first_name='Nicolas',last_name='Marchand' WHERE role='admin' AND lower(email)='pharmaciedetrevoux@gmail.com'");
  const count=(await db.query("SELECT COUNT(*) AS count FROM users WHERE role='admin'")).rows[0].count;
  if(Number(count)===0){
    if(!passwordValid(config.adminPassword))throw new Error('ADMIN_PASSWORD doit contenir au moins 12 caractères.');
    await db.query("INSERT INTO users(name,first_name,last_name,job,email,password_hash,role,rights,must_change) VALUES($1,'Nicolas','Marchand',$2,$3,$4,'admin',$5::jsonb,TRUE)",['Nicolas Marchand','Titulaire',config.adminEmail.toLowerCase(),await hashPassword(config.adminPassword),JSON.stringify(universes)]);
  }
  await announceVersion11(db);
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  // Scalingo staging safety gate: no database access, imports, mail, OAuth or scheduled jobs.
  // Set SCALINGO_PREVIEW_SAFE_MODE=true explicitly until isolated staging is approved.
  if(process.env.SCALINGO_PREVIEW_SAFE_MODE==='true'){
    const preview=express();
    preview.disable('x-powered-by');
    preview.get('/',(_req,res)=>res.status(200).type('text/plain').send('Portail+ : environnement de préparation, application non activée.'));
    preview.get('/health',(_req,res)=>res.status(200).json({status:'staging-only'}));
    const server=preview.listen(Number(process.env.PORT)||3000,'0.0.0.0');
    process.on('SIGTERM',()=>server.close());
  }else{
  const env=process.env,config={youtrustKey:env.YOUTRUST_API_KEY,youtrustEnvironment:env.YOUTRUST_ENVIRONMENT,mailEmail:env.MAIL_SENDER_EMAIL||'pharmacie.trevoux@gmail.com',openaiKey:env.OPENAI_API_KEY,employeeScanModel:env.EMPLOYEE_SCAN_MODEL,procedureImport:env.PROCEDURES_IMPORT_JSON,procedureFilesImport:env.PROCEDURE_FILES_IMPORT_JSON,laboratoryImport:env.LABORATORIES_IMPORT_JSON,laboratoryLogosImport:env.LABORATORY_LOGOS_IMPORT_JSON,serpKey:env.SERPAPI_KEY,origin:env.APP_URL||env.RENDER_EXTERNAL_URL,secret:env.APP_SECRET,adminEmail:env.ADMIN_EMAIL||'pharmacie.trevoux@gmail.com',adminPassword:env.ADMIN_PASSWORD,googleId:env.GOOGLE_CLIENT_ID,googleSecret:env.GOOGLE_CLIENT_SECRET,googleEmail:env.GOOGLE_ACCOUNT_EMAIL||'pharmacie.trevoux@gmail.com'};
  if(!env.DATABASE_URL||!config.origin||!config.secret||config.secret.length<32)throw new Error('Renseignez DATABASE_URL, APP_URL (ou RENDER_EXTERNAL_URL) et APP_SECRET (32 caractères minimum).');
  if(env.NODE_ENV==='production'&&!config.origin.startsWith('https://'))throw new Error('HTTPS requis en production.');
  // Render lance directement node server.mjs : préparer les médias avant de servir le portail.
  await import('./cache-portal-media.mjs');
  // Scalingo-only opt-in. Render and other environments keep their existing connection behavior.
  const scalingoTls=env.SCALINGO_REQUIRE_DB_TLS==='true';
  const databaseUrl=scalingoTls?new URL(env.DATABASE_URL):null;
  if(databaseUrl){
    // node-postgres connection-string SSL parameters override the explicit ssl object.
    for(const key of ['sslmode','sslcert','sslkey','sslrootcert'])databaseUrl.searchParams.delete(key);
  }
  const db=new pg.Pool({connectionString:databaseUrl?databaseUrl.toString():env.DATABASE_URL,max:10,...(scalingoTls?{ssl:{rejectUnauthorized:true}}:{})});
  if(scalingoTls){
    // Serialize startup migrations/imports across Scalingo web replicas.
    // A dedicated connection retains the session advisory lock while initialize()
    // uses the pool; releasing it in finally also covers initialization failures.
    const startupLock=await db.connect();
    let startupLocked=false;
    try{
      await startupLock.query('SELECT pg_advisory_lock(20261028, 2)');
      startupLocked=true;
      await initialize(db,config,{technicalOnly:env.SCALINGO_ENABLE_BUSINESS_STARTUP!=='true'});
    }finally{
      if(startupLocked){
        try{await startupLock.query('SELECT pg_advisory_unlock(20261028, 2)');startupLock.release();}
        catch(err){console.error('Libération du verrou de démarrage impossible :',err.message);startupLock.release(true);}
      }else startupLock.release(true);
    }
  }else await initialize(db,config);
  config.dummyHash=await hashPassword(token());
  const {app,sync,mailer,connectionHealth}=createApp(db,config);
  const server=app.listen(Number(env.PORT)||3000,'0.0.0.0',()=>console.log('Portail démarré.'));
  const tick=async()=>{try{await connectionHealth.checkMail();}catch{console.error('Connexion Gmail à vérifier.');}try{await orderWeeklyReminders(db,config.secret);await orderReminderEmails(db,mailer,config.origin);}catch{console.error('Rappels des commandes à vérifier.');}try{await challengeMonthlyReminders(db);}catch{console.error('Rappels des challenges à vérifier.');}try{await qualityMonthlyReminders(db);}catch{console.error('Rappels qualité à vérifier.');}try{await merchandisingFreeReminders(db);}catch{console.error('Rappel des emplacements merchandising à vérifier.');}try{await temperatureMaintenance(db);}catch{console.error('Suivi des températures à vérifier.');}try{await purgeNews(db);}catch{console.error('Messages à actualiser.');}try{await sync();await db.query('DELETE FROM sessions WHERE expires_at<now()');await db.query('DELETE FROM login_attempts WHERE until_at<now()');}catch{console.error('Synchronisation à vérifier dans le portail.');}};
  // One scheduler across all Scalingo web containers. A dedicated PostgreSQL
  // session holds the advisory lock for the entire run; never use pool.query
  // for a session-level lock, since that could release the connection early.
  const scheduledTick=async()=>{
    // No business reminders, mail, maintenance or sync on Scalingo without explicit approval.
    if(env.SCALINGO_REQUIRE_DB_TLS==='true'&&env.SCALINGO_ENABLE_SCHEDULED_JOBS!=='true')return;
    if(env.SCALINGO_REQUIRE_DB_TLS!=='true')return tick(); // Preserve Render behavior.
    let client,locked=false;
    try{
      client=await db.connect();
      const result=await client.query('SELECT pg_try_advisory_lock(20261028, 1) AS acquired');
      locked=result.rows[0]?.acquired===true;
      if(locked)await tick();
    }catch(err){
      console.error('Exécution planifiée Scalingo impossible :',err.message);
    }finally{
      if(client){
        if(locked){
          try{await client.query('SELECT pg_advisory_unlock(20261028, 1)');}
          catch(err){console.error('Libération du verrou planifié impossible :',err.message);client.release(true);client=null;}
        }
        if(client)client.release();
      }
    }
  };
  const timer=setInterval(()=>{void scheduledTick();},15*60000);void scheduledTick();
  process.on('SIGTERM',()=>{clearInterval(timer);server.close(()=>db.end());});
  }
}

