import {inflateRawSync} from 'node:zlib';
const bad=message=>Object.assign(Error(message),{status:400});
const xmlText=s=>s.replace(/&#x([0-9a-f]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16))).replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&');
const attrs=s=>Object.fromEntries([...s.matchAll(/([\w:]+)="([^"]*)"/g)].map(m=>[m[1],xmlText(m[2])]));
const parisFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const localStamp=d=>{const p=Object.fromEntries(parisFormat.formatToParts(d).map(p=>[p.type,p.value]));return p.year+'-'+p.month+'-'+p.day+' '+p.hour+':'+p.minute+':'+p.second;};
export function localCandidates(time){const base=Date.parse(time.replace(' ','T')+'Z');return [base-7200000,base-3600000].filter(ms=>localStamp(new Date(ms))===time).map(ms=>new Date(ms).toISOString().slice(0,19).replace('T',' '));}
function readWorkbook(bytes){
 if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>15*1024*1024)throw bad('Fichier .xlsx de 15 Mo maximum attendu.');
 let end=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(bytes.readUInt32LE(i)===0x06054b50){end=i;break;}if(end<0)throw bad('Fichier Excel invalide.');
 let offset=bytes.readUInt32LE(end+16),expandedTotal=0;const entries=new Map(),count=bytes.readUInt16LE(end+10);if(count>2000)throw bad('Trop de composants Excel.');
 for(let i=0;i<count;i++){if(offset+46>bytes.length||bytes.readUInt32LE(offset)!==0x02014b50)throw bad('Fichier Excel incomplet.');const nameLength=bytes.readUInt16LE(offset+28),extra=bytes.readUInt16LE(offset+30),comment=bytes.readUInt16LE(offset+32),size=bytes.readUInt32LE(offset+20),expanded=bytes.readUInt32LE(offset+24),method=bytes.readUInt16LE(offset+10),start=bytes.readUInt32LE(offset+42);if(bytes.readUInt16LE(offset+8)&1)throw bad('Retirez la protection du fichier.');expandedTotal+=expanded;if(expanded>35*1024*1024||expandedTotal>150*1024*1024)throw bad('Fichier trop volumineux après décompression.');entries.set(bytes.toString('utf8',offset+46,offset+46+nameLength),{size,expanded,method,start});offset+=46+nameLength+extra+comment;}
 const text=path=>{const e=entries.get(path);if(!e)return '';if(e.start+30>bytes.length||bytes.readUInt32LE(e.start)!==0x04034b50)throw bad('Fichier Excel invalide.');const start=e.start+30+bytes.readUInt16LE(e.start+26)+bytes.readUInt16LE(e.start+28);if(start+e.size>bytes.length)throw bad('Fichier incomplet.');const raw=bytes.subarray(start,start+e.size),data=e.method===8?inflateRawSync(raw,{maxOutputLength:35*1024*1024}):e.method===0?raw:null;if(!data||data.length!==e.expanded)throw bad('Compression Excel invalide.');const s=data.toString('utf8');if(/<!DOCTYPE|<!ENTITY/i.test(s))throw bad('Contenu XML non pris en charge.');return s;};
 const workbook=text('xl/workbook.xml');if(/date1904="(?:true|1)"/.test(workbook))throw bad('Dates Excel 1904 non prises en charge.');
 const shared=[];for(const m of text('xl/sharedStrings.xml').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)){let value='';for(const t of m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g))value+=xmlText(t[1]);shared.push(value);}
 const rels=new Map([...text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b([^>]*)\/?\s*>/g)].map(m=>attrs(m[1])).filter(a=>a.TargetMode!=='External').map(a=>[a.Id,a.Target]));
 const sheets=[];
 for(const m of workbook.matchAll(/<sheet\b([^>]*)\/?\s*>/g)){
  const a=attrs(m[1]),target=rels.get(a['r:id']);if(!target)throw bad('Feuille Excel manquante.');
  const path=target.startsWith('/')?target.slice(1):'xl/'+target.replace(/^\.\//,'');
  sheets.push({name:a.name,get xml(){return text(path);}});
 }
 return {sheets,shared};
}
function* cellRows(sheet,shared){
 for(const row of sheet.xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)){
  const cells={};for(const c of row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)){const ca=attrs(c[1]),column=ca.r?.match(/^[A-Z]+/)?.[0];if(!column)continue;const v=c[2].match(/<v\b[^>]*>([\s\S]*?)<\/v>/)?.[1]||'';cells[column]=ca.t==='s'?(v===''?'':shared[Number(v)]??''):ca.t==='inlineStr'?[...c[2].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x=>xmlText(x[1])).join(''):xmlText(v);}
  yield cells;
 }
}
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
function reportLocal(raw,zone=false){
 const m=String(raw||'').match(zone?/^(20\d{2}-\d{2}-\d{2} \d{2}:\d{2})(?::(\d{2}))? Europe\/Paris$/:/^(20\d{2}-\d{2}-\d{2} \d{2}:\d{2})(?::(\d{2}))?$/);
 if(!m)throw bad('Horodatage ou fuseau Médifroid non reconnu.');
 const local=m[1]+':'+(m[2]||'00'),candidates=localCandidates(local);
 if(!candidates.length)throw bad('Horaire Médifroid inexistant.');
 return {candidates,precision:m[2]?'second':'minute'};
}
function parseOfficialReport({sheets,shared}){
 const summary=sheets.filter(s=>/^\d+ rapport de temperature$/.test(norm(s.name))),measure=sheets.filter(s=>/^\d+ mesures$/.test(norm(s.name)));
 if(summary.length!==1||measure.length!==1||sheets.length!==2)throw bad('Rapport Médifroid individuel attendu.');
 const metadata=cellRows(summary[0],shared),vals={};
 for(const cells of metadata)for(const [a,b] of [['A','B'],['C','D']])if(cells[a]&&cells[b]!==undefined&&!Object.hasOwn(vals,norm(cells[a])))vals[norm(cells[a])]=cells[b];
 const id=String(vals.id||'').toUpperCase();
 if(!/^[A-F0-9]{8}$/.test(id))throw bad('Numéro de sonde Médifroid absent.');
 const start=reportLocal(vals['heure de debut'],true),end=reportLocal(vals['heure de fin'],true);
 if(start.candidates.length!==1||end.candidates.length!==1||start.candidates[0]>=end.candidates[0])throw bad('Période Médifroid ambiguë.');
 const all=cellRows(measure[0],shared),header=all.next().value||{},columns=Object.entries(header);
 const col=label=>columns.filter(([,v])=>norm(v)===label).map(([k])=>k);
 const dates=col('date'),temps=col('temperature'),archives=col('archives');
 if(dates.length!==1||temps.length!==1||archives.length!==1)throw bad('Colonnes Médifroid Date, Température et Archives attendues.');
 const records=[],seen=new Set();let archived=0,ambiguous=0,total=0,precision='second';
 for(const entry of all){
  if(!Object.values(entry).some(Boolean))continue;
  const raw=entry[dates[0]],v=String(entry[temps[0]]||'').trim(),archive=entry[archives[0]];
  if(!/^[+-]?\d+(?:[.,]\d+)?$/.test(v)||!['0','1'].includes(archive))throw bad('Ligne de mesure Médifroid invalide.');
  const value=Number(v.replace(',','.'));if(!Number.isFinite(value)||value< -100||value>100)throw bad('Température Médifroid invalide.');
  const stamp=reportLocal(raw);total++;if(archive==='1')archived++;
  if(stamp.candidates.length!==1){ambiguous++;continue;} // autumn overlap: never guess the UTC instant
  const time=stamp.candidates[0];if(time<start.candidates[0]||time>end.candidates[0]||seen.has(time))throw bad('Date hors période ou mesure dupliquée dans le rapport Médifroid.');
  seen.add(time);if(stamp.precision==='minute')precision='minute';
  records.push({time,value,precision:stamp.precision,archived:archive==='1'});
  if(total>100000)throw bad('Rapport Médifroid trop volumineux.');
 }
 if(!/^\d+$/.test(vals['points de donnees']||'')||Number(vals['points de donnees'])!==total)throw bad('Nombre de mesures Médifroid incohérent.');
 records.sort((a,b)=>a.time.localeCompare(b.time));
 return {id,start:start.candidates[0],end:end.candidates[0],records,total,archived,ambiguous,precision};
}
export function parseMedifroidWorkbook(bytes){return parseOfficialReport(readWorkbook(bytes));}
export function parseTemperatureWorkbook(bytes){
 const {sheets,shared}=readWorkbook(bytes);
 if(sheets.some(s=>/^\d+ rapport de temperature$/.test(norm(s.name)))){
  const r=parseOfficialReport({sheets,shared});
  if(!r.records.length)throw bad('Aucune mesure Médifroid exploitable.');
  return {sensors:[{id:r.id,readings:r.records.map(x=>[x.time,x.value])}],duplicates:0,medifroid:r};
 }
 const sensors=[];let duplicates=0,total=0;
 for(const sheet of sheets){const sensor=sheet.name;if(!/^[A-Za-z0-9_-]{1,40}$/.test(sensor)||sensors.some(s=>s.id===sensor))throw bad('Identifiant de sonde invalide ou dupliqué.');const map=new Map(),occurrences=new Map();let timeCol,tempCol;
 for(const cells of cellRows(sheet,shared)){
  if(!timeCol){timeCol=Object.keys(cells).find(k=>/^(time|date|timestamp)$/i.test(cells[k]));tempCol=Object.keys(cells).find(k=>/^(temperature|température)$/i.test(cells[k]));if(!timeCol||!tempCol)throw bad('Colonnes Time et Temperature attendues dans '+sensor+'.');continue;}
  if(!cells[timeCol]&&!cells[tempCol])continue;let time=String(cells[timeCol]||'').trim(),raw=String(cells[tempCol]||'').trim();if(/^\d+(\.\d+)?$/.test(time)){const n=Number(time);if(n<40000||n>100000)throw bad('Date Excel invalide.');time=new Date(Date.UTC(1899,11,30)+Math.round(n*86400)*1000).toISOString().slice(0,19).replace('T',' ');}
  if(!/^20\d{2}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(time)||Number.isNaN(Date.parse(time.replace(' ','T')+'Z'))||new Date(time.replace(' ','T')+'Z').toISOString().slice(0,19).replace('T',' ')!==time||! /^-?\d+(?:[.,]\d+)?\s*(?:°\s*C)?$/i.test(raw))throw bad('Mesure illisible dans '+sensor+' : '+time+'.');const value=Number(raw.replace(/\s*°\s*C$/i,'').replace(',','.'));if(value<-100||value>100)throw bad('Température invalide.');const candidates=localCandidates(time),occurrence=occurrences.get(time)||0;if(!candidates.length)throw bad('Horaire inexistant en Europe/Paris : '+time);const utc=candidates.length===2?candidates[occurrence]:candidates[0];if(!utc)throw bad('Plus de deux relevés à la même heure lors du changement d’heure.');occurrences.set(time,occurrence+1);if(map.has(utc)){if(map.get(utc)!==value)throw bad('Deux températures différentes au même horaire dans '+sensor+'.');duplicates++;}else map.set(utc,value);if(++total>800000)throw bad('Import limité à 800 000 mesures.');
 }
 if(!map.size)throw bad('Aucune mesure dans '+sensor+'.');sensors.push({id:sensor,readings:[...map].sort((a,b)=>a[0].localeCompare(b[0]))});if(sensors.length>20)throw bad('Import limité à 20 sondes.');
 }
 if(!sensors.length)throw bad('Aucune sonde trouvée.');return {sensors,duplicates};
}
