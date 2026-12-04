import {parseContactsWorkbook} from './contacts-xlsx.mjs';

export const laboratoryNameKey=value=>String(value??'').trim().normalize('NFD')
 .replace(/\p{M}/gu,'').replace(/\s+/g,' ').toLocaleLowerCase('fr');

const columns={
 'laboratoire':'name','commande':'orderMode','collaborateur responsable':'responsibleName',
 'annee des conditions':'conditionsYear','conditions commerciales':'conditions','franco':'franco',
 'commercial':'commercialName','e-mail commercial':'commercialEmail','telephone commercial':'commercialPhone',
 'fonction commercial (ancienne donnee)':'commercialRole','mobile commercial (ancienne donnee)':'commercialMobile',
 'adresse laboratoire':'labAddress','telephone laboratoire':'labPhone','e-mail laboratoire':'labEmail',
 'site internet':'labWebsite','e-mail commandes':'orderEmail','compte client':'customerNumber',
 'informations complementaires':'notes','historique des conditions et du franco':'conditionsArchive'
};

export function parseLaboratoryWorkbook(buffer){
 const [headers,...rows]=parseContactsWorkbook(buffer,{maxRows:100,label:'laboratoires'});
 const keys=headers.map(header=>Object.hasOwn(columns,laboratoryNameKey(header))?columns[laboratoryNameKey(header)]:null);
 if(!keys.includes('name')||!keys.includes('orderMode'))throw Error('Colonnes Laboratoire et Commande requises.');
 const seen=new Set();
 return rows.map((row,index)=>{
  const entry=Object.fromEntries(keys.flatMap((key,i)=>key?[[key,row[i]?.trim()||'']]:[]));
  const name=laboratoryNameKey(entry.name);
  if(!name||seen.has(name))throw Error('Ligne '+(index+2)+' : nom manquant ou laboratoire en double.');
  seen.add(name);
  entry.orderMode=laboratoryNameKey(entry.orderMode);
  const conditionsHistory={};
  if(entry.conditionsArchive){
   const parts=entry.conditionsArchive.split(/\r?\n\r?\n(?=(?:\d{4}|Sans année)\r?\nConditions : )/);
   for(const part of parts){
    const match=/^(\d{4}|Sans année)\r?\nConditions : ?([\s\S]*?)\r?\nFranco : ?([\s\S]*)$/.exec(part);
    if(!match)throw Error('Historique illisible pour '+entry.name+'.');
    const year=match[1]==='Sans année'?null:Number(match[1]);
    conditionsHistory[year??'non-datees']={year,conditions:match[2],franco:match[3]};
   }
  }
  return {...entry,conditionsHistory};
 });
}
