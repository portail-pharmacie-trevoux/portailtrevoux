// Functions are serialized by chrome.scripting into the isolated world.
// Read only rendered text and click only the exact CERP stock information button.
export function inspectStock(provider,ean,allowClick){
 const lines=(document.body?.innerText||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 const normal=x=>x.normalize('NFD').replace(/[\u0300-\u036f\uE000-\uF8FF]/g,'').trim().toLowerCase();
 const text=x=>normal(x||'');
 const result=lines.some(l=>text(l).includes('resultat')&&l.includes(ean));
 const code=lines.filter(l=>l===ean||l===('Code : '+ean)||l===('Code: '+ean));
 if(!result||code.length!==1)return {kind:'waiting'};
 if(provider==='ocp'){
  const positions=lines.flatMap((l,i)=>text(l)==='disponibilite'?[i]:[]);
  if(positions.length!==1)return {kind:'waiting'};
  const value=text(lines[positions[0]+1]);
  if(value==='disponible')return {kind:'available'};
  if(['indisponible','manque transitoire','manque quota','rupture','rupture de stock'].includes(value))return {kind:'unavailable'};
  return {kind:'waiting'};
 }
 if(provider!=='cerp')return {kind:'waiting'};
 // The CERP catalogue result must correspond to the unique CIP AND CERP.
 const partners=[...document.querySelectorAll('a')].filter(a=>a.innerText.trim()==='CERP'||[...a.querySelectorAll('img')].some(i=>i.alt==='CERP'));
 if(partners.length!==1)return {kind:'waiting'};
 const buttons=[...document.querySelectorAll('button')].filter(b=>b.getClientRects().length&&!b.disabled);
 const exact=buttons.filter(b=>[b.getAttribute('aria-label'),b.getAttribute('title'),b.innerText].some(v=>text(v)==='cliquer pour obtenir les informations de disponibilite du produit'));
 if(allowClick&&exact.length===1){exact[0].click();return {kind:'clicked'};}
 // Only an explicit result from that stock-information control counts.
 const status=buttons.map(b=>text(b.innerText)).filter(v=>v==='disponible'||v==='indisponible');
 if(status.length===1)return {kind:status[0]==='disponible'?'available':'unavailable'};
 return {kind:'waiting'};
}
