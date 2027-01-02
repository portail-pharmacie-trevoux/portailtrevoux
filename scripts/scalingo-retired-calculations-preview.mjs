// Scalingo presentation/access override only; keep original HTML and PromoFlash.
import {readFileSync} from 'node:fs';
import {posix} from 'node:path';
export const retiredCalculationUniverse='Outils de calculs rapides';
export function scalingoHomepage({bento=false}={}){
 const original=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 if(bento){
  const start=original.indexOf('<div class="grid">',original.indexOf('id="home"'));
  const end=original.indexOf('<div class="tile-order-shortcut"',start);
  const afterShortcut=original.indexOf('</div>',end);
  if(start<0||end<start||afterShortcut<end)throw Error('Expected Scalingo home grid');
  const menu=readFileSync(new URL('./scalingo-bento-menu.html',import.meta.url),'utf8');
  // Keep the login announcement tied to the same release marker as the title and footer.
  const version=menu.match(/data-portal-version="([0-9]+(?:\.[0-9]+)+)"/)?.[1];
  const release=menu.match(/data-portal-release="([^"]+)"/)?.[1];
  if(!version||!release)throw Error('Expected Scalingo release marker');
  const loginRelease='<div class="login-version"><strong>Version '+version+' HDS</strong><p>'+release+'.</p><div class="login-version-history"><strong>Historique des versions précédentes</strong><p><strong>Version 3.1 HDS</strong> — Intégration de la tuile Produits en tension.</p><p><strong>Version 3.0 Bento Chuck</strong> — Intégration de l’assistant IA Chuck à Portail+.</p>';
  return (original.slice(0,start)+menu+original.slice(afterShortcut+6)).replace('<div class="login-version"><strong>Version 3.0 Bento Chuck</strong><p>Intégration de l’assistant IA Chuck à Portail+.</p><div class="login-version-history"><strong>Historique des versions précédentes</strong>',loginRelease).replace('/app.js?v=20261204-pdf-limit','/app.js?v=20270102-order-calendar').replace('/styles.css?v=20261203-conversations','/styles.css?v=20270101-two-cycles').replace('</head>','<link rel="stylesheet" href="/bento-menu.css?v=20261230-leave-flow"><link rel="stylesheet" href="/chuck-assistant.css?v=3"><link rel="stylesheet" href="/order-calendar.css?v=20270102-order-calendar"></head>');
 }
 const tile=/<button\b[^>]*data-universe="Outils de calculs rapides"[^>]*>[\s\S]*?<\/button>/g;
 if([...original.matchAll(tile)].length!==1)throw Error('Expected exactly one calculation tile');
 return original.replace(tile,'').replace('<div class="grid">','<div class="grid scalingo-without-calculations">');
}
export function registerScalingoRetiredCalculations(gate){
 gate.use((req,res,next)=>{
  let path;try{path=posix.normalize(decodeURIComponent(req.path)).toLowerCase();}catch{return res.status(400).json({error:'Adresse invalide.'});}
  if(path==='/promoflash.js'||path==='/promoflash'||path.startsWith('/promoflash/')||path==='/api/promoflash'||path.startsWith('/api/promoflash/')||path.replace(/\/$/,'')==='/api/universes/'+retiredCalculationUniverse.toLowerCase())return res.status(403).set('Cache-Control','no-store').json({error:'Cette rubrique est retirée du portail Scalingo.'});
  next();
 });
}
