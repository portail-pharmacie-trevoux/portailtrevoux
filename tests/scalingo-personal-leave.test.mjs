import test from 'node:test';
import assert from 'node:assert/strict';
import {isPersonalLeaveRoute} from '../scripts/scalingo-personal-leave.mjs';
test('Exemption personnelle stricte du filtre administrateur Scalingo',()=>{
 const path='/api/leave-requests';
 const check=(method,path,query)=>isPersonalLeaveRoute({method,path,query});
 for(const method of ['GET','HEAD']){
  assert.equal(check(method,path),true);
  assert.equal(check(method,path,{scope:'mine'}),true);
  for(const scope of ['team','', ['mine','team'],'other'])assert.equal(check(method,path,{scope}),false);
  assert.equal(check(method,path+'/1/preview'),false);
 }
 assert.equal(check('POST',path),true);
 assert.equal(check('POST',path+'/1/cancel'),true);
 for(const suffix of ['/1/review','/1/cancel-approved','/0/cancel','/1/cancel/extra'])assert.equal(check('POST',path+suffix),false);
 assert.equal(check('POST','/api/schedule-posts'),false);
 assert.equal(check('PUT',path),false);
});
