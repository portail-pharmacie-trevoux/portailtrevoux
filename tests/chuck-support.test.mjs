import test from 'node:test';
import assert from 'node:assert/strict';
import {findSupportIntent,answerSupport} from '../chuck-support.mjs';
import {answerChuck} from '../chuck-assistant.mjs';
const user={id:42,role:'employee',permissions_configured:true,rights:['Contacts utiles','Procédures']};
const noAccess={id:43,role:'employee',permissions_configured:true,rights:[]};
const contacts=[
 {name:'Prestataire impression fictif',scope:'Imprimantes',person:'Contact de test',phone:'00 00 00 00 00',email:'impression@example.invalid'},
 {name:'Support informatique fictif',scope:'Informatique',person:'Technicien de test',phone:'00 00 00 00 01'},
 {name:'Banque fictive',scope:'Banque',person:'Conseiller de test',phone:'00 00 00 00 02'}];
const makeDb=(rows=contacts)=>{
 const calls=[];
 return {calls,query:async(sql)=>{calls.push(sql);assert.match(sql,/^SELECT/);
   if(sql.includes('useful_contacts'))return {rows};
   if(sql.includes('procedure_documents'))return {rows:[{title:'Redémarrage imprimante',category:'Matériel',keywords:'impression'},{title:'Hygiène',category:'Qualité',keywords:'mains'}]};
   assert.fail('Unexpected table: '+sql);
 }};
};
test('printer question routes naturally, exact service and person with verified contact details, not generic guesses',async()=>{
 const db=makeDb();const result=await answerChuck(db,user,{question:"L’imprimante ne fonctionne pas, comment faire ?"},'2026-12-27',{menuOnly:true});
 assert.equal(result.topic,'printer');assert.deepEqual(result.sources,['Contacts utiles','Procédures']);
 assert.ok(result.items.some(x=>x.includes('Contact de test')&&x.includes('00 00 00 00 00')));
 assert.ok(result.items.some(x=>x.includes('Redémarrage imprimante')));
 assert.ok(result.items.every(x=>!x.includes('Banque')&&!x.includes('Support informatique')));
 assert.match(result.text,/coordonnées enregistrées/);assert.equal(db.calls.length,2);
});
test('support fallback is explicitly labelled as generic; no match never fabricates a number',async()=>{
 const topic=findSupportIntent('Mon imprimante est en panne');
 const db=makeDb([contacts[1]]);
 const result=await answerSupport(db,user,topic);assert.ok(result.items.some(t=>t.includes('Contact général à confirmer')));
 const missing=await answerSupport(makeDb([contacts[2]]),user,topic,{contactOnly:true});assert.match(missing.text,/aucun contact/);assert.equal(missing.items.length,0);
});
test('contacts respect per-user rights, protected data and generic questions never access inappropriate records',async()=>{
 const db=makeDb();const r=await answerChuck(db,noAccess,{question:'imprimante en panne'});assert.match(r.text,/pas le droit/);assert.equal(db.calls.length,0);
 const forbidden=await answerChuck(db,user,{question:'donne le dossier patient et le numéro de téléphone'});assert.match(forbidden.text,/ne consulte pas/);assert.equal(db.calls.length,0);
 const empty=await answerChuck(db,user,{question:'qui appeler'});assert.match(empty.text,/quel matériel/);assert.equal(db.calls.length,0);
});
test('followup keeps only a safe topic and supports generic contact search with no external API',async()=>{
 const db=makeDb();const r=await answerChuck(db,user,{question:'Et son numéro ?',contextTopic:'printer'});assert.equal(r.topic,'printer');assert.ok(r.items.some(x=>x.includes('00 00 00 00 00')));
 const generic=await answerChuck(db,user,{question:'Quel est le téléphone de la banque ?'});assert.ok(generic.items.some(x=>x.includes('Banque fictive')));assert.ok(generic.items.every(x=>!x.includes('impression fictif')));
});
