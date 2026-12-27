// Local support routing. No external API or paid provider. The support
// directory and procedure indexes remain on the application server.
import {canAccess} from './security.mjs';
const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[-'’]+/g,' ').replace(/\s+/g,' ').trim();
const unique=xs=>[...new Set(xs)];
const has=(text,term)=>{const n=norm(term);return n.length>2&&text.includes(n);};
const topics=[
 {id:'printer',label:'imprimante',detect:/\b(imprimantes?|impressions?|imprimer|toners?|cartouches?|bourrage|etiqueteuses?|spooler)\b/,direct:['imprimante','impression','toner','copieur','photocopieur','étiqueteuse','imprimer','cartouche','scanner'],related:['informatique','matériel informatique','maintenance informatique','assistance informatique','support informatique','dépannage informatique'],checks:['Vérifiez que l’imprimante est allumée et que le modèle sélectionné est le bon.','Vérifiez le papier, le toner et le message d’erreur affiché, sans ouvrir de document contenant des données patient.','Si le problème persiste, contactez le support identifié ci-dessous ; ne redémarrez pas le serveur de l’officine.']},
 {id:'network',label:'informatique ou réseau',detect:/\b(wifi|wi fi|internet|reseau|connexion|ordinateur|pc|ecran|clavier|souris|poste informatique|routeur)\b/,direct:['informatique','réseau','internet','ordinateur','wifi','maintenance informatique'],related:['logiciel','support','maintenance'],checks:['Vérifiez l’alimentation et les branchements du poste.','Notez le message d’erreur et vérifiez si un autre poste rencontre le même problème. Ne débranchez pas le réseau partagé.']},
 {id:'software',label:'logiciel de l’officine',detect:/\b(winpharma|smartrx|smart rx|logiciel|portail\s*\+?|application|logiciels)\b/,direct:['winpharma','smartrx','logiciel','portail+','assistance logiciel'],related:['informatique','support'],checks:['Notez le message d’erreur et l’heure du problème, sans joindre de données patient.','Vérifiez si le problème concerne un seul poste ; adressez-vous au support avant toute intervention sur le serveur.']},
 {id:'payment',label:'terminal de paiement',detect:/\b(tpe|terminal de paiement|carte bancaire|lecteur vitale|lecteur carte|terminal bancaire)\b/,direct:['tpe','terminal de paiement','lecteur vitale','lecteur carte','monétique','banque'],related:['logiciel','informatique','support'],checks:['Vérifiez l’alimentation et les messages affichés sur le terminal.','N’effectuez pas de nouvelle transaction si le statut du paiement est incertain.']},
 {id:'robot',label:'robot de l’officine',detect:/\b(robot|automate)\b/,direct:['robot','automate','maintenance robot'],related:['maintenance','matériel','assistance'],checks:['Notez le message d’erreur du robot.','Ne forcez pas le mécanisme et ne démontez pas l’appareil ; contactez le support.']},
 {id:'phone',label:'téléphone',detect:/\b(telephone|telephonie|standard telephonique|interphone)\b/,direct:['téléphone','téléphonie','standard','opérateur'],related:['internet','informatique','support'],checks:['Vérifiez si le téléphone est alimenté et si les autres lignes fonctionnent.']},
 {id:'building',label:'maintenance des locaux',detect:/\b(climatisation|chauffage|eau|fuite|electricite|eclairage|chauffe eau|serrure|porte automatique|maintenance|alarme|rideau metallique)\b/,direct:['maintenance','climatisation','chauffage','plomberie','électricité','serrurerie','alarme','bâtiment'],related:['matériel','entretien'],checks:['Sécurisez la zone si nécessaire et signalez le problème au responsable.','Ne démontez pas les installations techniques ; contactez le professionnel référencé.']}
];
const clearSensitive=/\b(dossier patient|nom du patient|dossier medical|identite du patient|salaire|salaires|fiche de paie|rh|ressources humaines|arret maladie|securite sociale|nss|nir|prescription de|dossier collaborateur|fiche collaborateur|commandes patients|commande patient|historique des commandes)\b/;
const contactIntent=/\b(contacts?|coordonnees|qui appeler|qui contacter|a qui|personne a appeler|numero|email|telephone|support|assistance|depannage|s.a.v|sav)\b/;
const supportIntent=/\b(panne|ne fonctionne|ne marche|fonctionne plus|marche plus|probleme|bloque|erreur|depannage|reparer|comment faire|quoi faire|que faire|appeler|contacter|assistance|support)\b/;
const followupIntent=/^(et\s+)?(son numero|le numero|qui appeler|qui contacter|quel contact|quel est le numero|et maintenant|ca ne marche toujours pas|toujours en panne|le telephone|son email|l email|quel email)[?!.\s]*$/;
const stop=new Set(['comment','faire','appeler','contacter','personne','numero','telephone','coordonnees','contact','contacts','utile','utiles','panne','depannage','probleme','fonctionne','marche','appelle','support','assistance','besoin','cherche','trouve','quel','quelle','quels','quelles','qui','pour','dans','avec','est','les','des','une','sur','mon','mes','son','ses','notre','votre','moi','peux','puis','donne','renseigne','bonjour','merci','plus','toujours','pas']);
function terms(q){return unique(norm(q).split(/[^a-z0-9]+/).filter(w=>w.length>=3&&!stop.has(w))).slice(0,8);}
export function findSupportIntent(question,contextTopic){
 const q=norm(question);
 if(clearSensitive.test(q))return null;
 const matches=topics.filter(t=>t.detect.test(q)&&(t.id!=='phone'||supportIntent.test(q)||/\b(telephonie|standard telephonique|interphone)\b/.test(q))&&(t.id!=='software'||/\b(winpharma|smartrx|smart rx|logiciels?)\b/.test(q)||supportIntent.test(q)&&/\b(panne|ne fonctionne|ne marche|erreur|bloque|probleme)\b/.test(q)));
 // Prefer specific hardware topics over generic network/software when both match.
 const current=matches[0]??(followupIntent.test(q)?topics.find(t=>t.id===contextTopic):null);
 if(current&&(supportIntent.test(q)||contactIntent.test(q)||followupIntent.test(q)))return current;
 if(contactIntent.test(q)||/\b(qui appeler|qui contacter)\b/.test(q))return {id:'contact',label:'contact utile',direct:terms(q),related:[],checks:[]};
 return null;
}
function ranked(rows,topic){
 return rows.map(row=>{
  const label=norm([row.name,row.person,row.scope].filter(Boolean).join(' '));
  const direct=topic.direct.filter(t=>has(label,t)).length,related=topic.related.filter(t=>has(label,t)).length;
  return {row,direct,related,score:direct*10+related};
 }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||String(a.row.name).localeCompare(String(b.row.name),'fr'));
}
function formatContact(r){
 return [r.name,r.person&&'Contact : '+r.person,r.scope,r.phone&&'Tél. '+r.phone,r.email&&'E-mail '+r.email].filter(Boolean).join(' · ');
}
export async function answerSupport(db,user,topic,{contactOnly=false}={}){
 const sources=[],items=[];
 const context=topic.id==='contact'?null:topic.id;
 const advice=contactOnly?'':topic.checks.join('\n');
 if(topic.id==='contact'&&!topic.direct.length)return {text:'Pour quel matériel, service ou fournisseur cherchez-vous un contact ?',items:[],source:null,sources:[],topic:null};
 if(canAccess(user,'Contacts utiles')){
  // The new explicit assistant capability respects the existing read permission.
  // Never query other directories, person records, messages, or order/health modules.
  const {rows}=await db.query('SELECT name,scope,person,phone,email FROM useful_contacts WHERE active=TRUE ORDER BY lower(name),id LIMIT 500');
  const relevant=ranked(rows,topic);
  const exact=relevant.filter(x=>x.direct>0);
  const selected=(exact.length?exact:relevant).slice(0,4);
  if(selected.length){
   sources.push('Contacts utiles');
   items.push(...selected.map(({row})=>(exact.length?'Contact enregistré : ':'Contact général à confirmer : ')+formatContact(row)));
  }
 } 
 if(!contactOnly&&canAccess(user,'Procédures')&&topic.id!=='contact'){
  const {rows}=await db.query('SELECT title,category,keywords FROM procedure_documents WHERE active=TRUE ORDER BY lower(title),id LIMIT 500');
  const related=rows.map(row=>({row,score:topic.direct.filter(t=>has(norm([row.title,row.category,row.keywords].join(' ')),t)).length})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score).slice(0,3);
  if(related.length){sources.push('Procédures');items.push(...related.map(({row})=>'Procédure à consulter : '+row.title+' · '+row.category));}
 }
 let availability;
 if(!canAccess(user,'Contacts utiles'))availability='Vous n’avez pas le droit de consulter les Contacts utiles. Demandez au responsable.';
 else if(!sources.includes('Contacts utiles'))availability='Je n’ai trouvé aucun contact correspondant dans les Contacts utiles. Demandez au responsable du portail de vérifier la fiche de support.';
 else availability='Voici les coordonnées enregistrées dans Portail+. Vérifiez l’intitulé avant d’appeler ; aucun numéro n’est inventé.';
 return {text:[advice,availability].filter(Boolean).join('\n\n'),source:sources[0]||null,sources,items,topic:context};
}
