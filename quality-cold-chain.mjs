const tz='Europe/Paris';
const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const localParts=instant=>Object.fromEntries(formatter.formatToParts(instant).map(p=>[p.type,p.value]));
export function parisLocalTime(instant){
 const p=localParts(instant);
 return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute;
}
const failDefault=(status,message)=>Object.assign(Error(message),{status});
export function parseColdChainTime(date,time,fail=failDefault,now=new Date()){
 if(typeof date!=='string'||typeof time!=='string'||!/^20\d{2}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw fail(400,'Renseignez une date et une heure valides.');
 const local=date+'T'+time,base=new Date(local+':00Z');
 if(!Number.isFinite(base.getTime())||base.toISOString().slice(0,16)!==local)throw fail(400,'Date ou heure invalide.');
 // For the 2000–2099 range Paris uses UTC+1 or UTC+2. Verify the civil time
 // rather than silently shifting through a daylight-saving discontinuity.
 const candidates=[60,120].map(offset=>new Date(base.getTime()-offset*60000)).filter(instant=>parisLocalTime(instant)===local);
 if(candidates.length!==1)throw fail(400,'Cette heure est ambiguë ou inexistante en heure de Paris. Choisissez une heure non ambiguë.');
 if(candidates[0].getTime()>now.getTime()+60000)throw fail(400,'La date et l’heure ne peuvent pas être dans le futur.');
 return candidates[0].toISOString();
}
const fields='id,order_source,order_note,received_at,received_by_name,reception_recorded_at,transferred_at,transferred_by_name,transfer_recorded_at';
const validId=value=>typeof value==='string'&&/^[1-9]\d*$/.test(value)&&Number(value)<=2147483647;
const validMonth=value=>typeof value==='string'&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(value);
const validRequestId=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
export function registerQualityColdChain({app,db,auth,ready,csrf,viewUniverse,fail,clock=()=>new Date()}){
 const base='/api/quality/cold-chain';
 const read=[auth,ready,viewUniverse("Outils d'aide à la démarche qualité")],write=[...read,csrf];
 app.get(base,...read,async(req,res)=>{
  const month=req.query.month??parisLocalTime(clock()).slice(0,7);
  if(!validMonth(month))throw fail(400,'Choisissez un mois valide.');
  const [pending,completed]=await Promise.all([
   db.query('SELECT '+fields+' FROM quality_cold_chain WHERE transferred_at IS NULL ORDER BY received_at,id'),
   db.query('SELECT '+fields+" FROM quality_cold_chain WHERE transferred_at>=($1::date::timestamp AT TIME ZONE 'Europe/Paris') AND transferred_at<(($1::date+interval '1 month') AT TIME ZONE 'Europe/Paris') ORDER BY transferred_at DESC,id DESC",[month+'-01'])
  ]);
  res.set('Cache-Control','private, no-store').json({operator:req.auth.name,month,pending:pending.rows,completed:completed.rows});
 });
 app.post(base,...write,async(req,res)=>{
  const b=req.body;
  if(!b||!['grossiste','laboratoire'].includes(b.source)||!validRequestId(b.requestId))throw fail(400,'Choisissez Grossiste ou Laboratoire et validez la réception.');
  if(Object.keys(b).some(key=>!['source','requestId','date','time','note'].includes(key)))throw fail(400,'Champs de réception invalides.');
  if(b.note!==undefined&&(typeof b.note!=='string'||b.note.length>500))throw fail(400,'La précision sur la commande est limitée à 500 caractères.');
  const orderNote=(b.note??'').trim();
  const receivedAt=parseColdChainTime(b.date,b.time,fail,clock());
  const result=await db.query('INSERT INTO quality_cold_chain(request_id,order_source,received_at,received_by,received_by_name,order_note) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(request_id) DO NOTHING RETURNING '+fields,[b.requestId,b.source,receivedAt,req.auth.id,req.auth.name,orderNote]);
  if(result.rows[0])return res.status(201).json(result.rows[0]);
  // A retry after a network interruption must not create a second receipt.
  const prior=(await db.query('SELECT '+fields+' FROM quality_cold_chain WHERE request_id=$1 AND received_by=$2 AND order_source=$3 AND received_at=$4 AND order_note=$5',[b.requestId,req.auth.id,b.source,receivedAt,orderNote])).rows[0];
  if(!prior)throw fail(409,'Cette réception est déjà enregistrée. Actualisez le registre.');
  res.json(prior);
 });
 app.post(base+'/:id/transfer',...write,async(req,res)=>{
  const b=req.body;
  if(!validId(req.params.id)||!b||Object.keys(b).some(key=>!['date','time'].includes(key)))throw fail(400,'Transfert invalide.');
  const transferredAt=parseColdChainTime(b.date,b.time,fail,clock()),id=Number(req.params.id);
  // Only the first successful transfer can finish a receipt, even with simultaneous sessions.
  const row=(await db.query('UPDATE quality_cold_chain SET transferred_at=$2,transferred_by=$3,transferred_by_name=$4,transfer_recorded_at=now() WHERE id=$1 AND transferred_at IS NULL AND received_at<=$2 RETURNING '+fields,[id,transferredAt,req.auth.id,req.auth.name])).rows[0];
  if(!row){
   const existing=(await db.query('SELECT received_at,transferred_at FROM quality_cold_chain WHERE id=$1',[id])).rows[0];
   if(!existing)throw fail(404,'Réception introuvable.');
   if(existing.transferred_at)throw fail(409,'Cette réception a déjà été transférée au frigo. Actualisez le registre.');
   throw fail(400,'Le transfert ne peut pas précéder la réception.');
  }
  res.json(row);
 });
}
