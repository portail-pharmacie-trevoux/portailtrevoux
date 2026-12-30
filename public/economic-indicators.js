export async function renderEconomicIndicators({container,api,isAdmin,isCurrent}){
  const element=(tag,label='')=>{
    const node=document.createElement(tag);node.textContent=label;return node;
  };
  const button=(label,action)=>{
    const node=element('button',label);node.type='button';node.className='btn';node.onclick=action;return node;
  };
  const format=new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'});
  const percent=new Intl.NumberFormat('fr-FR',{style:'percent',maximumFractionDigits:1,signDisplay:'exceptZero'});
  const monthFormat=new Intl.DateTimeFormat('fr-FR',{month:'long',year:'numeric',timeZone:'UTC'});
  const monthName=value=>monthFormat.format(new Date(value+'-01T00:00:00Z'));
  const offset=(value,months)=>{
    const date=new Date(value+'-01T00:00:00Z');
    date.setUTCMonth(date.getUTCMonth()+months);
    return date.toISOString().slice(0,7);
  };
  const toolbar=element('div');
  toolbar.className='action-row';
  const output=element('div'), status=element('p');
  status.setAttribute('role','status');
  const month=element('select'), comparison=element('select');
  const monthLabel=element('label','Mois analysé '), comparisonLabel=element('label','Comparer avec ');
  monthLabel.append(month);
  comparisonLabel.append(comparison);
  comparison.add(new Option('Le mois précédent','-1'));
  comparison.add(new Option('Le même mois de l’année précédente','-12'));
  toolbar.append(monthLabel,comparisonLabel);
  const rolling=element('section');
  rolling.setAttribute('aria-label','Chiffre d’affaires HT glissant');
  let rows=[],annualReference=null,mdlByMonth={},marketWatch=null;
  const marketWatchDialog=element('dialog');
  marketWatchDialog.setAttribute('aria-label','Recommandations de marché');
  marketWatchDialog.className='people-administration-dialog';
  marketWatchDialog.style.cssText='max-width:min(900px,calc(100% - 32px));max-height:85vh;overflow:auto';
  const dateLabel=value=>value.split('-').reverse().join('/');
  const partial=report=>report&&(report.includesOpenDays||report.period&&(report.period.from.slice(-2)!=='01'||Number(report.period.to.slice(-2))!==new Date(Date.UTC(Number(report.month.slice(0,4)),Number(report.month.slice(5,7)),0)).getUTCDate()));
  function showMarketWatch(rate,label,value,baseline,current,previous){
    marketWatchDialog.replaceChildren();
    const header=element('header');
    const close=button('Fermer',()=>marketWatchDialog.close());
    header.append(element('h2','💡 Recommandations · '+label),close);
    const delta=value-baseline;
    marketWatchDialog.append(header,element('p',monthName(current.month)+' / '+monthName(previous.month)+' : '+format.format(delta/100)+' HT'+(baseline>0?' · '+percent.format(delta/baseline):'')));
    if(partial(current)||partial(previous))marketWatchDialog.append(element('p','Attention : période partielle ou journées non clôturées. Confirmer l’écart à périmètre et durée identiques avant toute décision.'));
    const category=marketWatch?.categories?.[String(rate)];
    if(!category){
      marketWatchDialog.append(element('h3','Diagnostic avant recommandation'),element('p',rate===550||rate===2000?'La veille de marché n’est pas encore disponible. Vérifier les ventes par EAN, le stock et la marge avant de passer une commande.':'Pas de recommandation de marques pour ce taux : vérifier le mix produits, les volumes, la saisonnalité et le classement TVA. Ne pas stimuler la délivrance de médicaments pour un objectif de chiffre.'));
    }else{
      marketWatchDialog.append(element('h3',category.title),element('p','Veille publique actualisée le '+dateLabel(marketWatch.asOf)+' · édition '+marketWatch.edition+'. Les périodes des sources sont indiquées ci-dessous.'),element('p',category.context));
      const grid=element('section');grid.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:12px;margin:12px 0';
      for(const entry of category.items){
        const card=element('article');card.style.cssText='border:1px solid #e6d9ac;border-radius:12px;padding:12px;background:#fff';
        const h=element('h3',entry.brand);h.style.margin='0 0 .4rem';
        const priority=element('strong',entry.priority);priority.style.color='#6b4c00';
        const sourceList=element('p');sourceList.style.fontSize='.86rem';
        for(const id of entry.sources){const source=category.sources.find(item=>item.id===id);if(!source)continue;const link=element('a',source.label);link.href=source.url;link.target='_blank';link.rel='noopener noreferrer';sourceList.append(link,element('br'));}
        card.append(h,priority,element('p',entry.type+' · '+entry.signal),element('p','Action : '+entry.action),sourceList);grid.append(card);
      }
      marketWatchDialog.append(grid,element('h3','Sources et périmètre'));
      const list=element('ul');for(const source of category.sources){const item=element('li'),link=element('a',source.label);link.href=source.url;link.target='_blank';link.rel='noopener noreferrer';item.append(link);list.append(item);}marketWatchDialog.append(list);
    }
    marketWatchDialog.append(element('p','Les familles commerciales ne correspondent pas exactement aux taux de TVA. Vérifier par EAN : ventes en unités, marge HT, stock, prix internet et adéquation au besoin. Les données nationales et les signaux sociaux ne prouvent pas la demande locale. Aucun achat ni changement de prix automatique.'));
    marketWatchDialog.showModal();close.focus();
  }
  const total=record=>record.rates.reduce((sum,row)=>sum+row.cents,0);
  function drawRolling(){
    rolling.replaceChildren();
    if(!rows.length)return;
    const end=rows.reduce((latest,report)=>report.month>latest?report.month:latest,rows[0].month);
    const summarize=(length,end)=>{
      const start=offset(end,1-length);
      const reports=rows.filter(report=>report.month>=start&&report.month<=end);
      const rates=new Map();
      for(const report of reports){
        for(const {rate,cents} of report.rates)rates.set(rate,(rates.get(rate)??0)+cents);
      }
      return {length,start,end,reports,rates};
    };
    const windows=[summarize(6,end),summarize(6,offset(end,-12)),summarize(12,end),summarize(12,offset(end,-12))];
    const comparable=windows.slice(0,2).every(window=>window.reports.length===6);
    const comparableAnnual=windows.slice(2).every(window=>window.reports.length===12);
    const table=element('table');
    const header=table.createTHead().insertRow();
    for(const label of ['CA HT cumulé','6 mois glissants','6 mois / mêmes mois N−1','12 mois glissants','12 mois / mêmes mois N−1']){
      const cell=element('th',label);cell.scope='col';header.append(cell);
    }
    const body=table.createTBody();
    function comparisonCell(label,baseline){
      const cell=element('td');
      if(!baseline){cell.textContent='—';return cell;}
      const [current,reference]=baseline;
      if(reference>0){
        const ratio=current/reference;
        const bar=element('progress');
        bar.max=1;bar.value=Math.max(0,Math.min(1,ratio));
        bar.style.accentColor='#0b7967';
        const detail=percent.format(ratio).replace(/^\+/,'')+' · sur '+format.format(reference/100);
        bar.setAttribute('aria-label',label+' : '+detail);
        cell.append(bar,element('div',detail));
      }else cell.append(element('div','Référence : '+format.format(reference/100)));
      const delta=current-reference;
      cell.append(element('div','Écart '+(delta>0?'+':'')+format.format(delta/100)
        +(reference?' ('+percent.format(delta/Math.abs(reference))+')':'')));
      return cell;
    }
    const add=(label,values,compare=false)=>{
      const row=body.insertRow(),heading=element('th',label);
      heading.scope='row';row.append(heading);
      values.forEach((value,index)=>{
        if(compare&&(index===1||index===3))row.append(comparisonCell(label,value));
        else row.insertCell().textContent=value;
      });
    };
    add('Période',windows.map(window=>monthName(window.start)+' – '+monthName(window.end)));
    add('Mois publiés',windows.map(({length,reports})=>reports.length+' / '+length));
    const money=(value,window)=>window.reports.length?format.format(value/100):'—';
    const totals=windows.map(({reports})=>reports.reduce((sum,report)=>sum+total(report),0));
    add('Total officine',[money(totals[0],windows[0]),comparable?[totals[0],totals[1]]:null,
      money(totals[2],windows[2]),comparableAnnual?[totals[2],totals[3]]:null],true);
    const rates=new Set(windows.flatMap(window=>[...window.rates.keys()]));
    for(const rate of [...rates].sort((a,b)=>a-b)){
      const label=new Intl.NumberFormat('fr-FR').format(rate/100);
      const [current,previous,annual,previousAnnual]=windows.map(window=>window.rates.get(rate)??0);
      add('TVA '+label+' %',[money(current,windows[0]),comparable?[current,previous]:null,
        money(annual,windows[2]),comparableAnnual?[annual,previousAnnual]:null],true);
    }
    const wrapper=element('div');
    wrapper.style.overflowX='auto';wrapper.append(table);
    rolling.append(wrapper);
    if(!comparable)rolling.append(element('p','L’écart sur 6 mois s’affiche lorsque les deux périodes comptent 6 mois publiés.'));
    if(!comparableAnnual)rolling.append(element('p','L’écart sur 12 mois s’affiche lorsque les deux périodes comptent 12 mois publiés.'));
    if(windows.some(({length,reports})=>reports.length<length)){
      rolling.append(element('p','Les cumuls portent sur les mois publiés. Les mois manquants sont exclus.'));
    }
  }
  function draw(){
    output.replaceChildren();
    const current=rows.find(row=>row.month===month.value);
    if(!current){output.append(element('p','Aucun récapitulatif mensuel publié.'));return;}
    const reference=offset(current.month,Number(comparison.value));
    const previous=rows.find(row=>row.month===reference);
    if(!previous)output.append(element('p','Récapitulatif de '+monthName(reference)+' indisponible.'));
    for(const report of [current,previous].filter(Boolean)){
      if(!report.period)continue;
      const lastDay=new Date(offset(report.month,1)+'-01T00:00:00Z');
      lastDay.setUTCDate(0);
      if(report.period.from.slice(-2)!=='01'||Number(report.period.to.slice(-2))!==lastDay.getUTCDate()){
        const dateFormat=new Intl.DateTimeFormat('fr-FR',{timeZone:'UTC'});
        output.append(element('p',monthName(report.month)+' : récapitulatif partiel du '+dateFormat.format(new Date(report.period.from))+' au '+dateFormat.format(new Date(report.period.to))+'.'));
      }
      if(report.includesOpenDays)output.append(element('p',monthName(report.month)+' : journées non clôturées incluses selon le récapitulatif.'));
    }
    const table=element('table');
    const header=table.createTHead().insertRow();
    for(const label of ['Chiffre d’affaires HT',monthName(current.month),monthName(reference),'Écart','Variation']){
      const cell=element('th',label);cell.scope='col';header.append(cell);
    }
    const body=table.createTBody();
    const add=(label,value,baseline,rate=null)=>{
      const row=body.insertRow(),heading=element('th',label);heading.scope='row';row.append(heading);
      const delta=baseline===null?null:value-baseline;
      for(const text of [format.format(value/100),baseline===null?'—':format.format(baseline/100),delta===null?'—':format.format(delta/100)])row.insertCell().textContent=text;
      const change=row.insertCell();
      if(delta===null){
        change.textContent='—';
        return;
      }
      const trend=delta>0?['↑','Hausse','#176647','#e4f4eb']:delta<0?['↓','Baisse','#a02235','#fdebee']:['→','Stable','#435362','#edf0f3'];
      const badge=element('span');
      badge.style.cssText='display:inline-flex;align-items:center;gap:.45rem;padding:.3rem .6rem;border-radius:.65rem;white-space:nowrap;font-weight:700';
      badge.style.color=trend[2];
      badge.style.backgroundColor=trend[3];
      const arrow=element('span',trend[0]);
      arrow.setAttribute('aria-hidden','true');
      arrow.style.fontSize='1.25em';
      badge.append(arrow,element('span',baseline?trend[1]+' '+percent.format(delta/Math.abs(baseline)):trend[1]));
      if(!baseline&&delta)badge.title='Pourcentage indisponible : CA de référence nul.';
      change.append(badge);
      if(rate!==null&&delta<0&&baseline>0){
        const idea=button('💡',()=>showMarketWatch(rate,label,value,baseline,current,previous));
        idea.className='btn small economic-market-watch';idea.title='Consulter les recommandations pour '+label;
        idea.setAttribute('aria-label',idea.title);idea.setAttribute('aria-haspopup','dialog');
        idea.style.cssText='margin-left:.5rem;padding:.3rem .6rem;border:1px solid #e1ba54;background:#fff5d5;border-radius:.65rem;min-width:40px;min-height:40px;vertical-align:middle';
        change.append(idea);
      }
    };
    add('Total officine',total(current),previous?total(previous):null);
    const rates=new Set([...current.rates,...(previous?.rates||[])].map(row=>row.rate));
    const forRate=(record,rate)=>record?.rates.find(row=>row.rate===rate)?.cents??0;
    const mdlLabels=['CA total SMR','Génériques','MDL < 0,82 €','0,82 € à 1,91 €','1,91 € à 22,90 €','22,90 € à 150,00 €','150,00 € à 450,00 €','450,00 € à 468,97 €','468,97 € à 1 930,00 €','MDL > 1 930,00 €'];
    if(mdlByMonth[current.month])rates.add(210);
    for(const rate of [...rates].sort((a,b)=>a-b)){
      add('TVA '+new Intl.NumberFormat('fr-FR').format(rate/100)+' %',forRate(current,rate),previous?forRate(previous,rate):null,rate);
      if(rate!==210||!mdlByMonth[current.month])continue;
      const disclosure=element('details');
      disclosure.append(element('summary','Détail MDL · '+monthName(current.month)));
      const table=element('table');
      table.setAttribute('aria-label','Détail MDL');
      const header=table.createTHead().insertRow();
      for(const heading of ['Tranche','Montant','Part du CA total SMR']){
        const column=element('th',heading);
        column.scope='col';
        header.append(column);
      }
      const total=mdlByMonth[current.month][0];
      const percent=new Intl.NumberFormat('fr-FR',{style:'percent',minimumFractionDigits:2,maximumFractionDigits:2});
      const detailBody=table.createTBody();
      mdlByMonth[current.month].forEach((amount,index)=>{
        const detailRow=detailBody.insertRow(),label=element('th',mdlLabels[index]);
        label.scope='row';
        detailRow.append(label);
        detailRow.insertCell().textContent=format.format(amount);
        detailRow.insertCell().textContent=total>0?percent.format(amount/total):'—';
      });
      disclosure.append(table);
      const cell=body.insertRow().insertCell();
      cell.colSpan=5;
      cell.append(disclosure);
    }
    const wrapper=element('div');wrapper.style.overflowX='auto';wrapper.append(table);output.append(wrapper);
  }
  async function load(selected){
    const [data,reference,mdl]=await Promise.all([api('/api/economic-indicators'),api('/api/economic-indicators?reference=2025'),api('/api/economic-indicators?detail=mdl')]);
    mdlByMonth=mdl;
    annualReference=reference;
    if(!isCurrent())return;
    rows=data;month.replaceChildren(...rows.map(row=>new Option(monthName(row.month),row.month)));
    if(rows.some(row=>row.month===selected))month.value=selected;
    month.disabled=comparison.disabled=!rows.length;
    drawRolling();
    draw();
  }
  month.onchange=comparison.onchange=draw;

  if(isAdmin){
    const dialog=element('dialog');dialog.className='people-administration-dialog';
    dialog.setAttribute('aria-label','Administration des indicateurs économiques');
    const header=element('header');
    header.append(element('h2','Administration'),button('Fermer',()=>dialog.close()));
    const form=element('form'), period=element('input'), file=element('input'), report=element('p'), preview=element('div');
    period.type='month';period.required=true;
    file.type='file';file.accept='application/pdf,.pdf';file.required=true;
    report.setAttribute('role','status');
    const periodLabel=element('label','Mois du récapitulatif '),fileLabel=element('label','Récapitulatif de caisse PDF ');
    periodLabel.append(period);fileLabel.append(file);
    const analyze=element('button','Vérifier le PDF');analyze.className='btn primary';
    form.append(periodLabel,fileLabel,analyze,report,preview);
    form.oninput=()=>{preview.replaceChildren();report.textContent='';};
    form.onsubmit=async event=>{
      event.preventDefault();preview.replaceChildren();
      const pdf=file.files[0], selectedMonth=period.value;
      if(!pdf||pdf.size>20*1024*1024){report.textContent='Choisissez un PDF de 20 Mo maximum.';return;}
      analyze.disabled=period.disabled=file.disabled=true;
      report.textContent='Lecture du récapitulatif…';
      try{
        const fileData=await new Promise((resolve,reject)=>{
          const reader=new FileReader();
          reader.onload=()=>resolve(String(reader.result).split(',')[1]);
          reader.onerror=()=>reject(Error('Lecture du PDF impossible.'));
          reader.readAsDataURL(pdf);
        });
        const result=await api('/api/economic-indicators/preview','POST',{month:selectedMonth,fileData});
        if(!isCurrent())return;
        report.textContent='Vérifiez les montants extraits avant publication.';
        const amounts=element('ul');
        if(result.period){
          const {from,to}=result.period;
          if(from.slice(0,7)!==selectedMonth||to.slice(0,7)!==selectedMonth)throw Error('La période du PDF ne correspond pas au mois sélectionné.');
          const lastDay=new Date(offset(selectedMonth,1)+'-01T00:00:00Z');
          lastDay.setUTCDate(0);
          const formatDate=new Intl.DateTimeFormat('fr-FR',{timeZone:'UTC'});
          amounts.append(element('li','Période du PDF : '+formatDate.format(new Date(from))+' au '+formatDate.format(new Date(to))));
          if(from.slice(-2)!=='01'||Number(to.slice(-2))!==lastDay.getUTCDate())amounts.append(element('li','Ce récapitulatif ne couvre pas le mois entier.'));
        }
        if(result.includesOpenDays)amounts.append(element('li','Le PDF indique que des journées non clôturées sont incluses.'));
        amounts.append(element('li','Total HT : '+format.format(total(result)/100)));
        for(const row of result.rates)amounts.append(element('li','TVA '+row.rate/100+' % : '+format.format(row.cents/100)));
        const publish=button('Publier le mois',async()=>{
          const replace=rows.some(row=>row.month===selectedMonth);
          if(replace&&!confirm('Remplacer les chiffres publiés pour '+monthName(selectedMonth)+' ?'))return;
          publish.disabled=true;
          try{
            await api('/api/economic-indicators','PUT',{month:selectedMonth,rates:result.rates,period:result.period,includesOpenDays:result.includesOpenDays,replace});
            if(!isCurrent())return;
            await load(selectedMonth);
            dialog.close();form.reset();preview.replaceChildren();
            status.textContent='Récapitulatif publié pour '+monthName(selectedMonth)+'.';
          }catch(error){report.textContent=error.message;}finally{publish.disabled=false;}
        });
        preview.append(amounts,publish);
      }catch(error){if(isCurrent())report.textContent=error.message;}
      finally{analyze.disabled=period.disabled=file.disabled=false;}
    };
    const reference=element('details');
    reference.append(element('summary','Référence annuelle 2025'));
    const referenceForm=element('form');
    const inputs=[0,210,550,1000,2000].map(rate=>{
      const label=element('label','CA HT TVA '+rate/100+' % ');
      const input=element('input');input.type='number';input.min='0';input.step='0.01';input.required=true;
      label.append(input);referenceForm.append(label);
      return {rate,input};
    });
    const saveReference=element('button','Enregistrer la référence 2025');
    saveReference.className='btn primary';
    const referenceStatus=element('p');
    referenceStatus.setAttribute('role','status');
    referenceForm.append(saveReference,referenceStatus);
    referenceForm.onsubmit=async event=>{
      event.preventDefault();
      saveReference.disabled=true;
      try{
        annualReference=await api('/api/economic-indicators','PUT',{referenceYear:2025,rates:inputs.map(({rate,input})=>({rate,cents:Math.round(input.valueAsNumber*100)}))});
        drawRolling();
        referenceStatus.textContent='Référence annuelle enregistrée.';
      }catch(error){referenceStatus.textContent=error.message;}finally{saveReference.disabled=false;}
    };
    reference.append(referenceForm);
    const deletion=element('details');
    deletion.append(element('summary','Supprimer des mois'));
    const choices=element('div');
    choices.style.cssText='max-height:14rem;overflow:auto';
    const deleteStatus=element('p');
    deleteStatus.setAttribute('role','status');
    let deleting=false;
    const selectedMonths=()=>[...choices.querySelectorAll('input:checked')].map(input=>input.value);
    const remove=button('Supprimer les mois sélectionnés',async()=>{
      const months=selectedMonths();
      if(deleting||!months.length||!confirm('Supprimer définitivement les récapitulatifs suivants ?\\n'+months.map(monthName).join(', ')))return;
      deleting=true;
      remove.disabled=true;
      for(const input of choices.querySelectorAll('input'))input.disabled=true;
      try{
        await api('/api/economic-indicators','DELETE',{months});
        if(!isCurrent())return;
        deleteStatus.textContent=months.length===1?'Mois supprimé.':'Mois supprimés.';
        rows=rows.filter(row=>!months.includes(row.month));
        const selected=month.value;
        month.replaceChildren(...rows.map(row=>new Option(monthName(row.month),row.month)));
        if(rows.some(row=>row.month===selected))month.value=selected;
        month.disabled=comparison.disabled=!rows.length;
        drawRolling();
        draw();
        refreshChoices();
      }catch(error){deleteStatus.textContent=error.message;}
      finally{
        deleting=false;
        for(const input of choices.querySelectorAll('input'))input.disabled=false;
        remove.disabled=!selectedMonths().length;
      }
    });
    remove.classList.add('danger');
    const refreshChoices=()=>{
      choices.replaceChildren();
      for(const row of rows){
        const label=element('label');
        label.style.display='block';
        const check=element('input');
        check.type='checkbox';
        check.value=row.month;
        label.append(check,' '+monthName(row.month));
        choices.append(label);
      }
      if(!rows.length)choices.append(element('p','Aucun mois publié.'));
      remove.disabled=true;
    };
    choices.onchange=()=>{remove.disabled=deleting||!selectedMonths().length;};
    deletion.append(choices,remove,deleteStatus);
    dialog.append(header,form,reference,deletion);
    const admin=button('Administration',()=>{
      for(const {rate,input} of inputs){
        const row=annualReference?.rates.find(entry=>entry.rate===rate);
        input.value=row?String(row.cents/100):'';
      }
      if(!deleting){deleteStatus.textContent='';refreshChoices();}
      dialog.showModal();
    });
    admin.classList.add('admin-menu-trigger');
    admin.setAttribute('aria-haspopup','dialog');
    toolbar.append(admin,dialog);
  }
  container.replaceChildren(rolling,toolbar,status,output,marketWatchDialog);
  // Market intelligence is independent of the financial calculation; an offline source never hides the CA.
  const research=api('/api/economic-indicators/market-watch').then(data=>{marketWatch=data;}).catch(()=>{});
  try{await load();}catch(error){if(isCurrent())status.textContent=error.message;}
  await research;
}
