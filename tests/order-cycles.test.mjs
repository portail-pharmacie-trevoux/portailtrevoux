import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeOrderCycles,orderNextDate,updateOrderCycle} from '../order-planning.mjs';
import {orderAlerts} from '../public/order-alerts.js';
import {exportOrderWorkbook} from '../order-export.mjs';
import {inflateRawSync} from 'node:zlib';
const fail=(status,message)=>Object.assign(Error(message),{status});
const stamp=(date,initials='NM')=>({date,at:date+'T12:00:00Z',initials,userId:1});
const base={frequency:28,initialNextOrder:'2027-01-03',lastName:'Exemple',firstName:'Test',treatment:'Fictif',mode:'grossiste'};
const change=(r,kind,date,cycle='current',enabled=true)=>updateOrderCycle(r,{cycle,kind,enabled,stamp:stamp(date,'CE'),fail});
test('Reprise des dates historiques : cycle précédent et nouvelle confirmation sans perte des initiales',()=>{
 const legacy={...base,confirmation:stamp('2026-12-30','AB'),delivery:stamp('2026-12-31','CD'),manualNextOrder:'2027-02-03'};
 const r=normalizeOrderCycles(legacy);
 assert.deepEqual(r.previousCycle.confirmation,legacy.confirmation);assert.deepEqual(r.previousCycle.delivery,legacy.delivery);
 assert.equal(r.confirmation,undefined);assert.equal(r.delivery,undefined);assert.equal(orderNextDate(r),legacy.manualNextOrder);assert.deepEqual(normalizeOrderCycles(r),r);
 const pending=normalizeOrderCycles({...legacy,confirmation:stamp('2027-01-02','EF')});
 assert.equal(pending.previousCycle.confirmation,undefined);assert.deepEqual(pending.confirmation,stamp('2027-01-02','EF'));assert.equal(orderAlerts(pending,'2027-01-03').some(a=>a.code==='waiting'),true);
 assert.equal(normalizeOrderCycles({...base,confirmation:legacy.confirmation}).previousCycle,null);
});
test('Deux cycles successifs, même jour possible, annulation et corrections indépendantes',()=>{
 let r=normalizeOrderCycles(base);assert.throws(()=>change(r,'delivery','2027-01-03','previous'),{status:409});
 r=change(r,'confirmation','2027-01-03');const initial=r.confirmation;r=change(r,'confirmation','2027-01-04');assert.deepEqual(r.confirmation,initial);
 r=change(r,'delivery','2027-01-04');assert.equal(r.previousCycle.confirmation.date,'2027-01-03');assert.equal(r.previousCycle.delivery.date,'2027-01-04');assert.equal(r.confirmation,undefined);assert.equal(r.delivery,undefined);assert.equal(orderNextDate(r),'2027-02-01');
 r=change(r,'delivery','2027-02-01');assert.equal(r.previousCycle.delivery.date,'2027-01-04');assert.equal(orderNextDate(r),'2027-02-01');assert.equal(orderAlerts(r,'2027-02-01').some(a=>a.text.includes('manquante')),true);
 r=change(r,'confirmation','2027-02-01','previous',false);assert.equal(r.previousCycle.confirmation,undefined);assert.equal(r.delivery.date,'2027-02-01');
 r=change(r,'confirmation','2027-02-01','previous');assert.equal(r.previousCycle.delivery.date,'2027-01-04');assert.equal(r.delivery.date,'2027-02-01');
 r.manualNextOrder='2027-02-05';r=change(r,'confirmation','2027-02-01');assert.equal(r.previousCycle.delivery.date,'2027-02-01');assert.equal(r.previousCycle.confirmation.date,'2027-02-01');assert.equal(r.confirmation,undefined);assert.equal(r.delivery,undefined);assert.equal(r.manualNextOrder,undefined);assert.equal(orderNextDate(r),'2027-03-01');
 r=change(r,'delivery','2027-02-02','previous',false);assert.equal(orderNextDate(r),'2027-02-05');assert.equal(r.previousCycle.confirmation.date,'2027-02-01');
 r=change(r,'delivery','2027-02-02','previous');assert.equal(orderNextDate(r),'2027-03-02');assert.equal(r.delivery,undefined);
});
test('Excel HDS préserve les deux cycles et l’échéance manuelle',()=>{
 const row={...base,nextOrder:'2027-02-03',confirmation:stamp('2027-01-10','AB'),previousCycle:{confirmation:stamp('2027-01-03','CD'),delivery:stamp('2027-01-04','EF')}};
 const bytes=exportOrderWorkbook([row],'2027-01-01',{twoCycles:true});let offset=0,sheet='';
 while(bytes.readUInt32LE(offset)===0x04034b50){const size=bytes.readUInt32LE(offset+18),n=bytes.readUInt16LE(offset+26),extra=bytes.readUInt16LE(offset+28),start=offset+30+n+extra;const name=bytes.subarray(offset+30,offset+30+n).toString();if(name==='xl/worksheets/sheet1.xml')sheet=inflateRawSync(bytes.subarray(start,start+size)).toString();offset=start+size;}
 assert.match(sheet,/ACT DEL - Commande passée/);assert.match(sheet,/PREC DEL - Commande délivrée/);assert.match(sheet,/A1:T2/);assert.match(sheet,/r="Q2"[^>]*><x:is><x:t[^>]*>CD/);assert.match(sheet,/r="T2"[^>]*><x:is><x:t[^>]*>EF/);assert.doesNotMatch(sheet,/<x:f>/);
});
