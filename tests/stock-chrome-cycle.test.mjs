import test from 'node:test';
import assert from 'node:assert/strict';

// Exercise the real service worker against synthetic Chrome and network promises.
// No access to supplier or production endpoints is made.
test('progressive worker continues after a rejected product, uses server time and retains outcome while waiting',async()=>{
 const codes=['1234567890128','1234567890135'];const serverTime=new Date().toISOString(),expiresAt=new Date(Date.parse(serverTime)+600000).toISOString();
 const config={portal:'https://portal.example.invalid',pairingKey:'fixture',enabled:true},session={tabs:{ocp:1}},tab={id:1,url:'https://supplier.example.invalid/home',status:'complete'};
 const supplier={url:tab.url,searchUrl:'https://supplier.example.invalid/ocp-pharmacien/resultat-recherche/Produits/0/{ean}',origins:['https://supplier.example.invalid']};
 let alarm,requests=0,originalFetch=globalThis.fetch,originalChrome=globalThis.chrome;
 const reports=[];
 const event={addListener(){}};
 const realNow=Date.now;
 try{
  // Simulate an incorrect system clock while monotonic elapsed time remains accurate.
  Date.now=()=>realNow()+120000;
  globalThis.chrome={
   storage:{local:{get:async()=>config,setAccessLevel:async()=>{},set:async value=>Object.assign(config,value)},session:{get:async()=>session,set:async value=>Object.assign(session,value)}},
   permissions:{contains:async()=>true},tabs:{get:async()=>({...tab}),update:async(_,next)=>Object.assign(tab,next)},
   scripting:{executeScript:async()=>[{result:{kind:'unavailable'}}]},alarms:{onAlarm:{addListener:fn=>alarm=fn},create:async()=>{}},
   runtime:{onInstalled:event,onStartup:event,onMessage:event,getContexts:async()=>[],getURL:x=>'chrome-extension://fixture/'+x},action:{onClicked:event}
  };
  globalThis.fetch=async (url,options)=>{
   if(url.endsWith('/tasks'))return {ok:true,json:async()=>({withinSchedule:true,schedule:'fixture',task:requests++===0?{id:'lease',items:codes,suppliers:{ocp:supplier},requiresDashboard:false,reportMode:'partial-v1',serverTime,expiresAt}:null})};
   if(url.endsWith('/report')){const body=JSON.parse(options.body);reports.push(body);if(reports.length===1)return {ok:false,status:400};return {ok:true,json:async()=>({processed:body.results.length,failed:0})};}
   throw Error('Unexpected request');
  };
  await import('../stock-chrome/background.js');alarm({name:'portail-stock-watch'});
  for(let tries=0;tries<100&&!session.lastMessage?.startsWith('Contrôle terminé');tries++)await new Promise(r=>setTimeout(r,50));
  assert.equal(reports.length,3);assert.equal(reports[0].partial,true);assert.equal(reports[1].partial,true);assert.equal(reports[1].results[0].ean,codes[1]);assert.deepEqual(reports[2].results,[]);assert.equal(reports[2].partial,undefined);
  assert(Date.parse(reports[1].results[0].observations.ocp.checkedAt)-Date.parse(serverTime)<10000);
  assert.match(session.lastMessage,/1 \/ 2 produit\(s\) transmis/);assert.match(session.lastMessage,/Résultat refusé \(400\)/);
  const previous=session.lastMessage;alarm({name:'portail-stock-watch'});await new Promise(r=>setTimeout(r,50));assert.equal(session.lastMessage,previous);
 }finally{Date.now=realNow;globalThis.fetch=originalFetch;if(originalChrome===undefined)delete globalThis.chrome;else globalThis.chrome=originalChrome;}
});
