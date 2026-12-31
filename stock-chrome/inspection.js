// Functions are serialized by chrome.scripting into the isolated world.
// Read only rendered text and click only the exact CERP stock information button.
export function inspectStock(provider,ean,allowClick){
 const lines=(document.body?.innerText||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 const normal=x=>x.normalize('NFD').replace(/[\u0300-\u036f\uE000-\uF8FF]/g,'').trim().toLowerCase();
 const text=x=>normal(x||'');
 const result=lines.some(l=>text(l).includes('resultat')&&l.includes(ean));
 if(provider==='ocp'){
  const code=lines.filter(l=>l===ean||l===('Code : '+ean)||l===('Code: '+ean));
  if(!result||code.length!==1)return {kind:'waiting'};
  const positions=lines.flatMap((l,i)=>text(l)==='disponibilite'?[i]:[]);
  if(positions.length!==1)return {kind:'waiting'};
  const value=text(lines[positions[0]+1]);
  if(value==='disponible')return {kind:'available'};
  if(['indisponible','manque transitoire','manque quota','rupture','rupture de stock'].includes(value))return {kind:'unavailable'};
  return {kind:'waiting'};
 }
 if(provider!=='cerp'||!/^\d{13}$/.test(ean)||!result)return {kind:'waiting'};
 const visible=el=>!!el.getClientRects().length;
 const exactCode=raw=>(raw.match(/(?<!\d)\d{13}(?!\d)/g)||[]);
 // The product CIP can be directly followed by its name on a single line.
 // Find the narrowest ancestor which contains the product's CIP, not the search heading.
 const productOf=row=>{
  for(let el=row;el&&el!==document.body;el=el.parentElement){
   const raw=el.innerText||'';
   if(raw.split(/\r?\n/).some(l=>text(l).includes('resultat')&&l.includes(ean)))return null;
   const codes=exactCode(raw);
   if(codes.length)return codes.length===1&&codes[0]===ean?el:null;
  }
  return null;
 };
 // Identify only CERP within the corresponding offer; never the header or sidebar filters.
 const isCerp=row=>{
  const names=(row.innerText||'').split(/\r?\n/).map(text);
  if(names.includes('cerp'))return true;
  const labels=new Set(['cerp','cerp astera','logo cerp','logo cerp astera','cerp logo']);
  // The actual WeBuy header has a CERP image #logoExternalApp.logo. An exact
  // image source match in the offer (not simply a logo elsewhere) is also evidence.
  const headerSources=new Set([...document.querySelectorAll('img#logoExternalApp.logo')].filter(visible).map(img=>img.getAttribute('src')).filter(Boolean));
  return [...row.querySelectorAll('img')].some(img=>{
   if(!visible(img))return false;
   if([img.getAttribute('alt'),img.getAttribute('title'),img.getAttribute('aria-label')].some(value=>labels.has(text(value))))return true;
   // Some partner logos are only identified by their filename. Never use the page domain or the search filters.
   const src=img.getAttribute('src')||'';
   if(!src)return false;
   if(headerSources.size===1&&headerSources.has(src))return true;
   if(src.startsWith('data:'))return false;
   try{
    const name=decodeURIComponent(new URL(src,'https://example.invalid').pathname.split('/').pop()||'');
    return /^(?:(?:logo[-_ ]?)?cerp(?:[-_ ]astera)?|cerp[-_ ]logo)\.(?:svg|png|jpe?g|gif|webp)$/i.test(name);
   }catch{return false;}
  });
 };
 // The class and exact title below are the observed stock-only control in WeBuy (ART415).
 const cells=[...document.querySelectorAll('.result-item-availability-value')].filter(cell=>{
  if(!visible(cell))return false;
  const detail=cell.closest('.result-item-detail');
  if(!detail)return false;
  // Limit partner matching to the same single offer, even when the detail wraps multiple offers.
  for(let row=cell.parentElement||detail;row;row=row.parentElement){
   if(row.querySelectorAll('.result-item-availability-value').length!==1)return false;
   if(isCerp(row))return !!productOf(row);
   if(row===detail)break;
  }
  return false;
 });
 if(cells.length!==1)return {kind:'waiting'};
 const cell=cells[0];
 const statusArea=cell.querySelector('.result-search-item')||cell;
 const statuses=(statusArea.innerText||'').split(/\r?\n/).map(text).filter(v=>v==='disponible'||v==='indisponible');
 if(statuses.length===1)return {kind:statuses[0]==='disponible'?'available':'unavailable'};
 if(statuses.length)return {kind:'waiting'};
 const buttons=[...cell.querySelectorAll('button.result-item-available[type="button"]')].filter(b=>visible(b)&&!b.disabled&&
  text(b.getAttribute('title'))==='cliquer pour obtenir les informations de disponibilite du produit'&&
  /^getInfoProduit\s*\(/.test((b.getAttribute('onclick')||'').trim())&&!!b.querySelector('i.fa-circle-question'));
 if(allowClick&&buttons.length===1){buttons[0].click();return {kind:'clicked'};}
 return {kind:'waiting'};
}
