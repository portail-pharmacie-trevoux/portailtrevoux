import {readTrainingPDF} from './training-pdf-text.mjs';

const amount = '(-?(?:\\d{1,3}(?:[ .]\\d{3})+|\\d+),\\d{2})';
const totalPattern = new RegExp('^total(?: ca| chiffre d affaires)? h\\.?t\\.?\\s*[:=]?\\s*'+amount+'\\s*(?:€|eur)?$');
const ratePattern = new RegExp('^(?:tva\\s*)?(\\d{1,2}(?:[,.]\\d{1,2})?)\\s*%\\s*(?:ca\\s+|base\\s+)?h\\.?t\\.?\\s*[:=]?\\s*'+amount+'\\s*(?:€|eur)?$');
const cents = value => Number(value.replace(/[ .,]/g,''));

function parseCaisseTable(text){
  const lines=text.split(/\r?\n/);
  const legacy=lines.findIndex(line=>/^CA TTC PAR TAUX DE TVA\s+TTC\s+TTC%\s+HT\s+HT%\s+TVA\s*$/i.test(line));
  const modern=lines.findIndex(line=>/^\s*Taux de TVA\s+Vente HT\s+Remise HT\s+Net HT\s+TVA\s+Net TTC/i.test(line));
  if(legacy<0&&modern<0)return null;
  if(legacy>=0&&modern>=0)throw Error('Plusieurs tableaux de ventes différents ont été détectés.');
  const rows=new Map();
  const money=new RegExp('^'+amount+'$');
  let total;
  for(const line of lines.slice(Math.max(legacy,modern)+1)){
    const cells=line.trim().split(/[^\S\r\n]{2,}/);
    if(cells[0]==='Total'){
      const match=money.exec(cells[3]||'');
      if(!match)throw Error('Total HT du tableau illisible.');
      total=cents(match[1]);
      break;
    }
    const label=legacy>=0&&/^TVA \d+$/.test(cells[0])?cells[1]:modern>=0?cells[0]:'';
    const match=/^(\d{1,2}(?:[,.]\d{1,2})?)\s*%$/.exec(label||'');
    if(!match)continue;
    const rate=Math.round(Number(match[1].replace(',','.'))*100);
    const ht=money.exec(cells[4-(modern>=0?1:0)]||'');
    if(!ht||rows.has(rate))throw Error('Ventilation HT ambiguë dans le PDF.');
    const value=cents(ht[1]);
    if(!Number.isSafeInteger(value)||Math.abs(value)>100000000000)throw Error('Montant HT hors limites.');
    rows.set(rate,value);
  }
  if(!rows.size||[...rows.values()].reduce((sum,value)=>sum+value,0)!==total)throw Error('La somme des montants HT par TVA diffère du total HT.');
  const dates=/(?:période\s+)?du\s*:?\s*(\d{2})\/(\d{2})\/(\d{4}|\d{2})\b[^\r\n]*?\bau\s*:?\s*(\d{2})\/(\d{2})\/(\d{4}|\d{2})\b/i.exec(text);
  let period=null;
  if(dates){
    const iso=(day,month,year)=>(year.length===2?'20'+year:year)+'-'+month+'-'+day;
    period={from:iso(...dates.slice(1,4)),to:iso(...dates.slice(4,7))};
  }
  return {
    rates:[...rows].sort(([a],[b])=>a-b).map(([rate,cents])=>({rate,cents})),
    period,
    includesOpenDays:/avec journées non clôturées/i.test(text)
  };
}

export function parseEconomicReport(text){
  const report=parseCaisseTable(text);
  if(report)return report;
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
