import {readFile} from 'node:fs/promises';
import {parisWall} from './message-automation-model.mjs';
import {emailValid,sameMailAccount} from './invitations.mjs';

// Only public market observations live in this feed. Never send local turnover,
// credentials, collaborator identities or patient data to the source.
export const marketWatchFeed='https://raw.githubusercontent.com/portail-pharmacie-trevoux/portailtrevoux/refs/heads/market-watch-data/public/market-watch-report.json';
const monthPattern=/^20\d{2}-(0[1-9]|1[0-2])$/;
const text=(value,max=1000)=>typeof value==='string'&&value.trim().length>0&&value.length<=max&&!/[\u0000-\u0008\u000e-\u001f]/.test(value);
const safeLink=value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&value.length<=500;}catch{return false;}};
export function validateMarketWatchReport(raw){
 if(!raw||!monthPattern.test(raw.edition||'')||!/^20\d{2}-\d{2}-\d{2}$/.test(raw.asOf||'')||raw.asOf.slice(0,7)!==raw.edition||!Number.isFinite(Date.parse(raw.asOf))||new Date(raw.asOf).toISOString().slice(0,10)!==raw.asOf)throw Error('Édition de veille invalide.');
 const categories={};
 for(const rate of ['550','2000']){
  const c=raw.categories?.[rate];
  if(!c||!text(c.title,100)||!text(c.context,1500)||!Array.isArray(c.items)||c.items.length<1||c.items.length>10||!Array.isArray(c.sources)||c.sources.length<1||c.sources.length>15)throw Error('Catégorie de veille invalide.');
  const sources=c.sources.map(s=>{if(!s||!text(s.id,80)||!text(s.label,240)||!safeLink(s.url))throw Error('Source de veille invalide.');return {id:s.id,label:s.label,url:s.url};});
  const ids=new Set(sources.map(s=>s.id));if(ids.size!==sources.length)throw Error('Sources de veille dupliquées.');
  const items=c.items.map(i=>{if(!i||!text(i.brand,160)||!text(i.priority,180)||!text(i.signal,1200)||!text(i.action,1200)||!text(i.type,160)||!Array.isArray(i.sources)||!i.sources.length||i.sources.length>5||!i.sources.every(s=>ids.has(s)))throw Error('Recommandation non sourcée.');return {brand:i.brand,priority:i.priority,signal:i.signal,action:i.action,type:i.type,sources:[...new Set(i.sources)]};});
  categories[rate]={title:c.title,context:c.context,items,sources};
 }
 return {edition:raw.edition,asOf:raw.asOf,categories};
}
export function createMarketWatchReader({fetchImpl=fetch,localReader=()=>readFile(new URL('./public/market-watch-report.json',import.meta.url),'utf8'),now=()=>new Date()}={}){
 let cache=null,pending=null;
 return async function read(){
  const clock=now(),today=parisWall(clock).slice(0,10);
  if(cache&&clock.getTime()-cache.checkedAt<20*60*1000)return cache.report;
  if(pending)return pending;
  pending=(async()=>{
   const local=validateMarketWatchReport(JSON.parse(await localReader()));
   let report=local.asOf<=today?local:null;
   try{
    const response=await fetchImpl(marketWatchFeed,{method:'GET',redirect:'error',signal:AbortSignal.timeout(7000),headers:{Accept:'application/json'}});
    if(response.ok){
     const body=await response.text();if(body.length>100000)throw Error('Veille trop volumineuse.');
     const remote=validateMarketWatchReport(JSON.parse(body));
     if(remote.asOf<=today&&(!report||remote.asOf>=report.asOf))report=remote;
    }
   }catch{/* public feed unavailable: display last dated snapshot, never pretend it is fresh */}
   if(cache?.report?.asOf<=today&&(!report||cache.report.asOf>report.asOf))report=cache.report;
   cache={report,checkedAt:clock.getTime()};return report;
  })().finally(()=>{pending=null;});
  return pending;
 };
}
export function marketWatchFresh(report,occurrence,now=new Date()){
 return !!report&&report.edition===occurrence.slice(0,7)&&report.edition===parisWall(now).slice(0,7)&&report.asOf<=parisWall(now).slice(0,10);
}
export function marketWatchEmail(report,heading){
 const date=report.asOf.split('-').reverse().join('/');
 const sections=Object.values(report.categories).map(c=>`${c.title.toUpperCase()}\n${c.context}\n\n${c.items.map(i=>`${i.brand} — ${i.priority}\n${i.type} : ${i.signal}\nAction : ${i.action}\nSources : ${i.sources.map(id=>c.sources.find(s=>s.id===id)?.label).join(' ; ')}`).join('\n\n')}\n\nSources :\n${c.sources.map(s=>`${s.label} : ${s.url}`).join('\n')}`);
 return {subject:`Portail+ — Veille marché et réseaux sociaux — ${report.edition}`,text:`${heading}\n\nRecherche actualisée le ${date}. Les dates des données sont précisées dans les sources.\n\n${sections.join('\n\n──────────\n\n')}\n\nAvant toute commande : vérifier l’éligibilité officinale, la TVA par EAN, les ventes locales en unités, le stock, la marge nette et le prix internet. Les signaux sociaux ne sont pas des ventes. Le conseil de santé reste fondé sur le besoin du patient.`};
}
// Durable per-recipient claim: a timeout/uncertain send is never retried automatically.
export async function deliverMarketWatchEmails(db,{job,occurrence,report,mailer,allowRecipient,now=new Date(),heading}){
 if(!marketWatchFresh(report,occurrence,now))return {status:'failed',recipientCount:0,messageCount:0,error:'Veille du mois non disponible : aucun ancien rapport envoyé.'};
 if(job.config.audience.mode!=='users'||!job.config.audience.userIds.length)return {status:'failed',recipientCount:0,messageCount:0,error:'Sélectionnez les destinataires de la veille.'};
 if(!mailer)return {status:'failed',recipientCount:0,messageCount:0,error:'Envoi Gmail non activé sur Scalingo.'};
 const state=await mailer.status();if(!state.connected||!state.configured||!emailValid(state.sender))return {status:'failed',recipientCount:0,messageCount:0,error:'Connectez la messagerie Gmail de la pharmacie.'};
 const people=(await db.query('SELECT id,email,role,active,directory_key,first_name,last_name FROM users WHERE active=TRUE AND id=ANY($1::int[])',[job.config.audience.userIds])).rows.filter(p=>(!allowRecipient||allowRecipient(p))&&emailValid(p.email));
 if(people.length!==job.config.audience.userIds.length)return {status:'failed',recipientCount:0,messageCount:0,error:'Destinataire inactif ou adresse manquante : vérifiez la programmation.'};
 const unique=[];for(const p of people)if(!unique.some(q=>sameMailAccount(p.email,q.email)))unique.push(p);
 if(unique.length!==people.length)return {status:'failed',recipientCount:0,messageCount:0,error:'Adresses destinataires identiques : vérifiez la programmation.'};
 const content=marketWatchEmail(report,heading);let sent=0,failed=0,uncertain=0;
 for(const p of unique){
  const key=`market_watch_delivery:${job.id}:${occurrence.slice(0,7)}:${p.id}`;
  const claim=(await db.query("INSERT INTO settings(key,value) VALUES($1,'sending') ON CONFLICT(key) DO UPDATE SET value='sending' WHERE settings.value='failed' RETURNING key",[key])).rows[0];
  if(!claim){const existing=(await db.query('SELECT value FROM settings WHERE key=$1',[key])).rows[0]?.value;if(existing==='sent')sent++;else uncertain++;continue;}
  try{await mailer.sendText({email:p.email,...content});await db.query("UPDATE settings SET value='sent' WHERE key=$1",[key]);sent++;}
  catch(error){const status=error.status===409?'failed':'uncertain';await db.query('UPDATE settings SET value=$2 WHERE key=$1',[key,status]);if(status==='failed')failed++;else uncertain++;}
 }
 return {status:failed||uncertain?'failed':'sent',recipientCount:sent,messageCount:sent,error:uncertain?'Envoi non confirmé : vérifier Gmail, aucun renvoi automatique.':failed?'Envoi incomplet : vérifier la connexion Gmail.':null};
}
