import test from 'node:test';
import assert from 'node:assert/strict';
import {pairMedifroid,revokeMedifroid,readMedifroidStatus,medifroidHistoryFailure} from '../scripts/scalingo-medifroid-watch.mjs';
import {zip} from '../order-export.mjs';
import {parseMedifroidWorkbook,parseTemperatureWorkbook} from '../temperature-xlsx.mjs';
import {normalizeMedifroidFile,partitionMedifroidRecords,medifroidPeriod,planMedifroidHistory,previewMedifroidHistory,importMedifroidHistory} from '../scripts/scalingo-medifroid-watch.mjs';
import {matchesDownload,normalizeReportUrl} from '../stock-chrome/medifroid-report.js';
const sheet=rows=>'<worksheet><sheetData>'+rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((v,j)=>'<c r="'+String.fromCharCode(65+j)+(i+1)+'" t="inlineStr"><is><t>'+v+'</t></is></c>').join('')+'</row>').join('')+'</sheetData></worksheet>';
const official=(id='2103A0BF',rows=[['2027-01-02 20:10','4.4','1'],['2027-01-02 20:30','4.6','0']],count=rows.length)=>zip({
 'xl/workbook.xml':'<workbook><sheets><sheet name="1 Rapport de température" r:id="rId1"/><sheet name="1 Mesures" r:id="rId2"/></sheets></workbook>',
 'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
 'xl/worksheets/sheet1.xml':sheet([['Modèle','TDL2','ID',id],['Points de données',String(count),'Intervalle de mesure','10min 0s'],['Heure de début','2027-01-01 20:30 Europe/Paris','Heure de fin','2027-01-02 20:30 Europe/Paris']]),
 'xl/worksheets/sheet2.xml':sheet([['Date','Température','Archives'],...rows])
});
test('official report uses the ID contained in metadata, preserves archived and real minute readings and does not fill gaps',()=>{
 const b=official(),r=parseMedifroidWorkbook(b);
 assert.equal(r.id,'2103A0BF');assert.equal(r.total,2);assert.equal(r.archived,1);assert.deepEqual(r.records.map(x=>[x.time,x.value,x.archived]),[['2027-01-02 19:10:00',4.4,true],['2027-01-02 19:30:00',4.6,false]]);
 assert.equal(parseTemperatureWorkbook(b).sensors[0].readings.length,2);
 assert.throws(()=>parseMedifroidWorkbook(official('2103A0BF',undefined,3)),/Nombre de mesures/);
 assert.throws(()=>parseMedifroidWorkbook(official('2103A0BF',[['2027-01-02 20:10','4.4','1'],['2027-01-02 20:10','4.6','0']])),/dupliquée/);
});
test('server rejects incorrect report period, ID, future timestamp and source count',()=>{
 const body={id:'2103A0BF',period:'24h',fileData:official().toString('base64')};
 assert.equal(normalizeMedifroidFile(body,new Date('2027-01-02T19:31:00Z')).total,2);
 assert.throws(()=>normalizeMedifroidFile({...body,id:'2103A0E6'},new Date('2027-01-02T19:31:00Z')),/numéro/);
 assert.throws(()=>normalizeMedifroidFile({...body,period:'7d'},new Date('2027-01-02T19:31:00Z')),/période/);
 assert.throws(()=>normalizeMedifroidFile(body,new Date('2027-01-02T19:20:00Z')),/future/);
});
test('minute precision: deduplicate existing nonzero seconds without rewriting; conflict if different or ambiguous',()=>{
 const r=parseMedifroidWorkbook(official());
 const previous=[{recorded_at:'2027-01-02T19:10:12.000Z',value:4.4},{recorded_at:'2027-01-02T19:30:15.000Z',value:5}];
 const a=partitionMedifroidRecords(r.records,previous);assert.equal(a.ignored.length,1);assert.equal(a.conflicts.length,1);assert.equal(a.insert.length,0);
 assert.equal(partitionMedifroidRecords(r.records,[]).insert.length,2);
 assert.equal(partitionMedifroidRecords(r.records,[...previous,{recorded_at:'2027-01-02T19:10:25.000Z',value:4.4}]).conflicts.length,2);
});
test('catchup chooses 7 days at startup, 24 hours routinely, 30 days when old',()=>{
 const n=new Date('2027-01-02T20:00:00Z');
 assert.equal(medifroidPeriod(undefined,n),'7d');
 assert.equal(medifroidPeriod({lastSuccessAt:'2027-01-02T19:50:00Z',lastBackfillAt:'2027-01-02T06:00:00Z'},n),'24h');
 assert.equal(medifroidPeriod({lastSuccessAt:'2027-01-02T19:50:00Z',lastBackfillAt:'2027-01-02T06:00:00Z'},n,true),'7d');
 assert.equal(medifroidPeriod({lastSuccessAt:'2026-12-24T19:50:00Z',lastBackfillAt:'2026-12-24T06:00:00Z'},n),'30d');
});
test('only an XLSX download for the intended report and exact logger is routed',()=>{
 const url='https://data.medifroid.com/measurements/rf/report/?id=123&RecordingStart=2026-01-02&RecordingFinish=';
 const job={id:'2103A0BF',url};
 assert.equal(normalizeReportUrl(url),url);assert.equal(normalizeReportUrl('https://example.test/measurements/rf/report/?id=123'),null);
 const item={url:'blob:https://data.medifroid.com/123',referrer:url,filename:'2103A0BF_2027-01-02.xlsx'};
 assert(matchesDownload(item,job));assert(!matchesDownload({...item,filename:'2103A0E6_2027-01-02.xlsx'},job));assert(!matchesDownload({...item,url:'https://example.test/report'},job));assert(!matchesDownload({...item,referrer:url.replace('id=123','id=124')},job));assert(!matchesDownload({...item,filename:'2103A0BF_2027-01-02.pdf'},job));assert(!matchesDownload(item,{...job,downloadId:99}));
});
function mockHistoryDb(){
 const state={value:null,readings:new Map(),sensors:new Set(),writes:0,log:[]};
 const db={async query(sql,p=[]){
  if(sql==='BEGIN'||sql==='COMMIT'||sql==='ROLLBACK'||sql.startsWith('SELECT pg_advisory_xact_lock'))return {rows:[]};
  if(sql.startsWith('SELECT value FROM settings'))return {rows:state.value===null?[]:[{value:state.value}]};
  if(sql.startsWith('INSERT INTO settings')){state.value??=p[1];return {rows:[]};}
  if(sql.startsWith('UPDATE settings')){state.value=p[1];state.writes++;return {rows:[]};}
  if(sql.startsWith('INSERT INTO temperature_sensors')){state.sensors.add(p[0]);return {rows:[]};}
  if(sql.startsWith('SELECT recorded_at,value FROM temperature_readings'))return {rows:[...state.readings].filter(([key])=>key.startsWith(p[0])&&key.slice(8)>=p[1]&&Date.parse(key.slice(8))<Date.parse(p[2])+60000).map(([key,value])=>({recorded_at:key.slice(8),value}))};
  if(sql.startsWith('INSERT INTO temperature_readings')){let added=0;for(const r of JSON.parse(p[1])){const key=p[0]+r.time;if(!state.readings.has(key)){state.readings.set(key,r.value);added++;}}return {rowCount:added,rows:[]};}
  if(sql.startsWith('INSERT INTO temperature_imports')){state.log.push(p);return {rows:[]};}
  throw Error(sql);
 },async connect(){return {...db,release(){}};}};
 return {state,db};
}
test('history preview is read-only, scoped token revocable, repeated report merges archives and never overwrites',async()=>{
 const {state,db}=mockHistoryDb(),n=new Date('2027-01-02T19:31:00Z'),body={id:'2103A0BF',period:'24h',fileData:official().toString('base64')};
 await assert.rejects(importMedifroidHistory(db,'a'.repeat(43),body,n),e=>e.status===401);assert.equal(state.writes,0);
 const {pairingKey}=await pairMedifroid(db);assert.equal(pairingKey.length,43);assert(!state.value.includes(pairingKey));
 assert.equal((await planMedifroidHistory(db,pairingKey,{},n)).sensors.length,4);
 const writes=state.writes;assert.equal((await previewMedifroidHistory(db,pairingKey,body,n)).archived,1);assert.equal(state.writes,writes);
 assert.equal(state.readings.size,0);
 assert.equal((await importMedifroidHistory(db,pairingKey,body,n)).added,2);
 assert.equal((await importMedifroidHistory(db,pairingKey,body,n)).ignored,2);
 const changed={...body,fileData:official('2103A0BF',[['2027-01-02 20:10','9','1'],['2027-01-02 20:30','4.6','0']]).toString('base64')};
 assert.equal((await importMedifroidHistory(db,pairingKey,changed,n)).conflicts,1);assert.equal(state.readings.get('2103A0BF2027-01-02T19:10:00.000Z'),4.4);
 const status=await readMedifroidStatus(db,n);assert.equal(status.sensors.find(s=>s.id==='2103A0BF').state,'current');assert.equal(status.sensors.find(s=>s.id==='2103A0BF').history.conflicts,1);assert(!JSON.stringify(status).includes('tokenHash'));
 await medifroidHistoryFailure(db,pairingKey,{id:'2103A0BF',status:'authentication_required'},new Date(n.getTime()+60000));assert.equal((await readMedifroidStatus(db,new Date(n.getTime()+60000))).sensors[0].state,'stale');
 await revokeMedifroid(db);await assert.rejects(importMedifroidHistory(db,pairingKey,body,n),e=>e.status===401);assert.equal(state.readings.size,2);
});
