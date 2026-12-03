import {readTrainingPDF} from './training-pdf-text.mjs';

const amount = '(-?(?:\\d{1,3}(?:[ .]\\d{3})+|\\d+),\\d{2})';
const totalPattern = new RegExp('^total(?: ca| chiffre d affaires)? h\\.?t\\.?\\s*[:=]?\\s*'+amount+'\\s*(?:€|eur)?$');
const ratePattern = new RegExp('^(?:tva\\s*)?(\\d{1,2}(?:[,.]\\d{1,2})?)\\s*%\\s*(?:ca\\s+|base\\s+)?h\\.?t\\.?\\s*[:=]?\\s*'+amount+'\\s*(?:€|eur)?$');
const cents = value => Number(value.replace(/[ .,]/g,''));

export function parseEconomicReport(text){
  const rates=new Map();
  const totals=[];
  for(const raw of text.split(/\r?\n/)){
    const line=raw.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/['’]/g,' ').replace(/[^\S\r\n]+/g,' ').trim();
    const total=totalPattern.exec(line);
    if(total){totals.push(cents(total[1]));continue;}
    const match=ratePattern.exec(line);
    if(!match)continue;
    const rate=Math.round(Number(match[1].replace(',','.'))*100);
    const value=cents(match[2]);
    if(rates.has(rate)||!Number.isSafeInteger(value)||Math.abs(value)>100000000000)throw Error('Ventilation HT ambiguë dans le PDF.');
    rates.set(rate,value);
  }
  if(totals.length!==1||!rates.size||rates.size>50)throw Error('Le total HT et les montants HT par TVA doivent être identifiés sans ambiguïté.');
  if([...rates.values()].reduce((sum,value)=>sum+value,0)!==totals[0])throw Error('La somme des montants HT par TVA diffère du total HT.');
  return {rates:[...rates].sort(([a],[b])=>a-b).map(([rate,cents])=>({rate,cents}))};
}

export async function readEconomicReport(fileData){
  if(typeof fileData!=='string'||fileData.length>Math.ceil(10*1024*1024/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(fileData))throw Error('Choisissez un PDF de 10 Mo maximum.');
  const bytes=Buffer.from(fileData,'base64');
  if(bytes.length>10*1024*1024||bytes.subarray(0,5).toString()!=='%PDF-')throw Error('Fichier PDF invalide.');
  return parseEconomicReport(await readTrainingPDF(bytes));
}
