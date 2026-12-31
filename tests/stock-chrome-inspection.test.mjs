import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectStock} from '../stock-chrome/inspection.js';

const ean='1234567890128', other='1234567890135';
function fixture(offers,headerSource){
 let clicked=0;
 const body={innerText:`RÉSULTAT(S) POUR "${ean}"`};
 const cells=offers.map(({cip=ean,partner='CERP',status='',title='Cliquer pour obtenir les informations de disponibilité du produit',onclick='getInfoProduit(1,2,3,this)',icon=true,hidden=false,extraCell=false,duplicateButton=false,logoSrc=''}={})=>{
  const button={getClientRects:()=>[1],getAttribute:k=>({title,onclick}[k]??null),querySelector:s=>s==='i.fa-circle-question'&&icon?{}:null,click:()=>clicked++,disabled:false};
  const image={getClientRects:()=>[1],getAttribute:k=>k==='alt'?partner:k==='src'?logoSrc:null};
  const card={innerText:cip+'NOM DU PRODUIT',parentElement:body};
  const cell={innerText:'Dispo\n'+status,getClientRects:()=>hidden?[]:[1],querySelectorAll:s=>s==='button.result-item-available[type="button"]'?(duplicateButton?[button,button]:[button]):[]};
  const row={innerText:'Catalogue général\n24H00',parentElement:card,querySelectorAll:s=>s==='img'?[image]:s==='.result-item-availability-value'?(extraCell?[cell,cell]:[cell]):[]};
  cell.querySelector=()=>null;cell.parentElement=row;
  cell.closest=s=>s==='.result-item-detail'?row:null;
  return cell;
 });
 globalThis.document={body,querySelectorAll:s=>s==='.result-item-availability-value'?cells:s==='img#logoExternalApp.logo'&&headerSource?[{getClientRects:()=>[1],getAttribute:k=>k==='src'?headerSource:null}]:[]};
 return {cells,clicks:()=>clicked};
}
const withFixture=(offers,fn,headerSource)=>{const f=fixture(offers,headerSource);try{fn(f);}finally{delete globalThis.document;}};
test('CERP: same line CIP and product name, image logo, click only exact stock control and read status',()=>withFixture([{}],f=>{
 assert.equal(inspectStock('cerp',ean,true).kind,'clicked');assert.equal(f.clicks(),1);
 f.cells[0].innerText='Dispo\nIndisponible';assert.equal(inspectStock('cerp',ean,false).kind,'unavailable');
 f.cells[0].innerText='Dispo\nDisponible';assert.equal(inspectStock('cerp',ean,false).kind,'available');assert.equal(f.clicks(),1);
}));
test('CERP: exact partner logo filename allowed if alt is absent',()=>withFixture([{partner:'',logoSrc:'/logos/logo-cerp.png'}],f=>{assert.equal(inspectStock('cerp',ean,true).kind,'clicked');assert.equal(f.clicks(),1);}));
test('CERP: exact header image also identifies a partner logo, but no other source matches',()=>{
 const src='data:image/gif;base64,abc123';
 withFixture([{partner:'logo',logoSrc:src}],f=>{assert.equal(inspectStock('cerp',ean,true).kind,'clicked');assert.equal(f.clicks(),1);},src);
 withFixture([{partner:'logo',logoSrc:'data:image/gif;base64,other'}],f=>{assert.equal(inspectStock('cerp',ean,true).kind,'waiting');assert.equal(f.clicks(),0);},src);
});
test('CERP: site domain alone is not partner evidence',()=>withFixture([{partner:'',logoSrc:'https://cerp.example.invalid/logos/other.png'}],f=>{assert.equal(inspectStock('cerp',ean,true).kind,'waiting');assert.equal(f.clicks(),0);}));
test('CERP: ignore other partners and other CIP, even if they say available',()=>withFixture([{partner:'Autre',status:'Disponible'},{cip:other,status:'Disponible'},{}],f=>{
 assert.equal(inspectStock('cerp',ean,true).kind,'clicked');assert.equal(f.clicks(),1);
 f.cells[2].innerText='Dispo\nIndisponible';assert.equal(inspectStock('cerp',ean,false).kind,'unavailable');
}));
test('CERP: ambiguous offer, wrong CIP/partner, hidden result, cart handler or inaccurate button are not acted on',()=>{
 for(const offers of [[{},{}],[{cip:other}],[{partner:'Autre'}],[{hidden:true}],[{extraCell:true}],[{title:'Commander'}],[{onclick:'addToCart(1)'}],[{icon:false}],[{duplicateButton:true}],[{status:'Disponible\nIndisponible'}]])withFixture(offers,f=>{
  assert.equal(inspectStock('cerp',ean,true).kind,'waiting');assert.equal(f.clicks(),0);
 });
});
test('CERP: no second click while waiting; generic page text or unknown status does not count',()=>withFixture([{}],f=>{
 assert.equal(inspectStock('cerp',ean,true).kind,'clicked');
 assert.equal(inspectStock('cerp',ean,false).kind,'waiting');
 f.cells[0].innerText='Dispo\nEn attente';assert.equal(inspectStock('cerp',ean,false).kind,'waiting');assert.equal(f.clicks(),1);
}));
test('OCP unchanged: explicit status and unique exact CIP required',()=>{
 globalThis.document={body:{innerText:`Résultat(s) pour "${ean}"\nCode : ${ean}\nDisponibilité\nManque Quota`}};
 try{assert.equal(inspectStock('ocp',ean,true).kind,'unavailable');
 document.body.innerText=document.body.innerText.replace('Manque Quota','Disponible');assert.equal(inspectStock('ocp',ean,true).kind,'available');
 document.body.innerText=document.body.innerText.replace('Code : '+ean,'Code : '+other);assert.equal(inspectStock('ocp',ean,true).kind,'waiting');}finally{delete globalThis.document;}
});
