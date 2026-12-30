import test from 'node:test';
import assert from 'node:assert/strict';
import {planLaboratoryLogoImport} from '../public/laboratories.js';
const file=(name,size=200)=>({name,size});
const lab=(id,name,logoVersion=0)=>({id,name,logoVersion,revision:1});
test('Import groupé : associe un nom exact normalisé, accents, espaces et préfixe numérique',()=>{
 const rows=planLaboratoryLogoImport([file('01-laboratoire-test-generiques.png'),file('02-marque-test-biosimilaires.webp')],[lab(1,'Laboratoire TEST Génériques'),lab(2,'MARQUE TEST Biosimilaires')]);
 assert.deepEqual(rows.map(row=>[row.lab?.id,row.reason]),[[1,''],[2,'']]);
});
test('Import groupé : protège logos existants, doublons, homonymes et noms inconnus',()=>{
 const rows=planLaboratoryLogoImport([file('existant.png'),file('doublon.jpg'),file('doublon.webp'),file('homonyme.png'),file('inconnu.png'),file('trop-grand.png',2*1024*1024+1),file('script.svg')],[lab(1,'Existant',4),lab(2,'Doublon'),lab(3,'Homonyme'),lab(4,'HOMONYME'),lab(5,'Trop grand'),lab(6,'Script')]);
 assert.equal(rows.filter(row=>!row.reason).length,0);
 assert.match(rows[0].reason,/déjà présent/);assert.match(rows[1].reason,/Plusieurs fichiers/);assert.match(rows[3].reason,/Plusieurs fiches/);assert.match(rows[4].reason,/Aucune fiche/);assert.match(rows[5].reason,/taille invalide/);assert.match(rows[6].reason,/Format/);
});
test('Import groupé : ne rapproche pas des marques distinctes par sous-chaîne',()=>{
 const [row]=planLaboratoryLogoImport([file('marque.png')],[lab(1,'Marque Santé'),lab(2,'Marque Soin')]);
 assert.equal(row.lab,null);assert.match(row.reason,/Aucune fiche/);
});
