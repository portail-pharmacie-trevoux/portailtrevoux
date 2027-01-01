import {createHmac,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {zip} from './order-export.mjs';

export const transferHeader=['PORTAIL+ CALENDRIER CHIFFRE V1','Calendrier chiffré'];
const maxRows=5000,dayMs=86400000;
const failDefault=(status,message)=>Object.assign(Error(message),{status});
const norm=value=>typeof value==='string'?value.normalize('NFKC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('fr'):'';
export function transferKeys(key,fail=failDefault){
 if(typeof key!=='string'||!/^([a-fA-F0-9]{64})$/.test(key))throw fail(400,'La clé de transfert doit comporter 64 caractères hexadécimaux.');
 const master=Buffer.from(key,'hex'),derive=purpose=>createHmac('sha256',master).update('Portail+ calendar transfer v1 '+purpose).digest();
 return {match:derive('matching'),crypt:derive('encryption')};
}
export function patientFingerprint(row,keys){
 const identity=[row.lastName,row.firstName,row.treatment].map(norm);
 if(identity.some(v=>!v))return null;
 return createHmac('sha256',keys.match).update(JSON.stringify(identity)).digest('hex');
}
function date(value,fail){
 if(value==null||value==='')return '';
 if(typeof value!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(value))throw fail(400,'Une date du calendrier source est invalide.');
 const t=new Date(value+'T12:00:00Z');if(!Number.isFinite(t.getTime())||t.toISOString().slice(0,10)!==value)throw fail(400,'Une date du calendrier source est invalide.');return value;
}
function stamp(value,fail){
 if(value==null)return null;
 if(!value||typeof value!=='object'||!date(value.date,fail)||typeof value.at!=='string'||!Number.isFinite(Date.parse(value.at))||typeof value.initials!=='string'||!value.initials.trim()||value.initials.length>16)throw fail(400,'Une validation source est incomplète ou invalide.');
 // Never trust a source database user ID on Scalingo.
 return {date:value.date,at:new Date(value.at).toISOString(),initials:value.initials,source:'render'};
}
function calendar(row,fail){
 const frequency=row.frequency==null?null:row.frequency;
 if(frequency!==null&&(!Number.isSafeInteger(frequency)||frequency<1||frequency>3650))throw fail(400,'Fréquence source invalide.');
 return {frequency,nextOrder:date(row.nextOrder,fail),initialNextOrder:date(row.initialNextOrder,fail),confirmation:stamp(row.confirmation,fail),delivery:stamp(row.delivery,fail)};
}
function aad(fingerprint){return Buffer.from('Portail+ calendar V1:'+fingerprint);}
function encryptCalendar(payload,fingerprint,keys){
 const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',keys.crypt,nonce);cipher.setAAD(aad(fingerprint));
 const ciphertext=Buffer.concat([cipher.update(JSON.stringify(payload),'utf8'),cipher.final()]);
 return Buffer.concat([nonce,cipher.getAuthTag(),ciphertext]).toString('base64url');
}
export function makeTransferRows(rows,key,now=new Date(),fail=failDefault){
 const keys=transferKeys(key,fail);if(rows.length>maxRows)throw fail(400,'Le transfert est limité à 5 000 fiches.');
 const result=[];let incomplete=0,invalid=0;
 for(const row of rows){const fingerprint=patientFingerprint(row,keys);if(!fingerprint){incomplete++;continue;}
  let data;try{data=calendar(row,fail);}catch{invalid++;continue;}
  result.push([fingerprint,encryptCalendar({version:1,exportedAt:now.toISOString(),...data},fingerprint,keys)]);
 }
 return {rows:result,incomplete,invalid};
}
export function decodeTransferRows(rows,key,now=new Date(),fail=failDefault){
 const keys=transferKeys(key,fail);
 if(!Array.isArray(rows)||!rows.length||rows.length>maxRows)throw fail(400,'Le fichier doit contenir entre 1 et 5 000 calendriers.');
 const decoded=rows.map((entry,index)=>{
  if(!Array.isArray(entry)||entry.length!==2||typeof entry[0]!=='string'||!/^[a-f0-9]{64}$/.test(entry[0])||typeof entry[1]!=='string'||!/^[a-zA-Z0-9_-]{40,4096}$/.test(entry[1]))throw fail(400,'Format de fichier de transfert invalide.');
  const [fingerprint,token]=entry;let payload;
  try{const packed=Buffer.from(token,'base64url'),decipher=createDecipheriv('aes-256-gcm',keys.crypt,packed.subarray(0,12));decipher.setAAD(aad(fingerprint));decipher.setAuthTag(packed.subarray(12,28));payload=JSON.parse(Buffer.concat([decipher.update(packed.subarray(28)),decipher.final()]).toString('utf8'));}catch{throw fail(400,'Clé incorrecte ou fichier de transfert altéré.');}
  const age=now.getTime()-Date.parse(payload?.exportedAt);
  if(payload?.version!==1||!Number.isFinite(age)||age < -5*60000||age>7*dayMs)throw fail(400,'Ce fichier a expiré (7 jours) ou sa date est invalide. Refaites l’export Render.');
  return {index:index+2,fingerprint,calendar:calendar(payload,fail)};
 });
 return {keys,decoded};
}
export function transferWorkbook(rows){
 const template=JSON.parse(readFileSync(new URL('./order-export-template.json',import.meta.url),'utf8'));
 const source=template['xl/worksheets/sheet1.xml'];
 const xml=value=>String(value).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const content=[transferHeader,...rows].map((r,i)=>'<x:row r="'+(i+1)+'">'+r.map((v,j)=>'<x:c r="'+String.fromCharCode(65+j)+(i+1)+'" s="'+(i===0?4:5)+'" t="inlineStr"><x:is><x:t xml:space="preserve">'+xml(v)+'</x:t></x:is></x:c>').join('')+'</x:row>').join('');
 const sheet=source.replace(/<x:cols>[\s\S]*?<\/x:cols>/,'<x:cols><x:col min="1" max="1" width="70" customWidth="1"/><x:col min="2" max="2" width="100" customWidth="1"/></x:cols>').replace(/<x:sheetData>[\s\S]*?<\/x:sheetData>/,'<x:sheetData>'+content+'</x:sheetData>');
 return zip({...template,'xl/worksheets/sheet1.xml':sheet});
}
export function registerCalendarExport({app,db,auth,ready,access,csrf,fail,secret,decrypt,orderNextDate,now=()=>new Date()}){
 const admin=(req,res,next)=>req.auth?.role==='admin'?next():next(fail(403,'Réservé aux administrateurs.'));
 app.post('/api/order-planning/calendar-transfer/export.xlsx',auth,ready,access,admin,csrf,async(req,res)=>{
  const key=req.body?.key;transferKeys(key,fail);
  const rows=(await db.query('SELECT id,revision,content FROM order_planning ORDER BY id')).rows.map(row=>{const data=decrypt(row.content,secret);return {...data,nextOrder:orderNextDate(data)};});
  const result=makeTransferRows(rows,key,now(),fail);
  if(!result.rows.length)throw fail(400,'Aucune fiche exploitable à exporter.');
  res.set('Cache-Control','no-store').json({filename:'Calendrier_Render_chiffre.xlsx',workbook:transferWorkbook(result.rows).toString('base64'),count:result.rows.length,incomplete:result.incomplete,invalid:result.invalid});
 });
}
