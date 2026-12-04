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
  let rows=[];
  const total=record=>record.rates.reduce((sum,row)=>sum+row.cents,0);
  function drawRolling(){
    rolling.replaceChildren();
    if(!rows.length)return;
    const end=rows.reduce((latest,report)=>report.month>latest?report.month:latest,rows[0].month);
    const windows=[6,12].map(length=>{
      const start=offset(end,1-length);
      const reports=rows.filter(report=>report.month>=start&&report.month<=end);
      const rates=new Map();
      for(const report of reports){
        for(const {rate,cents} of report.rates)rates.set(rate,(rates.get(rate)??0)+cents);
      }
      return {length,start,reports,rates};
    });
    const table=element('table');
    const header=table.createTHead().insertRow();
    for(const label of ['CA HT cumulé','6 mois glissants','12 mois glissants']){
      const cell=element('th',label);cell.scope='col';header.append(cell);
    }
    const body=table.createTBody();
    function add(label,values){
      const row=body.insertRow(),heading=element('th',label);
      heading.scope='row';row.append(heading);
      for(const value of values)row.insertCell().textContent=value;
    }
    add('Période',windows.map(window=>monthName(window.start)+' – '+monthName(end)));
    add('Mois publiés',windows.map(({length,reports})=>reports.length+' / '+length));
    add('Total officine',windows.map(({reports})=>format.format(reports.reduce((sum,report)=>sum+total(report),0)/100)));
    const rates=new Set(windows.flatMap(window=>[...window.rates.keys()]));
    for(const rate of [...rates].sort((a,b)=>a-b)){
      const label=new Intl.NumberFormat('fr-FR').format(rate/100);
      add('TVA '+label+' %',windows.map(window=>window.rates.has(rate)?format.format(window.rates.get(rate)/100):'—'));
    }
    const wrapper=element('div');
    wrapper.style.overflowX='auto';wrapper.append(table);
    rolling.append(wrapper);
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
    const add=(label,value,baseline)=>{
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
    };
    add('Total officine',total(current),previous?total(previous):null);
    const rates=new Set([...current.rates,...(previous?.rates||[])].map(row=>row.rate));
    const forRate=(record,rate)=>record?.rates.find(row=>row.rate===rate)?.cents??0;
    for(const rate of [...rates].sort((a,b)=>a-b))add('TVA '+new Intl.NumberFormat('fr-FR').format(rate/100)+' %',forRate(current,rate),previous?forRate(previous,rate):null);
    const wrapper=element('div');wrapper.style.overflowX='auto';wrapper.append(table);output.append(wrapper);
  }
  async function load(selected){
    const data=await api('/api/economic-indicators');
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
    dialog.append(header,form);
    const admin=button('Administration',()=>dialog.showModal());
    admin.classList.add('admin-menu-trigger');
    admin.setAttribute('aria-haspopup','dialog');
    toolbar.append(admin,dialog);
  }
  container.replaceChildren(rolling,toolbar,status,output);
  try{await load();}catch(error){if(isCurrent())status.textContent=error.message;}
}
