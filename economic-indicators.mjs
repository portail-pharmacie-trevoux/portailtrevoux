import {readEconomicReport} from './economic-report-pdf.mjs';

const prefix='economic_turnover:';
const annualKey='economic_turnover_reference:2025';
const referenceRates=[0,210,550,1000,2000];
const validMonth=value=>typeof value==='string'&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(value);

export function registerEconomicIndicators({app,db,auth,ready,admin,csrf,fail,uploadParser,editUniverse,marketWatchReader}){
  const manage=editUniverse?editUniverse('Indicateurs économiques'):admin;
  const readAccess=(req,res,next)=>{
    if(req.auth.role==='admin'||req.auth.rights?.includes('Indicateurs économiques'))return next();
    return next(fail(403,'Accès aux indicateurs économiques non autorisé.'));
  };
  if(marketWatchReader)app.get('/api/economic-indicators/market-watch',auth,ready,readAccess,async(req,res)=>{
    res.set('Cache-Control','private, no-store').json(await marketWatchReader());
  });
  app.get('/api/economic-indicators',auth,ready,readAccess,async(req,res)=>{
    if(req.query.detail==='mdl'){
      const records=JSON.parse(process.env.PORTAIL_ECONOMIC_MDL_MONTHLY||'{}');
      const months=Object.entries(records).filter(([month,amounts])=>
        validMonth(month)&&month>='2026-08'&&Array.isArray(amounts)&&amounts.length===10&&amounts.every(Number.isFinite));
      return res.set('Cache-Control','private, no-store').json(Object.fromEntries(months));
    }
    if(req.query.reference==='2025'){
      const {rows}=await db.query('SELECT value FROM settings WHERE key=$1',[annualKey]);
      return res.set('Cache-Control','private, no-store').json(rows[0]?JSON.parse(rows[0].value):null);
    }
    const {rows}=await db.query('SELECT substring(key FROM $2::int) AS month,value FROM settings WHERE left(key,$2::int-1)=$1 ORDER BY key DESC',[prefix,prefix.length+1]);
    const reports=new Map(rows.map(({month,value})=>[month,value==='null'?null:{month,...JSON.parse(value)}]));
    const openingBalance=JSON.parse(process.env.PORTAIL_ECONOMIC_TURNOVER_2025||'{}');
    for(const [month,amounts] of Object.entries(openingBalance)){
      if(!/^2025-(?:0[1-9]|10)$/.test(month)||reports.has(month)||!Array.isArray(amounts)||
        amounts.length!==referenceRates.length||!amounts.every(Number.isSafeInteger))continue;
      const lastDay=new Date(Date.UTC(2025,Number(month.slice(5)),0)).toISOString().slice(0,10);
      reports.set(month,{
        month,
        rates:referenceRates.map((rate,index)=>({rate,cents:amounts[index]})),
        period:{from:month+'-01',to:lastDay},
        includesOpenDays:false
      });
    }
    res.set('Cache-Control','private, no-store').json([...reports.values()].filter(Boolean).sort((a,b)=>b.month.localeCompare(a.month)));
  });
  app.post('/api/economic-indicators/preview',auth,ready,manage,csrf,uploadParser,async(req,res)=>{
    const {month,fileData}=req.body||{};
    if(!validMonth(month))throw fail(400,'Choisissez le mois du récapitulatif.');
    let report;
    try{report=await readEconomicReport(fileData);}
    catch(error){throw fail(422,error.message);}
    if(!report.period||[report.period.from,report.period.to].some(date=>date.slice(0,7)!==month)){
      throw fail(422,'La période du PDF doit correspondre au mois sélectionné.');
    }
    res.set('Cache-Control','private, no-store').json(report);
  });
  app.delete('/api/economic-indicators',auth,ready,manage,csrf,async(req,res)=>{
    const {months}=req.body||{};
    if(!Array.isArray(months)||months.length===0||months.length>120||!months.every(validMonth)){
      throw fail(400,'Sélectionnez de 1 à 120 mois valides.');
    }
    const keys=[...new Set(months)].sort().map(month=>prefix+month);
    // Keep an empty marker so a deleted month cannot reappear from the source balance.
    await db.query(`INSERT INTO settings(key,value)
      SELECT key,'null' FROM unnest($1::text[]) AS months(key)
      ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value`,[keys]);
    res.set('Cache-Control','private, no-store').json({ok:true});
  });
  app.put('/api/economic-indicators',auth,ready,manage,csrf,async(req,res)=>{
    const {month,rates,replace,period,includesOpenDays,referenceYear}=req.body||{};
    if(referenceYear===2025){
      if(!Array.isArray(rates)||rates.length!==referenceRates.length||
        rates.some(row=>!row||!referenceRates.includes(row.rate)||!Number.isSafeInteger(row.cents)||row.cents<0||row.cents>100000000000)||
        new Set(rates.map(row=>row.rate)).size!==referenceRates.length)throw fail(400,'Référence annuelle invalide.');
      const reference={rates:rates.map(({rate,cents})=>({rate,cents}))};
      await db.query('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[annualKey,JSON.stringify(reference)]);
      return res.set('Cache-Control','private, no-store').json(reference);
    }
    if(!validMonth(month)||!Array.isArray(rates)||!rates.length||rates.length>50||
      rates.some(row=>!row||!Number.isInteger(row.rate)||row.rate<0||row.rate>10000||!Number.isSafeInteger(row.cents)||Math.abs(row.cents)>100000000000)||
      new Set(rates.map(row=>row.rate)).size!==rates.length)throw fail(400,'Récapitulatif mensuel invalide.');
    const dates=[period?.from,period?.to];
    const validDate=date=>typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&date.slice(0,7)===month&&
      Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;
    if(!dates.every(validDate)||dates[0]>dates[1])throw fail(400,'Période du récapitulatif invalide.');
    const report={rates:rates.map(({rate,cents})=>({rate,cents})).sort((a,b)=>a.rate-b.rate),
      period:{from:dates[0],to:dates[1]},includesOpenDays:includesOpenDays===true};
    const result=await db.query('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value WHERE $3::boolean OR settings.value=\'null\' RETURNING key',
      [prefix+month,JSON.stringify(report),replace===true]);
    if(!result.rows.length)throw fail(409,'Ce mois est déjà chargé. Confirmez son remplacement.');
    res.set('Cache-Control','private, no-store').json({month,...report});
  });
}
