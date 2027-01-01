import test from 'node:test';
import assert from 'node:assert/strict';
import {compareOrderIdentity,compareOrderNumbers,compareCalendarEntries} from '../public/order-sort.js';
import {compareOrders} from '../order-planning.mjs';
test('Tri français par nom et prénom, indépendant du numéro, noms manquants en dernier',()=>{
 const rows=[{id:1,lastName:'Zola',firstName:'A'},{id:5,lastName:' Évrard ',firstName:'Zoé'}, {id:2,lastName:'evrard',firstName:'Alice'},{id:9,lastName:'Arnaud',firstName:'Émile'},{id:3,lastName:'Évrard',firstName:'Alice'}, {id:4,lastName:'',firstName:''}];
 assert.deepEqual([...rows].sort(compareOrderIdentity).map(x=>x.id),[9,2,3,5,1,4]);
 assert.deepEqual([...rows].sort(compareOrders).map(x=>x.id),[9,2,3,5,1,4]);
 assert.deepEqual([...rows].sort((a,b)=>compareOrderNumbers(a.id,b.id)).map(x=>x.id),[1,2,3,4,5,9]);
});
test('Aperçu de transfert : classement par patient sans changer les numéros de ligne',()=>{
 const entries=[{line:2,status:'missing'},{line:3,id:1,label:{lastName:'Zola',firstName:'A'}},{line:4,id:9,label:{lastName:'Arnaud',firstName:'Émile'}},{line:5,status:'ambiguous'},{line:6,id:2,label:{lastName:'Zola',firstName:'Alice'}}];
 assert.deepEqual([...entries].sort(compareCalendarEntries).map(e=>e.line),[4,3,6,2,5]);
 assert.deepEqual(entries.map(e=>e.line),[2,3,4,5,6]);
});
