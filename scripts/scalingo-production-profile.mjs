// Opt-in production preparation. No initialize(), DDL, import, purge, timer or account creation.
import express from 'express';
import {sarahDirectoryIdentity} from '../collaborateurs.mjs';
import {readFile} from 'node:fs/promises';
import {zonePositions} from '../merchandising.mjs';
import {promotionCategory} from '../merchandising-promotions.mjs';
import {zoneGuidelines} from '../public/merchandising-rules.js';
import {exportMerchandising} from '../merchandising-export.mjs';
import {createApp} from '../server.mjs';
import {hashPassword,token} from '../security.mjs';
import {scalingoAllowedOrigins} from './scalingo-origins-preview.mjs';
import {scalingoHomepage,registerScalingoRetiredCalculations} from './scalingo-retired-calculations-preview.mjs';
import {registerScalingoWwwRedirect} from './scalingo-www-redirect.mjs';
import {registerScalingoTrevouxEntry} from './scalingo-trevoux-entry-preview.mjs';
import {scalingoAdminAuth,scalingoUniverseBoundary} from './scalingo-universal-rights.mjs';
import {isPersonalLeaveRoute} from './scalingo-personal-leave.mjs';
import {registerScalingoEmployeeRecords} from './scalingo-employee-records-preview.mjs';
import {registerScalingoAccountManagement} from './scalingo-accounts-preview.mjs';
import {createWebProductSearch} from '../merchandising-web-identity.mjs';
const refusal=(code,message=code)=>Object.assign(Error(message),{status:409,code});
function scalingoOrderExcelRoute(req){
 const {method,path}=req;
 return (['GET','HEAD'].includes(method)&&['/api/order-mfa/status','/api/order-planning','/api/order-planning/options','/api/order-planning/export.xlsx'].includes(path))
  ||(method==='POST'&&['/api/order-mfa/setup','/api/order-mfa/confirm','/api/order-mfa/unlock','/api/order-mfa/touch','/api/order-mfa/lock','/api/order-planning/import'].includes(path));
}
function freshDirectoryRoute(req){
 const path=req.path;
 const method=req.method;
 if((method==='GET'||method==='HEAD')&&['/api/users','/api/collaborateurs/registration-form','/api/collaborateurs/me/payroll','/api/schedule-posts'].includes(path))return true;
 if(method==='POST'&&['/api/users','/api/collaborateurs/import-excel'].includes(path))return true;
 if((method==='GET'||method==='HEAD')&&(path==='/api/leave-requests'||/^\/api\/leave-requests\/[1-9]\d*\/preview$/.test(path)))return true;
 if(method==='POST'&&(path==='/api/leave-requests'||/^\/api\/leave-requests\/[1-9]\d*\/(?:review|cancel)$/.test(path)))return true;
 if((method==='GET'||method==='HEAD')&&path==='/api/schedule')return true;
 if(method==='PUT'&&/^\/api\/schedule\/\d{4}-\d{2}-\d{2}\/day$/.test(path))return true;
 if(method==='POST'&&/^\/api\/schedule\/\d{4}-\d{2}-\d{2}\/(?:meal-ticket|apply-template|publish)$/.test(path))return true;
 if((method==='GET'||method==='HEAD')&&/^\/api\/schedule-templates(?:\/sources|\/[1-9]\d*)?$/.test(path))return true;
 if(method==='POST'&&path==='/api/schedule/people-order')return true;
 if(method==='POST'&&['/api/schedule/import-week/preview','/api/schedule/import-week/commit'].includes(path))return true;
 if(method==='POST'&&(path==='/api/schedule-templates'||/^\/api\/schedule-templates\/[1-9]\d*\/clear-day$/.test(path)))return true;
 if(method==='PUT'&&/^\/api\/schedule-templates\/[1-9]\d*(?:\/day)?$/.test(path))return true;
 if(method==='POST'&&path==='/api/schedule-posts')return true;
 if(method==='PUT'&&/^\/api\/schedule-posts\/[1-9]\d*$/.test(path))return true;
 const record=path.match(/^\/api\/users\/[1-9]\d*(?:\/(details|restore|invitation-preview|invitation))?$/);
 if(!record)return false;
 const action=record[1];
 return action==='details'?method==='GET'||method==='HEAD':action?method==='POST':method==='PUT'||method==='DELETE';
}
export function productionCapabilities(env){
 const approved=env.SCALINGO_EXTERNAL_SERVICES_APPROVED==='true',flag=name=>approved&&env[name]==='true';
 return Object.freeze({calendar:env.SCALINGO_ENABLE_GOOGLE_CALENDAR==='true',mailOAuth:flag('SCALINGO_ENABLE_MAIL_OAUTH'),mailDelivery:flag('SCALINGO_ENABLE_MAIL_DELIVERY'),youtube:flag('SCALINGO_ENABLE_YOUTUBE'),signatures:flag('SCALINGO_ENABLE_SIGNATURES'),analysis:flag('SCALINGO_ENABLE_AI_ANALYSIS'),productWeb:flag('SCALINGO_ENABLE_PRODUCT_WEB')});
}
export function productionConfig(env,adapters={}){
 const origin=env.APP_URL;if(!scalingoAllowedOrigins.includes(origin)||origin==='https://portailplus-officine.fr')throw refusal('APPROVED_CANONICAL_ORIGIN_REQUIRED');
 if(!env.APP_SECRET||env.APP_SECRET.length<32)throw refusal('SCALINGO_APP_SECRET_REQUIRED');
 if(env.SCALINGO_ENABLE_BUSINESS_STARTUP==='true')throw refusal('BUSINESS_STARTUP_SEED_FORBIDDEN');
 if(env.SCALINGO_ENABLE_SCHEDULED_JOBS==='true')throw refusal('PRODUCTION_SCHEDULER_NOT_RELEASED');
 const initialAccessEmail=env.SCALINGO_INITIAL_ACCESS_EMAIL;
 const menuOnly=env.SCALINGO_MENU_ONLY==='true';
 if(menuOnly&&!initialAccessEmail)throw refusal('INITIAL_ACCESS_EMAIL_REQUIRED');
 if(initialAccessEmail!==undefined&&(!/^[^\s@]+@[^\s@]+$/.test(initialAccessEmail)||initialAccessEmail!==initialAccessEmail.toLowerCase()||initialAccessEmail==='admin-test@portailplus.invalid'))throw refusal('INVALID_INITIAL_ACCESS_EMAIL');
 const capabilities=productionCapabilities(env),transport=adapters.fetch||fetch;
 const permit=(enabled,allowed)=>async(url,options={})=>{
  const u=new URL(String(url)),method=options.method||'GET';
  if(!enabled||u.protocol!=='https:'||u.username||u.password||!allowed(u,method))throw refusal('EXTERNAL_SERVICE_NOT_APPROVED','Service externe non autorisé sur Scalingo.');
  return transport(url,{...options,redirect:'error'});
 };
 const oauthDomain=u=>['oauth2.googleapis.com','openidconnect.googleapis.com'].includes(u.hostname);
 const calendarFetch=permit(capabilities.calendar,(u,method)=>oauthDomain(u)||u.hostname==='www.googleapis.com'&&u.pathname.startsWith('/calendar/v3/')&&method==='GET');
 const oauthFetch=permit(capabilities.calendar||capabilities.mailOAuth||capabilities.youtube,oauthDomain);
 const mailFetch=permit(capabilities.mailOAuth||capabilities.mailDelivery,(u,method)=>oauthDomain(u)||capabilities.mailDelivery&&u.hostname==='gmail.googleapis.com'&&u.pathname==='/gmail/v1/users/me/messages/send'&&method==='POST');
 const youtubeFetch=permit(capabilities.youtube,(u,method)=>oauthDomain(u)||u.hostname==='www.googleapis.com'&&u.pathname.startsWith('/youtube/v3/'));
 const analysisFetch=permit(capabilities.analysis||capabilities.productWeb,u=>u.hostname==='api.openai.com');
 const youtrustFetch=permit(capabilities.signatures,u=>['api.yousign.app','api-sandbox.yousign.app'].includes(u.hostname));
 const config={chuckAssistant:true,origin,allowedOrigins:scalingoAllowedOrigins,secret:env.APP_SECRET,homepageHTML:scalingoHomepage({bento:true}),bentoAgenda:true,scalingoChallengeDeletion:true,procedureAdminManagement:true,employeeAccountsReadOnly:true,scalingoEmployeeLifecycle:true,scalingoAccountCreation:true,scalingoAccountManagement:true,employeeImportConsentRequired:true,invitationSendingEnabled:capabilities.mailDelivery,messageAutomationAdminEnabled:true,trainingAttestationsEnabled:true,temperatureAssessmentCompatibility:true,purgeNewsOnRead:false,calendarReadThrough:false,enforceOAuthCanonicalOrigin:true,mailEmail:env.MAIL_SENDER_EMAIL||'',googleId:env.GOOGLE_CLIENT_ID||'',googleSecret:env.GOOGLE_CLIENT_SECRET||'',googleEmail:env.GOOGLE_ACCOUNT_EMAIL||'',openaiKey:capabilities.analysis?env.OPENAI_API_KEY:'',youtrustKey:capabilities.signatures?env.YOUTRUST_API_KEY:'',youtrustEnvironment:env.YOUTRUST_ENVIRONMENT,mailFetch,calendarFetch,oauthFetch,youtubeFetch,employeeScanFetch:analysisFetch,employeeImportFetch:analysisFetch,youtrustFetch,feastCalendar:async()=>({day:new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),feasts:[],names:[],available:false}),capabilities};
 if(initialAccessEmail){
  config.initialAccessEmail=initialAccessEmail;
  config.menuOnly=menuOnly;
  const teamInvitations=menuOnly&&capabilities.mailDelivery;
  const isSarahDirectoryAccount=user=>
   user.email?.trim().toLowerCase()==='factures.phdt@gmail.com'&&
   user.first_name?.trim().toLowerCase()==='sarah'&&
   user.last_name?.trim().toLowerCase()==='dias';
  config.allowsInvitedUser=user=>teamInvitations&&user?.active===true&&(
   (user.role==='employee'&&(user.directory_key?.startsWith('scalingo-new-directory:')||isSarahDirectoryAccount(user)))||
   (user.role==='admin'&&isSarahDirectoryAccount(user))
  );
  config.allowsPortalUser=user=>user?.active===true&&(
   (user.email===initialAccessEmail&&user.role==='admin')||(config.allowsInvitedUser(user)&&!!user.invitation_sent_at&&!user.must_change)
  );
  config.invitationSendingEnabled=teamInvitations;
 }
 if(capabilities.calendar||capabilities.mailOAuth||capabilities.youtube)for(const key of ['googleId','googleSecret','googleEmail'])if(!config[key])throw refusal('GOOGLE_CONFIGURATION_REQUIRED');
 if(capabilities.mailDelivery&&(!capabilities.mailOAuth||!env.MAIL_SENDER_EMAIL))throw refusal('APPROVED_MAIL_SENDER_AND_OAUTH_REQUIRED');
 if(capabilities.productWeb)config.merchandisingSearch=createWebProductSearch({readKey:async()=>env.OPENAI_API_KEY||'',fetchImpl:analysisFetch,...(adapters.readProductPage?{readPage:adapters.readProductPage}:{})});
 return config;
}
export async function checkProductionPrerequisites(db,initialAccessEmail,{menuOnly=false}={}){
 const c=await db.connect();try{
  await c.query('BEGIN READ ONLY');
  const context=(await c.query("SELECT current_database() AS name,(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls,current_setting('cluster_name') AS cluster")).rows[0];
  const synthetic=db.options?.host==='127.0.0.1'&&context.cluster==='portailplus-grouped-synthetic';
  if(!context.tls||context.name!=='portailplus_7495'&&!synthetic)throw refusal('SCALINGO_DATABASE_TLS_REQUIRED');
  if(menuOnly){
   await c.query('SELECT id,user_id,csrf,expires_at FROM sessions LIMIT 0');
   await c.query('SELECT key,count,until_at FROM login_attempts LIMIT 0');
  }else{
   const columns=(await c.query("SELECT table_name,column_name FROM information_schema.columns WHERE table_schema='public'")).rows;
   const required=['calendar_tasks.source_message_id','team_messages.reminder_kind','team_messages.automation_text','hr_documents.training_date','hr_documents.training_kind','hr_documents.training_title','temperature_comments.assessment','temperature_comments.validation','quality_errors.correction_note_history','training_documents.removed_at','message_automations.revision','message_automation_runs.occurrence','message_automation_changes.action','training_attestation_imports.proposal','training_attestation_reads.requested_at','merchandising_promotions.prices','merchandising_promotions.stocks','merchandising_promotion_documents.file_content','scalingo_employee_deletion_audit.deleted_user_id'];
   const missing=required.filter(k=>!columns.some(r=>r.table_name+'.'+r.column_name===k));if(missing.length)throw Object.assign(refusal('ADDITIVE_SCHEMA_REVIEW_REQUIRED'),{missing});
   const index=(await c.query("SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='calendar_tasks'")).rows;if(!index.some(r=>/UNIQUE/.test(r.indexdef)&&/user_id, source_message_id/.test(r.indexdef)&&/IS NOT NULL/.test(r.indexdef)))throw refusal('MESSAGE_TASK_UNIQUE_INDEX_REQUIRED');
  }
  const admins=(await c.query("SELECT id,email,role,active,must_change FROM users WHERE role='admin' AND active=TRUE AND must_change=FALSE")).rows;
  if(!admins.some(u=>u.email&&u.email!=='admin-test@portailplus.invalid'))throw refusal('PERSONAL_READY_ADMINISTRATOR_REQUIRED');
  if(initialAccessEmail&&!admins.some(u=>u.email===initialAccessEmail))throw refusal('INITIAL_ACCESS_ADMINISTRATOR_REQUIRED');
  return {ready:true,personalAdministrators:admins.filter(u=>u.email!=='admin-test@portailplus.invalid').length,dataWrites:0,jobsStarted:0};
 }finally{await c.query('ROLLBACK');c.release();}
}
const isTrainingAttestationWrite=req=>req.method==='POST'&&(req.path==='/api/quality/training/imports/analyze'||/^\/api\/quality\/training\/imports\/[a-f0-9-]{36}\/confirm$/i.test(req.path));
export async function createScalingoProductionApp(db,env,adapters={}){
 const config=productionConfig(env,adapters);await checkProductionPrerequisites(db,config.initialAccessEmail,{menuOnly:config.menuOnly});config.dummyHash=await hashPassword(token());
 const {app,mailer,sync,connectionHealth}=createApp(db,config),gate=express();gate.disable('x-powered-by');
 registerScalingoWwwRedirect(gate);
 gate.use((req,res,next)=>{
  if(env.SCALINGO_MAINTENANCE_MODE==='true'&&req.path!=='/health')return res.status(503).set('Retry-After','300').json({error:'Portail temporairement en maintenance.'});
  if(config.menuOnly){
   const path=req.path.toLowerCase().replace(/\/$/,'');
   const request=req.method+' '+path;
   const sessionRoute=['GET /api/chuck/summary','HEAD /api/chuck/summary','POST /api/chuck/question','PUT /api/chuck/planning-settings','GET /api/me','HEAD /api/me','POST /api/login','POST /api/logout','GET /api/quick-links','HEAD /api/quick-links','PUT /api/quick-links'].includes(request);
   const collaborationRead=['GET','HEAD'].includes(req.method)&&(
    path==='/api/schedule/today'||
    /^\/api\/(?:collaborateurs\/celebrations|contacts|challenges(?:\/options|\/[1-9]\d*\/logo)?|hr\/(?:documents(?:\/[1-9]\d*\/file)?|signatures)|publications(?:\/[^/]+)?)$/.test(path)||
    /^\/api\/contacts\/[1-9]\d*\/documents(?:\/[1-9]\d*\/file)?$/.test(path)
   );
   const publicationReadMarker=req.method==='POST'&&/^\/api\/publications\/[^/]+\/read$/.test(path);
   const pageOrAsset=['GET','HEAD'].includes(req.method)&&!/^\/(?:api|auth)(?:\/|$)/.test(path);
   const calendarCallback=request==='GET /auth/google/callback'&&!/^(?:mail_|youtube_)/.test(String(req.query.state||''));
   const calendarConnection=config.capabilities.calendar&&(['POST /api/google/verify-calendar','POST /api/google/connect'].includes(request)||calendarCallback);
   const personalAgenda=config.capabilities.calendar&&(['GET /api/calendar','HEAD /api/calendar','GET /api/calendar/task-recipients','POST /api/calendar/tasks','POST /api/calendar/reminders'].includes(request)||(req.method==='PATCH'&&/^\/api\/calendar\/tasks\/[1-9]\d*\/completion$/.test(path)));
   const merchandisingReview=['GET','HEAD'].includes(req.method)&&['/api/review/merchandising/zones','/api/review/merchandising/plan','/api/review/merchandising/template.xlsx'].includes(path);
   const merchPath=path.slice('/api/merchandising'.length);
   const merchandisingRoute=(path==='/api/merchandising'||path.startsWith('/api/merchandising/'))&&(
    (['GET','HEAD'].includes(req.method)&&/^(?:|\/(?:plan|export\.xlsx|impact(?:\/products\/\d{13}(?:\/(?:name|photo))?)?|documents(?:\/[1-9]\d*\/file)?|promotions(?:\/[1-9]\d*\/documents(?:\/[1-9]\d*\/file)?)?))$/.test(merchPath))||
    (req.method==='POST'&&/^\/(?:promotions(?:\/[1-9]\d*\/documents)?|documents\/import)$/.test(merchPath))||
    (req.method==='PUT'&&/^\/(?:[1-9]\d*(?:\/months\/20\d{2}-(?:0[1-9]|1[0-2])\/validation)?|impact(?:\/products\/\d{13}\/name)?|documents\/[1-9]\d*|promotions\/[1-9]\d*(?:\/assignment)?)$/.test(merchPath))||
    (req.method==='DELETE'&&/^\/(?:[1-9]\d*\/months\/20\d{2}-(?:0[1-9]|1[0-2])|documents\/[1-9]\d*|promotions\/[1-9]\d*(?:\/documents\/[1-9]\d*)?)$/.test(merchPath))
   );
   const merchPublications='/api/publications/'+encodeURIComponent("Outils d'aide au merchandising").toLowerCase();
   const merchandisingPublications=(['GET','HEAD'].includes(req.method)&&path===merchPublications)||(req.method==='POST'&&path===merchPublications+'/read');
   const invitationRoute=config.invitationSendingEnabled&&['POST /api/invitations/check','POST /api/invitations/accept'].includes(request);
   const invitationMailRoute=config.capabilities.mailOAuth&&(
    ['GET /api/mail/status','HEAD /api/mail/status','GET /api/integrations/google-health','POST /api/mail/connect','POST /api/mail/disconnect'].includes(request)||
    (request==='GET /auth/google/callback'&&String(req.query.state||'').startsWith('mail_'))
   );
   const newsRead=['GET','HEAD'].includes(req.method)&&/^\/api\/news(?:\/(?:recipients|sent|threads\/[1-9]\d*|[1-9]\d*\/attachment))?$/.test(path);
   const newsAutomations=['GET /api/news/automations','HEAD /api/news/automations','POST /api/news/automations','POST /api/news/automations/preview'].includes(request)||
    (['PUT','DELETE'].includes(req.method)&&/^\/api\/news\/automations\/(?:builtin-[a-z-]+|custom-[0-9a-f-]{36})$/.test(path));
   const qualityRead=['GET','HEAD'].includes(req.method)&&(
    /^\/api\/quality\/(?:errors(?:\/export\.xlsx)?|prescriber-calls|temperatures(?:\/(?:[a-z0-9._~-]|%[0-9a-f]{2})+)?|tiers-payant|training|services(?:\/[1-9]\d*\/icon)?)$/.test(path)||
    /^\/api\/procedures(?:\/[1-9]\d*\/file)?$/.test(path)
   );
   const qualityServiceWrite=request==='POST /api/quality/services'||
    (['PUT','DELETE'].includes(req.method)&&/^\/api\/quality\/services\/[1-9]\d*$/.test(path))||
    (['POST','DELETE'].includes(req.method)&&/^\/api\/quality\/services\/[1-9]\d*\/icon$/.test(path))||
    (req.method==='PUT'&&/^\/api\/quality\/services\/[1-9]\d*\/evaluation$/.test(path));
   const qualityPublications='/api/publications/'+encodeURIComponent("Outils d'aide à la démarche qualité").toLowerCase();
   const qualityPublicationRoute=(['GET','HEAD'].includes(req.method)&&path===qualityPublications)||(req.method==='POST'&&path===qualityPublications+'/read');
   const referenceDocuments=(['GET','HEAD'].includes(req.method)&&/^\/api\/training\/documents(?:\/[1-9]\d*\/(?:file|print))?$/.test(path))||
    request==='POST /api/training/documents/import'||
    (['PUT','DELETE'].includes(req.method)&&/^\/api\/training\/documents\/[1-9]\d*$/.test(path));
   const newsWrite=request==='POST /api/news'||(['PATCH','DELETE'].includes(req.method)&&/^\/api\/news\/[1-9]\d*$/.test(path));
   const economicIndicators=['GET /api/economic-indicators','HEAD /api/economic-indicators','PUT /api/economic-indicators','DELETE /api/economic-indicators','POST /api/economic-indicators/preview'].includes(request);
   const laboratoryRead=['GET','HEAD'].includes(req.method)&&/^\/api\/laboratories(?:\/(?:responsibles|[1-9]\d*\/(?:logo|documents(?:\/[1-9]\d*\/file)?)))?$/.test(path);
   const laboratoryWrite=['POST /api/laboratories','POST /api/laboratories/import'].includes(request)||
    (['PUT','DELETE'].includes(req.method)&&/^\/api\/laboratories\/[1-9]\d*$/.test(path))||
    (['POST','DELETE'].includes(req.method)&&/^\/api\/laboratories\/[1-9]\d*\/logo$/.test(path));
   const musicRoute=['GET /api/music','HEAD /api/music','POST /api/music/proposals','POST /api/music/import','POST /api/music/export.csv','POST /api/music/delete-selected'].includes(request)||(req.method==='POST'&&/^\/api\/music\/proposals\/[1-9]\d*\/approve$/.test(path));
   if(!isTrainingAttestationWrite(req)&&!musicRoute&&!laboratoryRead&&!laboratoryWrite&&!economicIndicators&&!newsRead&&!newsWrite&&!newsAutomations&&!referenceDocuments&&!qualityRead&&!qualityServiceWrite&&!(request==='POST /api/quality/temperatures/import'||(req.method==='POST'&&/^\/api\/quality\/temperatures\/(?:[a-z0-9._~-]|%[0-9a-f]{2})+\/comments$/.test(path))||(req.method==='PUT'&&/^\/api\/quality\/temperatures\/(?:[a-z0-9._~-]|%[0-9a-f]{2})+(?:\/comments\/[1-9]\d*)?$/.test(path)))&&!(req.method==='PUT'&&/^\/api\/quality\/errors\/[1-9]\d*(?:\/(?:notification|correction-note))?$/.test(path))&&request!=='POST /api/quality/errors/import-render'&&!qualityPublicationRoute&&!invitationRoute&&!invitationMailRoute&&!sessionRoute&&!collaborationRead&&!publicationReadMarker&&!pageOrAsset&&!calendarConnection&&!personalAgenda&&!merchandisingReview&&!merchandisingRoute&&!merchandisingPublications&&!scalingoOrderExcelRoute(req)&&!freshDirectoryRoute(req))return res.status(503).json({error:'Seul le menu principal est disponible pour le moment.'});
  }
  if(req.path.startsWith('/staging-')||req.path.startsWith('/api/staging-')||req.path==='/api/collaborateurs/import')return res.status(403).json({error:'Outil de préparation indisponible en production.'});
  const p=req.path,cap=config.capabilities;
  const denied=(p==='/auth/google/callback'?(String(req.query.state||'').startsWith('mail_')?!cap.mailOAuth:String(req.query.state||'').startsWith('youtube_')?!cap.youtube:!cap.calendar):/^\/api\/google\/(?!status$)/.test(p)?!cap.calendar:/^\/api\/mail\/(connect|disconnect)$/.test(p)?!cap.mailOAuth:/^\/api\/youtube/.test(p)?!cap.youtube:/^\/api\/youtrust/.test(p)||/^\/api\/hr\/(?:documents\/[^/]+\/signatures|signatures\/[^/]+\/(?:refresh|file))$/.test(p)?!cap.signatures:/^\/api\/challenges\/[^/]+\/reports\/[^/]+\/send$/.test(p)||/^\/api\/laboratories\/[^/]+\/email$/.test(p)?!cap.mailDelivery:false);
  if(denied)return res.status(409).json({error:'Service externe non autorisé sur Scalingo.',code:'EXTERNAL_SERVICE_NOT_APPROVED'});
  next();
 });
 gate.get('/api/google/status',(req,res,next)=>{const json=res.json;res.json=function(data){return json.call(this,{...data,configured:config.capabilities.calendar&&data.configured,calendarEnabled:config.capabilities.calendar,environment:'scalingo'});};app(req,res,next);});
 gate.get('/api/mail/status',(req,res,next)=>{const json=res.json;res.json=function(data){return json.call(this,{...data,configured:config.capabilities.mailOAuth&&data.configured,deliveryEnabled:config.invitationSendingEnabled});};app(req,res,next);});
 registerScalingoTrevouxEntry(gate,app);registerScalingoRetiredCalculations(gate);
 if(config.menuOnly){
  const admin=scalingoAdminAuth(db,config.allowsPortalUser);
  gate.get('/api/review/merchandising/zones',admin,(req,res)=>{
   const counters={};
   const zones=zonePositions.map(([x,y],index)=>{
    const id=index+1,category=promotionCategory(id);
    const number=counters[category]=(counters[category]||0)+1;
    const offsetX=category==='BS'?((number%2)?-5:5):0;
    const offsetY=category==='BS'&&number<=2?-4:id===24?4:0;
    return {id,category,code:category==='EV'?'EV':category+number,x:x+offsetX,y:y+offsetY,consignes:zoneGuidelines(id)||''};
   });
   res.set('Cache-Control','private, no-store').json(zones);
  });
  gate.get('/api/review/merchandising/plan',admin,async(req,res)=>{
   const plan=await readFile(new URL('../merchandising-plan.b64',import.meta.url),'utf8');
   res.set('Cache-Control','private, no-store').type('jpeg').send(Buffer.from(plan,'base64'));
  });
  gate.get('/api/review/merchandising/template.xlsx',admin,(req,res)=>{
   const month=req.query.month;
   if(typeof month!=='string'||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))return res.status(400).json({error:'Choisissez un mois valide.'});
   res.set('Cache-Control','private, no-store').attachment('merchandising-'+month+'.xlsx').send(exportMerchandising([],month));
  });
 }
 if(config.menuOnly){
  const admin=scalingoAdminAuth(db,config.allowsPortalUser);
  gate.use((req,res,next)=>{
   if(!freshDirectoryRoute(req)||isPersonalLeaveRoute(req))return next();
   if(['GET','HEAD'].includes(req.method)&&['/api/users','/api/schedule','/api/schedule-posts','/api/collaborateurs/me/payroll'].includes(req.path))return next();
   return admin(req,res,async error=>{
    if(error)return next(error);
    res.set('Cache-Control','private, no-store');
    const record=req.path.match(/^\/api\/users\/([1-9]\d*)(?:\/|$)/i);
    if(record){
     try{
      const id=Number(record[1]);
      if(!Number.isSafeInteger(id)||id>2147483647)return res.status(404).json({error:'Fiche introuvable.'});
      const ownProfile=id===req.cleanupAdmin.id&&(req.path.endsWith('/details')||req.method==='PUT');
      if(ownProfile)return app(req,res,next);
      const mayRetireTest=req.method==='DELETE'&&id!==req.cleanupAdmin.id;
      const mayManageSarah=/^\/api\/users\/\d+\/(details|invitation-preview|invitation|restore)$/.test(req.path)||['PUT','DELETE'].includes(req.method);
      const found=await db.query(`SELECT id FROM users WHERE id=$1 AND (directory_key LIKE 'scalingo-new-directory:%' OR ($2 AND email='admin-test@portailplus.invalid' AND role='admin') OR ($3 AND (${sarahDirectoryIdentity})))`,[id,mayRetireTest,mayManageSarah]);
      if(!found.rows.length)return res.status(404).json({error:'Fiche introuvable dans le nouvel annuaire.'});
     }catch(error){return next(error);}
    }
    return app(req,res,next);
   });
  });
 }
 const universeBoundary=scalingoUniverseBoundary(db,config.allowsPortalUser);
 // Personal attestation uploads retain their own authenticated owner/admin ACL,
 // rather than requiring administrative edit rights on the whole Quality module.
 // Personal tasks retain the user's own Agenda consultation rights.
 gate.use((req,res,next)=>{
  if(req.method==='POST'&&['/api/calendar/tasks','/api/calendar/reminders'].includes(req.path))return app(req,res,next);
  if(req.method==='PATCH'&&/^\/api\/calendar\/tasks\/[1-9]\d*\/completion$/.test(req.path))return app(req,res,next);
  if(config.menuOnly&&req.method==='POST'&&req.path==='/api/music/proposals')return app(req,res,next);
  next();
 });
 gate.use((req,res,next)=>isTrainingAttestationWrite(req)?next():universeBoundary(req,res,next));
 registerScalingoAccountManagement(gate,app);
 registerScalingoEmployeeRecords({gate,db,adminAuth:scalingoAdminAuth(db,config.allowsPortalUser),origin:config.origin,secret:config.secret,isAllowedOrigin:o=>scalingoAllowedOrigins.includes(o),accountManagement:true});
 gate.use(app);gate.use((e,req,res,next)=>res.status(e.status||500).json({error:e.status?e.message:'Opération Scalingo impossible.',...(e.code?{code:e.code}:{})}));
 return {app:gate,config,mailer,sync,connectionHealth,jobsStarted:0};
}
