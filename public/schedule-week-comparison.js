import {workMinutes} from './schedule-model.js';

// Only the named A/B reference weeks, not an arbitrary template or a copy operation.
export function weekComparisonChoices(templates){
 const choices=[];
 for(const model of templates){
  const match=String(model.name||'').trim().match(/^(?:(?:semaine(?:\s+type)?|sem\.?)\s*[-:–]?\s*)?([ab])$/i);
  if(match)choices.push({id:String(model.id),letter:match[1].toUpperCase()});
 }
 return choices.sort((a,b)=>a.letter.localeCompare(b.letter)).map(choice=>({
  ...choice,label:'Sem. '+choice.letter+(choices.filter(other=>other.letter===choice.letter).length>1?' · #'+choice.id:'')
 }));
}

// ISO week parity, except the pharmacy's confirmed historical reference for 2026-W53.
// Never choose an unrelated or ambiguous reference automatically.
export function defaultWeekComparisonId(choices,weekNumber,weekStart){
 if(!Number.isInteger(weekNumber)||weekNumber<1||weekNumber>53)return '';
 const letter=weekNumber===53&&weekStart==='2026-12-28'?'B':weekNumber%2?'A':'B';
 const matching=choices.filter(choice=>choice.letter===letter);
 return matching.length===1?matching[0].id:'';
}

// No entry in the reference means "not entered", not a zero-hour contract.
export function templateWorkTotals(model){
 const ids=new Set((model.people||[]).map(person=>String(person.id))), totals=new Map();
 for(const entry of model.entries||[]){
  const id=String(entry.userId);
  if(!ids.has(id))continue;
  totals.set(id,(totals.get(id)||0)+workMinutes(entry));
 }
 return totals;
}
export function formatWeeklyHours(value){
 const minutes=Math.abs(value);
 return Math.floor(minutes/60)+' h'+(minutes%60?' '+String(minutes%60).padStart(2,'0'):'');
}
export function formatWeeklyDifference(value){
 return (value>0?'+ ':value<0?'− ':'')+formatWeeklyHours(value);
}

// Read-only comparison. Discard responses for an earlier selector value or an
// earlier rendering of the week; do not touch the live plan or the template.
export function mountWeeklyComparison({header,rows,templates,api,isCurrent,weekNumber,weekStart,selectedId,onSelection=()=>{}}){
 const choices=weekComparisonChoices(templates),select=document.createElement('select');
 select.className='schedule-week-comparison-select';
 select.setAttribute('aria-label','Semaine type de comparaison');
 select.title='Écart : heures du planning affiché moins heures de la semaine type. Toutes les absences sont exclues.';
 const addOption=(label,value)=>{const option=document.createElement('option');option.textContent=label;option.value=value;select.append(option);};
 addOption(choices.length?'Comparer à…':'Aucun modèle A/B','');
 for(const choice of choices)addOption(choice.label,choice.id);
 select.disabled=!choices.length;
 header.append(select);
 const noteFor=rows.map(({cell,userId,total})=>{
  const note=document.createElement('div'),delta=document.createElement('span'),basis=document.createElement('small');
  note.className='schedule-week-comparison';note.hidden=true;note.append(delta,basis);cell.append(note);
  return {note,delta,basis,userId,total};
 });
 let generation=0;
 const update=async()=>{
  const request=++generation,id=select.value;
  const choice=choices.find(c=>c.id===id);
  onSelection(choice?id:'');
  for(const row of noteFor){
   row.note.hidden=!choice;row.note.removeAttribute('data-difference');row.delta.textContent=choice?'Calcul…':'';row.basis.textContent='';
  }
  if(!choice)return;
  try{
   const model=await api('/api/schedule-templates/'+encodeURIComponent(choice.id));
   if(!isCurrent()||request!==generation)return;
   if(String(model.id)!==choice.id)throw Error('Modèle inattendu');
   const planned=templateWorkTotals(model);
   for(const row of noteFor){
    const expected=planned.get(String(row.userId));
    if(expected===undefined){row.delta.textContent='Non renseigné';row.basis.textContent='Semaine type';continue;}
    const difference=row.total-expected;
    row.note.dataset.difference=difference<0?'negative':difference>0?'positive':'zero';
    row.delta.textContent='Écart : '+formatWeeklyDifference(difference);
    row.basis.textContent='Prévu : '+formatWeeklyHours(expected);
   }
  }catch{
   if(!isCurrent()||request!==generation)return;
   for(const row of noteFor){row.delta.textContent='Indisponible';row.basis.textContent='Semaine type';}
  }
 };
 select.onchange=update;
 const initialId=selectedId??defaultWeekComparisonId(choices,weekNumber,weekStart);
 select.value=choices.some(c=>c.id===String(initialId))?String(initialId):'';
 if(select.value)void update();
 return select;
}
