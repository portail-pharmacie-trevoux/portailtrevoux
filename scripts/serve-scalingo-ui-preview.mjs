// Restricted staging UI entrypoint. Not enabled by the production start command.
// Explicit opt-in only after a security review; Render's server.mjs is unchanged.
import express from 'express';
import {inventoryHomepage,registerScalingoAccountInventory} from './scalingo-account-inventory.mjs';
import {registerScalingoAccountManagement} from './scalingo-accounts-preview.mjs';
import {registerScalingoAccountCreation,registerScalingoPasswordChange} from './scalingo-account-creation.mjs';
import {registerScalingoWwwRedirect} from './scalingo-www-redirect.mjs';
import {diagnosticHomepage,registerScalingoPersonalAdminDiagnostic} from './scalingo-personal-admin-diagnostic.mjs';
import {scalingoAllowedOrigins,isScalingoOrigin} from './scalingo-origins-preview.mjs';
import {registerScalingoTrevouxEntry} from './scalingo-trevoux-entry-preview.mjs';
import {registerScalingoOrderMFA} from './scalingo-order-mfa-preview.mjs';
import {scalingoHomepage,registerScalingoRetiredCalculations} from './scalingo-retired-calculations-preview.mjs';
import {registerScalingoChallengeDeletionGateway} from './scalingo-challenge-deletion-preview.mjs';
import {registerScalingoCalendarReminders} from './scalingo-calendar-reminders-preview.mjs';
import {scalingoGoogleCalendarConfig,registerScalingoGoogleCalendar} from './scalingo-google-calendar-preview.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const execFileAsync=promisify(execFile);
import pg from 'pg';
import {createApp} from '../server.mjs';
import {hashPassword,token} from '../security.mjs';
import {validateTemplateDay} from '../schedule-templates.mjs';
import {registerScalingoEmployeeImport,isScalingoEmployeeScan,createScalingoEmployeeImportFetch} from './scalingo-employee-import-preview.mjs';
import {registerScalingoRegistrationForm,verifyScalingoRegistrationFormAsset} from './scalingo-registration-form-preview.mjs';
import {ensureScalingoEmployeeDeletionAudit} from './scalingo-employee-deletion.mjs';
import {registerScalingoEmployeeRecords} from './scalingo-employee-records-preview.mjs';
import {registerScalingoRights,scalingoUniverseBoundary,scalingoTestAdminAuth,scalingoAdminAuth} from './scalingo-universal-rights.mjs';
import {registerScalingoTemperaturePreview,isTemperatureImport,isScalingoTemperatureRoute} from './scalingo-temperature-preview.mjs';
import {isScalingoQualityErrorRoute} from './scalingo-quality-errors-preview.mjs';
import {isScalingoTrainingImport,registerScalingoTrainingDocuments} from './scalingo-training-documents-preview.mjs';
import {ensureScalingoTrainingDocumentsSchema} from './ensure-scalingo-training-documents-schema.mjs';
import {ensureScalingoSentMessageSchema} from './ensure-scalingo-sent-message-schema.mjs';
import {ensureScalingoColdChainSchema} from './ensure-scalingo-cold-chain-schema.mjs';
import {registerScalingoMusic,isScalingoMusicImport} from './scalingo-music-preview.mjs';
import {registerScalingoSchedulePublication} from './scalingo-schedule-publication-preview.mjs';
import {registerScalingoNewsThreads} from './scalingo-news-threads-preview.mjs';
import {isScalingoLaboratoryUpload,registerScalingoLaboratories} from './scalingo-laboratories-preview.mjs';
import {isScalingoPromotionDocumentImport,registerScalingoPromotionDocuments} from './scalingo-promotion-documents-preview.mjs';
import {isScalingoHRImport,registerScalingoHRDocuments} from './scalingo-hr-documents-preview.mjs';
import {isScalingoProcedureImport,registerScalingoProcedures} from './scalingo-procedures-preview.mjs';
import {registerScalingoTiersPayantImport} from './scalingo-tiers-payant-preview.mjs';
import {ensureScalingoTemperatureSchema} from './ensure-scalingo-temperature-schema.mjs';
import {ensureScalingoQualityFollowupSchema} from './ensure-scalingo-quality-followup-schema.mjs';
import {previewMaintenanceConfig,startPreviewMaintenance} from './scalingo-preview-maintenance.mjs';

const env=process.env;
const maintenance=previewMaintenanceConfig(env);
if(maintenance){
 const server=startPreviewMaintenance(maintenance);
 process.once('SIGTERM',()=>server.close());
}else{
const origin='https://portailplus-hds.osc-fr1.scalingo.io';
if(env.SCALINGO_PREVIEW_SAFE_MODE!=='true'||env.SCALINGO_PREVIEW_UI_ENABLED!=='true')throw Error('Explicit safe UI preview opt-in required');
if(env.SCALINGO_REQUIRE_DB_TLS!=='true'||env.SCALINGO_ENABLE_BUSINESS_STARTUP==='true'||env.SCALINGO_ENABLE_SCHEDULED_JOBS==='true')throw Error('Unsafe staging configuration');
if(env.APP_URL!==origin||!env.APP_SECRET||env.APP_SECRET.length<32||!env.DATABASE_URL)throw Error('Staging URL, secret or DB missing');
const googleCalendar=scalingoGoogleCalendarConfig(env);
console.log('SCALINGO_GOOGLE_CALENDAR_CONFIG '+JSON.stringify({enabled:googleCalendar.enabled,configured:!!(googleCalendar.googleId&&googleCalendar.googleSecret&&googleCalendar.googleEmail)}));
const blockedIntegrations=['MAIL_SENDER_EMAIL','YOUTRUST_API_KEY','OPENAI_API_KEY','SERPAPI_KEY','ADMIN_PASSWORD','PROCEDURES_IMPORT_JSON','PROCEDURE_FILES_IMPORT_JSON','LABORATORIES_IMPORT_JSON','LABORATORY_LOGOS_IMPORT_JSON'];
if(blockedIntegrations.some(name=>env[name]))throw Error('External integration configured; staging preview refused');
const url=new URL(env.DATABASE_URL);
for(const key of ['sslmode','sslcert','sslkey','sslrootcert'])url.searchParams.delete(key);
const db=new pg.Pool({connectionString:url.toString(),ssl:{rejectUnauthorized:true},max:3});
try{
 const result=await db.query("SELECT current_database() AS name,(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls");
 if(result.rows[0]?.name!=='portailplus_7495'||result.rows[0]?.tls!==true)throw Error('Unexpected database or insecure connection');
 // Staging accounts may now be imported from Render; never recreate demo identities.
 const demoEmails=['adjoint.demo@portailplus.invalid','preparateur.demo@portailplus.invalid','preparatrice.demo@portailplus.invalid','apprenti.demo@portailplus.invalid','rayonniste.demo@portailplus.invalid'];
 const users=await db.query('SELECT email,role,active,must_change FROM users');
 const admin=users.rows.filter(u=>u.role==='admin'&&u.active===true&&!u.must_change);
 if(!admin.length)throw Error('An active ready administrator is required; no account is created');
 // The former demo-only roster and template seed have been permanently disabled.
 // Real collaborators remain unable to authenticate until separately configured.
 // Preview bypasses initialize(): prepare the additive schema used by its routes
 // before accepting HTTP requests. Never seed, purge or recreate business data.
 await db.query('ALTER TABLE team_messages ADD COLUMN IF NOT EXISTS title TEXT CHECK (title IS NULL OR char_length(title)<=120)');
 await ensureScalingoSentMessageSchema(db);
 await ensureScalingoColdChainSchema(db);
 const temperatureSchema=await ensureScalingoTemperatureSchema(db);
 console.log('Scalingo temperature schema ready; columns added: '+temperatureSchema.added.join(','));
 const qualitySchema=await ensureScalingoQualityFollowupSchema(db);
 console.log('Scalingo quality followup schema ready; columns added: '+qualitySchema.added.join(','));
 const trainingSchema=await ensureScalingoTrainingDocumentsSchema(db);
 console.log('Scalingo reference documents schema ready; columns added: '+trainingSchema.added.join(','));
 await ensureScalingoEmployeeDeletionAudit(db);
 const registrationPDF=await verifyScalingoRegistrationFormAsset();
 console.log('Scalingo employee registration PDF verified: '+JSON.stringify(registrationPDF));
 const {app}=createApp(db,{origin,allowedOrigins:scalingoAllowedOrigins,secret:env.APP_SECRET,homepageHTML:inventoryHomepage(diagnosticHomepage(scalingoHomepage())),scalingoChallengeDeletion:true,procedureAdminManagement:true,employeeAccountsReadOnly:true,scalingoEmployeeLifecycle:true,scalingoAccountCreation:true,scalingoAccountManagement:true,invitationSendingEnabled:false,employeeImportConsentRequired:true,employeeImportFetch:createScalingoEmployeeImportFetch(),dummyHash:await hashPassword(token()),mailEmail:'',googleId:googleCalendar.googleId,googleSecret:googleCalendar.googleSecret,googleEmail:googleCalendar.googleEmail,youtrustClient:{},mailFetch:async()=>{throw Error('Mail disabled');},employeeScanFetch:async()=>{throw Error('External calls disabled');}});
 const gate=express();
 gate.disable('x-powered-by');
 registerScalingoWwwRedirect(gate);
 // Trévoux staging entry point keeps the same security middleware as root.
 registerScalingoTrevouxEntry(gate,app);
 registerScalingoRetiredCalculations(gate);
 registerScalingoTemperaturePreview(gate,{db,origin,isAllowedOrigin:isScalingoOrigin});
 const smallJson=express.json({limit:'64kb'});
 const contactsExcelJson=express.json({limit:'2mb'});
 const isContactDocumentUpload=req=>req.method==='POST'&&/^\/api\/contacts\/[1-9]\d*\/documents$/.test(req.path);
 gate.use((req,res,next)=>(isTemperatureImport(req)||isScalingoProcedureImport(req)||isScalingoHRImport(req)||isScalingoTrainingImport(req)||isScalingoEmployeeScan(req)||isScalingoPromotionDocumentImport(req)||isScalingoLaboratoryUpload(req)||isScalingoMusicImport(req)||isContactDocumentUpload(req))?next():(req.path==='/api/contacts/parse-xlsx'&&req.method==='POST'?contactsExcelJson(req,res,next):smallJson(req,res,next)));
 // One-time cleanup control: restricted to the exact staging admin and origin.
 // The purge subprocess independently checks the database, account roster and TLS.
 const cleanupAuth=scalingoTestAdminAuth(db);
 registerScalingoPersonalAdminDiagnostic({gate,db,adminAuth:cleanupAuth,env});
 registerScalingoAccountInventory({gate,db,adminAuth:cleanupAuth,env});
 gate.get('/staging-demo-cleanup',cleanupAuth,(req,res)=>{
   res.set('Cache-Control','no-store').type('html').send(`<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Nettoyage Scalingo</title><body style="font:16px system-ui;max-width:680px;margin:4rem auto;padding:1rem"><h1>Nettoyage des cinq comptes fictifs</h1><p>Environnement : Scalingo uniquement. Administrateur TEST conservé. Sauvegarde préalable obligatoire.</p><p>Effectuez d'abord la simulation, puis la purge après vérification.</p><form method="post" action="/api/staging-demo-cleanup"><input type="hidden" name="csrf" value="${req.cleanupAdmin.csrf}"><button name="mode" value="check" formnovalidate>1. Vérifier sans supprimer</button><hr><label><input type="checkbox" name="backup" value="confirmed" required> Je confirme que la sauvegarde manuelle Scalingo est réussie.</label><p><label>Saisir SUPPRIMER LES CINQ COMPTES : <input name="confirmation" autocomplete="off"></label></p><button name="mode" value="execute">2. Supprimer définitivement</button></form></body></html>`);
 });
 gate.post('/api/staging-demo-cleanup',express.urlencoded({extended:false,limit:'2kb'}),cleanupAuth,async(req,res)=>{
   if(!isScalingoOrigin(req.get('origin'))||req.body.csrf!==req.cleanupAdmin.csrf)return res.status(403).send('Origine ou session invalide.');
   const execute=req.body.mode==='execute';
   if(!execute&&req.body.mode!=='check')return res.status(400).send('Mode inconnu.');
   if(execute&&(req.body.backup!=='confirmed'||req.body.confirmation!=='SUPPRIMER LES CINQ COMPTES'))return res.status(400).send('Confirmation incomplète.');
   try{
     const args=['scripts/purge-scalingo-demo-users.mjs',...(execute?['--execute']:[])];
     const result=await execFileAsync(process.execPath,args,{cwd:process.cwd(),env:process.env,timeout:30000,maxBuffer:100000});
     res.set('Cache-Control','no-store').type('text/plain').send(result.stdout+'\\n'+result.stderr);
   }catch(e){res.status(409).type('text/plain').send('Opération refusée ou annulée : '+(e.stdout||'')+' '+(e.stderr||e.message));}
 });
 registerScalingoAccountManagement(gate,app);
 registerScalingoAccountCreation({gate,db,adminAuth:cleanupAuth,secret:env.APP_SECRET});
 registerScalingoPasswordChange(gate,app);
 registerScalingoEmployeeRecords({gate,db,adminAuth:scalingoAdminAuth(db),origin,secret:env.APP_SECRET,isAllowedOrigin:isScalingoOrigin,accountManagement:true});
 registerScalingoRights({gate,db,adminAuth:scalingoAdminAuth(db),origin,env,isAllowedOrigin:isScalingoOrigin});
 gate.use(scalingoUniverseBoundary(db));
 // POST /api/quality/tiers-payant/import: real app auth, CSRF, referent rights and validation.
 registerScalingoTiersPayantImport(gate,app);
 registerScalingoProcedures(gate,app);
 registerScalingoHRDocuments(gate,app);
 registerScalingoTrainingDocuments(gate,app);
 registerScalingoPromotionDocuments(gate,app);
 registerScalingoLaboratories(gate,app);
 registerScalingoNewsThreads(gate,app);
 registerScalingoSchedulePublication(gate,app);
 registerScalingoMusic(gate,app);
 registerScalingoGoogleCalendar(gate,app,googleCalendar);
 registerScalingoCalendarReminders(gate,app);
 registerScalingoOrderMFA(gate,app);
 registerScalingoChallengeDeletionGateway(gate,app);
 registerScalingoRegistrationForm(gate,app);
 registerScalingoEmployeeImport(gate,app);
 gate.use(async(req,res,next)=>{try{
   const api=req.path.startsWith('/api/')||req.path==='/api';
   // Exact import/detail routes only; app-level authentication and CSRF still run.
   if(isScalingoTemperatureRoute(req))return next();
   if(isScalingoQualityErrorRoute(req))return next();
   if((['GET','POST'].includes(req.method)&&req.path==='/api/quality/cold-chain')||(req.method==='POST'&&/^\/api\/quality\/cold-chain\/[1-9]\d*\/transfer$/.test(req.path)))return next();
   const permittedApi=(req.method==='POST'&&['/api/login','/api/logout'].includes(req.path))||(req.method==='GET'&&['/api/me','/api/calendar','/api/google/status','/api/users','/api/schedule','/api/schedule-posts','/api/schedule-templates','/api/leave-requests','/api/publications','/api/news/recipients','/api/news','/api/news/sent','/api/procedures','/api/hr/documents','/api/hr/signatures','/api/laboratories','/api/laboratories/responsibles','/api/quality/services','/api/merchandising','/api/merchandising/plan','/api/merchandising/impact','/api/merchandising/promotions','/api/merchandising/documents','/api/challenges','/api/challenges/options','/api/quality/errors','/api/quality/temperatures','/api/quality/tiers-payant'].includes(req.path));
   // Real roster import: staging-only, exact 16-person Render roster, once, no invitations.
   if(req.method==='POST'&&req.path==='/api/collaborateurs/import'){
     const expected=['Céline|Abeillon','Manel|Abid','Véronique|Baule','Aysenur|BILIR','Meghan|Breton','Maria|Clemente','Alexandra|Clergeat','Bénédicte|Durand Fontanel','Alice|Gosselin','Noémy|Huchard','Julie|Mehu','Sandrine|Montabert','Lucile|Preteux','Elena|Rodriguez','Rémy|Steinbach','Jean Michel|WATTEAU'];
     const people=req.body?.people;
     if(!Array.isArray(people)||people.length!==16||!people.every(p=>p&&typeof p.firstName==='string'&&typeof p.lastName==='string'&&p.active===true)||JSON.stringify(people.map(p=>p.firstName.trim()+'|'+p.lastName.trim()).sort())!==JSON.stringify(expected.sort()))return res.status(403).json({error:'Import réservé aux 16 collaborateurs réels prévus.'});
     const existing=(await db.query("SELECT COUNT(*)::int AS n FROM users WHERE role<>'admin'")).rows[0].n;
     if(existing!==0)return res.status(409).json({error:'Import initial interdit : collaborateurs déjà présents dans Scalingo.'});
     return next();
   }
   if(req.method==='GET'&&/^\/api\/schedule-templates\/\d+$/.test(req.path))return next();
   if(req.method==='GET'&&/^\/api\/leave-requests\/\d+\/preview$/.test(req.path))return next();
   if(req.method==='POST'&&/^\/api\/leave-requests\/\d+\/review$/.test(req.path)){
     const id=Number(req.path.split('/')[3]);
     const row=(await db.query("SELECT l.id,u.email,l.start_date::text AS start_date,l.end_date::text AS end_date,l.comment FROM leave_requests l JOIN users u ON u.id=l.user_id WHERE l.id=$1",[id])).rows[0];
     if(!row||!demoEmails.includes(row.email)||row.start_date!=='2026-11-05'||row.end_date!=='2026-11-05'||!row.comment.includes('DEMANDE FICTIVE'))return res.status(403).json({error:'Validation réservée à la demande de congé fictive.'});
     return next();
   }
   // Staging-only: permit cancellation of the single approved fictional leave.
   if(req.method==='POST'&&/^\/api\/leave-requests\/\d+\/cancel-approved$/.test(req.path)){
     const id=Number(req.path.split('/')[3]);
     const row=(await db.query("SELECT l.id,l.status,u.email,l.start_date::text AS start_date,l.end_date::text AS end_date,l.comment FROM leave_requests l JOIN users u ON u.id=l.user_id WHERE l.id=$1",[id])).rows[0];
     if(!row||row.status!=='approved'||!demoEmails.includes(row.email)||row.start_date!=='2026-11-05'||row.end_date!=='2026-11-05'||!row.comment.includes('DEMANDE FICTIVE'))return res.status(403).json({error:'Annulation réservée au congé fictif validé.'});
     return next();
   }
   // Profile and permission-only PUTs are handled above; account operations stay blocked.
   if(req.method==='GET'&&['/api/music','/api/contacts','/api/training/documents'].includes(req.path))return next();
   // Admin-only contact document uploads retain the 15 MB app parser and 10 MB file validation.
   if(isContactDocumentUpload(req))return next();
   // Contact document listing and file downloads use the existing universe-view guard.
   if(req.method==='GET'&&/^\/api\/contacts\/[1-9]\d*\/documents(?:\/[1-9]\d*\/file)?$/.test(req.path))return next();
   // Contact document removal remains protected by the app's admin and CSRF guards.
   if(req.method==='DELETE'&&/^\/api\/contacts\/[1-9]\d*\/documents\/[1-9]\d*$/.test(req.path))return next();
   // Contacts utiles: app middleware enforces admin, session, CSRF and validation.
   if((req.method==='POST'&&['/api/contacts','/api/contacts/import','/api/contacts/parse-xlsx'].includes(req.path))||(req.method==='PUT'&&/^\/api\/contacts\/\d+$/.test(req.path))||(req.method==='DELETE'&&/^\/api\/contacts\/\d+$/.test(req.path))||(req.method==='POST'&&/^\/api\/contacts\/\d+\/restore$/.test(req.path)))return next();
   if(req.method==='GET'&&/^\/api\/(?:hr\/documents|training\/documents)\/\d+\/(?:file|print)$/.test(req.path))return next();
   if(req.method==='POST'&&req.path==='/api/music')return next();
   // Allow administrators to create fictional work posts (e.g. Comptoir) in isolated staging.
   if(req.method==='POST'&&req.path==='/api/schedule-posts')return next();
   // Allow applying only the seeded demonstration template to the isolated 2026-11-02 draft.
   if(req.method==='POST'&&req.path==='/api/schedule/2026-11-02/apply-template'){
     const templateId=req.body?.templateId;
     const template=Number.isSafeInteger(templateId)?(await db.query('SELECT id,name FROM schedule_templates WHERE id=$1',[templateId])).rows[0]:null;
     if(!template||template.name!=='semaine test')return res.status(403).json({error:'Seule la semaine type fictive est autorisée.'});
     return next();
   }
   // Phase 2 schedule: allow editing and clearing a single fictional employee day only.
   // Publishing, copying, locking, templates and real employee management remain blocked.
   if(req.method==='PUT'&&/^\/api\/schedule\/\d{4}-\d{2}-\d{2}\/day$/.test(req.path))return next();
   if(req.method==='POST'&&/^\/api\/schedule\/\d{4}-\d{2}-\d{2}\/clear-day$/.test(req.path))return next();
   // Phase 2 laboratory edit: exact record endpoint only; app auth, CSRF and revision checks apply.
   if(['PUT','DELETE'].includes(req.method)&&/^\/api\/laboratories\/\d+$/.test(req.path))return next();
   // Laboratory creation; attachment and email routes are delegated above.
   if(req.method==='POST'&&req.path==='/api/laboratories')return next();
   // Phase 2 Communication: plain-text demo messages and recipient read/archive only.
   if(req.method==='POST'&&req.path==='/api/news'){
     if(req.body?.attachment||req.body?.replyTo!=null)return res.status(403).json({error:'Pièces jointes et réponses désactivées dans la prévisualisation.'});
     return next();
   }
   if(req.method==='PATCH'&&/^\/api\/news\/\d+$/.test(req.path))return next();
   // Phase 2 challenges: permit only creation and editing of demo challenge records.
   // PDF uploads, report confirmation, emailing and all other writes remain blocked.
   if((req.method==='POST'&&req.path==='/api/challenges')||(req.method==='PUT'&&/^\/api\/challenges\/\d+$/.test(req.path)))return next();
   // Phase 2: promotion records only. App role checks, CSRF, revisions and DB guards remain active.
   if((req.method==='POST'&&req.path==='/api/merchandising/promotions')||(['PUT','DELETE'].includes(req.method)&&/^\/api\/merchandising\/promotions\/\d+$/.test(req.path))||(req.method==='PUT'&&/^\/api\/merchandising\/promotions\/\d+\/assignment$/.test(req.path)))return next();
   // Phase 2 pilot: only local personal demo tasks; existing app auth and CSRF still apply.
   if(['POST','PUT','DELETE'].includes(req.method)&&(/^\/api\/calendar\/tasks$/.test(req.path)&&req.method==='POST'||/^\/api\/calendar\/tasks\/\d+$/.test(req.path)&&['PUT','DELETE'].includes(req.method)))return next();
   if(api&&!permittedApi)return res.status(403).json({error:`Fonction désactivée dans la prévisualisation (${req.method} ${req.path}).`});
   if(!api&&!['GET','HEAD'].includes(req.method))return res.status(403).type('text/plain').send('Action non disponible.');
   next();
 }catch(error){next(error);}});

 gate.use(app);
 gate.use((error,req,res,next)=>res.status(error.status||500).json({error:error.status?error.message:'Opération Scalingo impossible.'}));
 const server=gate.listen(Number(env.PORT)||3000,env.SCALINGO_PREVIEW_BIND_HOST==='127.0.0.1'?'127.0.0.1':'0.0.0.0',()=>console.log('Prévisualisation Portail+ restreinte active.'));
 process.on('SIGTERM',()=>server.close(()=>db.end()));
}catch(err){await db.end();throw err;}
}
