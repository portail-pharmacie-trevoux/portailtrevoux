// Event-only notification settings. The calendar automation scheduler never
// receives this entry, preventing periodic messages when nothing is available.
export const stockAutomationKey='stock-watch:alert-config';
export const stockAutomationId='builtin-stock-return';
export const stockVariables=['produit','ean','grossistes','heure_controle'];
export const defaultStockAutomation=()=>({
 id:stockAutomationId,kind:'stock-return',name:'Retours en stock — produits en tension',enabled:true,revision:1,next:null,
 config:{frequency:'event',text:'Médicament : {produit}\nEAN/CIP : {ean}\nDisponibilité détectée : {grossistes}.\nContrôle : {heure_controle}. Vérifiez la disponibilité avant de commander.',priority:'important',canArchive:true,audience:{mode:'all',userIds:[],serviceIds:[]}}
});
const fail=(status,message)=>Object.assign(Error(message),{status});
export function validateStockAutomation(body){
 const c=body?.config;
 if(typeof body?.name!=='string'||!body.name.trim()||body.name.trim().length>120||typeof body.enabled!=='boolean'||!c||c.frequency!=='event'||c.audience?.mode!=='all'||typeof c.text!=='string'||!c.text.trim()||c.text.length>500||!['normal','important'].includes(c.priority)||typeof c.canArchive!=='boolean')throw fail(400,'Renseignez le nom, le texte (500 caractères maximum) et la priorité de l’alerte.');
 for(const token of c.text.match(/\{[^{}]+\}/g)||[])if(!stockVariables.includes(token.slice(1,-1)))throw fail(400,'Variable inconnue : '+token);
 if(!c.text.includes('{grossistes}')||!c.text.includes('{ean}'))throw fail(400,'Conservez les variables {ean} et {grossistes} pour identifier chaque retour en stock.');
 return {...defaultStockAutomation(),name:body.name.trim(),enabled:body.enabled,config:{...defaultStockAutomation().config,text:c.text.trim(),priority:c.priority,canArchive:c.canArchive}};
}
export async function readStockAutomation(db,{lock=false}={}){
 const row=(await db.query('SELECT value FROM settings WHERE key=$1'+(lock?' FOR UPDATE':''),[stockAutomationKey])).rows[0];
 return row?JSON.parse(row.value):defaultStockAutomation();
}
export async function saveStockAutomation(db,body,{statusOnly=false}={}){
 if(typeof body?.enabled!=='boolean'||!Number.isSafeInteger(body.revision)||body.revision<1)throw fail(400,'État ou version invalide. Actualisez la programmation.');
 const client=await db.connect();
 try{
  await client.query('BEGIN');
  await client.query('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING',[stockAutomationKey,JSON.stringify(defaultStockAutomation())]);
  const before=await readStockAutomation(client,{lock:true});
  if(before.revision!==body.revision)throw fail(409,'Cette programmation a changé. Actualisez-la.');
  const result={...(statusOnly?{...before,enabled:body.enabled}:validateStockAutomation(body)),revision:before.revision+1};
  await client.query('UPDATE settings SET value=$2 WHERE key=$1',[stockAutomationKey,JSON.stringify(result)]);
  await client.query('COMMIT');return result;
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
export function renderStockTemplate(template,variables){
 return template.replace(/\{([^{}]+)\}/g,(_,name)=>String(variables[name]??''));
}
