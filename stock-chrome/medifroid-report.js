// Only rendered, identified controls of the official site are used. No hidden
// endpoints, credentials, cookies, chart coordinates or internal page state.
export function reportLinks(doc=globalThis.document){
 const ids=['2103A0BF','2103A0E6','2103A10F','2103A140'],found={};
 for(const row of doc.querySelectorAll('tr')){
  const idsIn=[...row.querySelectorAll('td')].map(c=>String(c.innerText??c.textContent).trim().replace(/^#/,'').toUpperCase()).filter(x=>ids.includes(x));
  if(idsIn.length!==1)continue;
  const links=[...row.querySelectorAll('a[href]')].map(a=>{try{const u=new URL(a.href,'https://data.medifroid.com');return u.origin==='https://data.medifroid.com'&&u.pathname==='/measurements/rf/report/'&&/^\d+$/.test(u.searchParams.get('id')||'')?u.href:null;}catch{return null;}}).filter(Boolean);
  if(new Set(links).size===1){const id=idsIn[0];if(found[id]&&found[id]!==links[0])found[id]='';else found[id]=links[0];}
 }
 return found;
}
export async function operateReport(id,period,doc=globalThis.document){
 const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').replace(/[’]/g,"'").trim();
 const content=n=>norm(n.innerText??n.textContent);
 const visible=n=>!!n&&n.getClientRects().length>0&&getComputedStyle(n).visibility!=='hidden'&&!n.disabled;
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const poll=async fn=>{for(let i=0;i<30;i++){const value=fn();if(value)return value;await sleep(350);}throw Error('Contrôle Médifroid non reconnu.');};
 const single=(root,selector,label)=>{const list=[...root.querySelectorAll(selector)].filter(n=>visible(n)&&content(n)===label);const lowest=list.filter(n=>!list.some(x=>x!==n&&n.contains(x)));return lowest.length===1?lowest[0]:null;};
 const expected=norm(id+' RF'),scope=String(doc.body.innerText||'').split('\n').map(norm);
 if(!scope.includes(expected))throw Error('Le numéro de sonde de la page ne correspond pas.');
 const labels={'24h':'dernieres 24h','7d':'dernieres 7d','30d':'dernieres 30d'},target=labels[period];
 if(!target)throw Error('Période non reconnue.');
 const periods=["aujourd'hui",...Object.values(labels)];
 const drop=await poll(()=>{const candidates=[...doc.querySelectorAll('button,[role="button"],a.dropdown-toggle')].filter(n=>visible(n)&&periods.includes(content(n)));return candidates.length===1?candidates[0]:null;});
 if(content(drop)!==target){
  drop.click();
  const choice=await poll(()=>single(doc,'a,li,[role="menuitem"],button',target));
  choice.click();
  await poll(()=>[...doc.querySelectorAll('button,[role="button"],a.dropdown-toggle')].some(n=>visible(n)&&content(n)===target));
 }
 // Verify the visible date controls really cover the intended period. The server
 // independently checks the export's own metadata before accepting it.
 const dates=()=>[...doc.querySelectorAll('input')].filter(n=>visible(n)&&/^20\d{2}-\d{2}-\d{2} \d{2}:\d{2}$/.test(n.value)&&!n.value.startsWith('2000-')).map(n=>n.value);
 await poll(()=>{const a=dates();if(a.length!==2)return false;const d=Date.parse(a[1].replace(' ','T')+'Z')-Date.parse(a[0].replace(' ','T')+'Z');return Math.abs(d-({'24h':24,'7d':168,'30d':720}[period])*3600000)<=7200000;});
 await sleep(900);
 const button=await poll(()=>single(doc,'button,a,[role="button"]','telecharger'));button.click();
 const modal=await poll(()=>{const a=[...doc.querySelectorAll('[role="dialog"],.modal,.modal-dialog,.modal-content')].filter(x=>visible(x)&&content(x).includes('xlsx')&&content(x).includes('telecharger'));return a.filter(n=>!a.some(x=>n!==x&&n.contains(x))).length===1?a.filter(n=>!a.some(x=>n!==x&&n.contains(x)))[0]:null;});
 const pick=(type,label)=>{
  const choices=[...modal.querySelectorAll('input[type="'+type+'"]')].filter(n=>{const labels=[...(n.labels||[])].map(content);const near=content(n.closest('label')||n.parentElement);return norm(n.value)===label||labels.includes(label)||near===label;});
  if(choices.length!==1)throw Error('Option '+label+' non reconnue.');
  const input=choices[0];if(!input.checked){const l=input.labels?.[0]||input.closest('label');(l||input).click();}if(!input.checked)throw Error('Option '+label+' non sélectionnée.');
 };
 pick('radio','xlsx');pick('checkbox','inclure les periodes de maintenance');
 const download=await poll(()=>single(modal,'button,a,[role="button"]','telecharger'));download.click();return {ok:true};
}
export function normalizeReportUrl(value){
 try{const u=new URL(value);if(u.origin!=='https://data.medifroid.com'||u.username||u.password||u.pathname!=='/measurements/rf/report/'||u.hash||!/^\d+$/.test(u.searchParams.get('id')||'')||[...u.searchParams.keys()].some(k=>!['id','RecordingStart','RecordingFinish'].includes(k)))return null;return u.href;}catch{return null;}
}
export function matchesDownload(item,job){
 if(!job||job.downloadId!==undefined)return false;
 const basename=String(item.filename||'').split(/[\\/]/).at(-1);
 if(!new RegExp('^'+job.id+'(?:_[^\\\\/]+)?\\.xlsx$','i').test(basename))return false;
 try{
  if(new URL(item.url).origin!=='https://data.medifroid.com')return false;
  if(item.referrer){const a=new URL(item.referrer),b=new URL(job.url);if(a.origin!==b.origin||a.pathname!==b.pathname||a.searchParams.get('id')!==b.searchParams.get('id'))return false;}
 }catch{return false;}
 return true;
}
