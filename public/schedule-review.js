import {mountWeekImport} from './schedule-week-import.js?v=1';
import {renderScheduleDay,mealIcon} from './schedule-day.js?v=20261223-week-meals';
import {showScheduleMenu,mountSchedulePosts} from './schedule-tools.js?v=20261201-planning';
import {workMinutes} from './schedule-model.js';
import {mountWeeklyComparison,formatWeeklyHours} from './schedule-week-comparison.js?v=3';

const localDate = new Intl.DateTimeFormat('en-CA', {
  timeZone:'Europe/Paris', year:'numeric', month:'2-digit', day:'2-digit'
});
const dayHeading = new Intl.DateTimeFormat('fr-FR', {
  weekday:'short', day:'numeric', month:'short', timeZone:'UTC'
});

const fullDayHeading = new Intl.DateTimeFormat('fr-FR', {dateStyle:'full', timeZone:'UTC'});
const weekDateHeading = new Intl.DateTimeFormat('fr-FR', {dateStyle:'long', timeZone:'UTC'});

function periodHeading(view, value) {
  if(view==='Jour')return fullDayHeading.format(dateAt(value));
  const monday=weekMonday(value),sunday=moveDay(monday,6);
  const number=Number(value.split('-W')[1]);
  return 'Semaine '+number+' · du '+weekDateHeading.format(monday)+' au '+weekDateHeading.format(sunday);
}

function element(tag, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

function button(text, click) {
  const node = element('button', text, 'btn small');
  node.type = 'button';
  node.onclick = click;
  return node;
}

function dateAt(value) {
  return new Date(value+'T12:00:00Z');
}

function moveDay(date, offset) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate()+offset);
  return next;
}

function isoWeek(date) {
  const thursday = moveDay(date, 3-((date.getUTCDay()+6)%7));
  const year = thursday.getUTCFullYear();
  const week = Math.ceil(((thursday-dateAt(year+'-01-01'))/86400000+1)/7);
  return year+'-W'+String(week).padStart(2,'0');
}

function weekMonday(value) {
  const [year, week] = value.split('-W');
  const fourth = dateAt(year+'-01-04');
  return moveDay(fourth, (Number(week)-1)*7-(fourth.getUTCDay()+6)%7);
}

function table(headers, empty) {
  const rows = element('table', '', 'schedule-table');
  const headings = rows.createTHead().insertRow();
  for (const label of headers) {
    const th = element('th', label);
    th.scope = 'col';
    headings.append(th);
  }
  const placeholder = rows.createTBody().insertRow().insertCell();
  placeholder.colSpan = headers.length;
  placeholder.textContent = empty;
  return rows;
}

// Capture the input before module-review moves it into the navigation toolbar.
export function createScheduleDayNavigator(panels) {
  const dayView=panels.find(entry=>entry.name==='Jour');
  const dayPicker=dayView.panel.querySelector('[data-field="Date"]');
  return day=>{
    dayPicker.value=day;
    dayView.button.click();
    dayPicker.dispatchEvent(new Event('change'));
    dayPicker.focus();
  };
}

export function mountScheduleReview(panels,{api,user,root,editScheduleDay,paintSchedulePost,scheduleLabels}) {
  const openScheduleDay=createScheduleDayNavigator(panels);
  const byName = name => panels.find(entry => entry.name === name).panel;
  const find = (panel, name) => panel.querySelector('[data-field="'+name+'"]');
  const today = localDate.format(new Date());
  const views = [
    {name:'Jour', field:'Date', value:today, current:'Aujourd’hui'},
    {name:'Semaine', field:'Semaine', value:isoWeek(dateAt(today)), current:'Cette semaine'},
    {name:'Mois', field:'Mois', value:today.slice(0,7), current:'Ce mois'}
  ];
  let weekSaving=false;
  let movingPerson=false;
  const comparisonByWeek=new Map();
  function personOrderControls(person,people,status){
    const controls=element('span','','schedule-order-controls');
    if(user.role!=='admin'||root.dataset.scheduleScope!=='team')return controls;
    const index=people.findIndex(entry=>entry.id===person.id);
    for(const [direction,offset,arrow,label] of [['up',-1,'↑','Monter'],['down',1,'↓','Descendre']]){
      const neighbor=people[index+offset];
      const move=button(arrow,async()=>{
        if(movingPerson||!neighbor)return;
        movingPerson=true;
        move.disabled=true;
        try{
          await api('/api/schedule/people-order','POST',{userId:person.id,neighborId:neighbor.id,direction});
          root.dispatchEvent(new Event('schedule-people-reordered'));
        }catch(error){status.textContent=error.message;}
        finally{movingPerson=false;move.disabled=false;}
      });
      move.disabled=!neighbor;
      move.title=label+' '+person.name;
      move.setAttribute('aria-label',move.title);
      controls.append(move);
    }
    return controls;
  }
  for (const view of views) {
    const panel = byName(view.name), picker = find(panel, view.field);
    picker.value = view.value;
    const title = panel.querySelector('h3');
    const toolbar = element('div', '', 'module-review-nav');
    const output = element('div', '', 'module-review-table');
    let requestId=0;
    if(user.role==='admin'&&view.name!=='Mois'){
      const feedback=element('p','','field-note');
      feedback.setAttribute('role','status');
      const publish=button('Publier la semaine',async()=>{
        if(!picker.value||weekSaving)return;
        const monday=weekMonday(view.name==='Jour'?isoWeek(dateAt(picker.value)):picker.value);
        const week=monday.toISOString().slice(0,10);
        weekSaving=true;
        publish.disabled=true;
        feedback.textContent='';
        try{
          const data=await api('/api/schedule?week='+week+'&scope=team');
          if(!root.isConnected)return;
          if(!data.canEdit)throw new Error('Vous ne pouvez pas publier cette semaine.');
          if(data.publishedAt&&!data.unpublishedChanges){
            feedback.textContent='Cette semaine est déjà publiée.';
            return;
          }
          if(!confirm('Publier le planning de toute l’équipe du '+dayHeading.format(monday)+' au '+dayHeading.format(moveDay(monday,6))+' ?'))return;
          await api('/api/schedule/'+week+'/publish','POST',{revision:data.revision});
          feedback.textContent='Planning publié. L’équipe peut le consulter.';
          await redraw();
          root.dispatchEvent(new Event(view.name==='Jour'?'schedule-day-written':'schedule-week-written'));
        }catch(error){feedback.textContent=error.message;}
        finally{weekSaving=false;publish.disabled=false;}
      });
      panel.querySelector('.module-review-admin-actions').append(publish,feedback);
    }
    const redraw = async () => {
      const currentRequest=++requestId;
      output.replaceChildren();
      if(view.name!=='Mois'){
        title.textContent=picker.value?periodHeading(view.name,picker.value):view.name;
      }
      if (!picker.value) return;
      if (view.name === 'Jour') {
        const day=picker.value;
        const monday=weekMonday(isoWeek(dateAt(day))).toISOString().slice(0,10);
        const status=element('p','Chargement du planning…','field-note');
        status.setAttribute('role','status');output.append(status);
        try{
          const [team,posts]=await Promise.all([api('/api/schedule?week='+monday+'&scope=team'),api('/api/schedule-posts')]);
          if(currentRequest!==requestId||!root.isConnected)return;
          const mine=root.dataset.scheduleScope==='mine';
          const data={...team,posts,presencePeople:team.people,presenceEntries:team.entries,reviewDay:true,onChanged:redraw};
          if(mine){data.people=team.people.filter(person=>person.id===user.id);data.entries=team.entries.filter(entry=>entry.userId===user.id);}
          const timeline=element('div');status.textContent='';output.replaceChildren(timeline,status);
          renderScheduleDay({
            container:timeline,data,day,canEdit:user.role==='admin'&&team.canEdit===true,
            isAdmin:user.role==='admin',userId:user.id,labels:scheduleLabels,paintPost:paintSchedulePost,editDay:editScheduleDay,
            showMenu:showScheduleMenu,
            orderControls:person=>personOrderControls(person,team.people,status),
            onMeal:async(person,enabled)=>{
              await api('/api/schedule/'+monday+'/meal-ticket','POST',{userId:person.id,day,enabled,revision:team.revision});
              if(timeline.isConnected&&requestId===currentRequest){
                const scrollTop=timeline.querySelector('.schedule-timeline-scroll')?.scrollTop??0;
                await redraw();
                root.dispatchEvent(new Event('schedule-day-written'));
                const updated=output.querySelector('.schedule-timeline-scroll');
                if(updated&&requestId===currentRequest+1)updated.scrollTop=scrollTop;
              }
            },
            onError:error=>{if(timeline.isConnected)status.textContent=error.message;},
            isCurrent:()=>timeline.isConnected&&requestId===currentRequest
          });
        }catch(error){if(currentRequest===requestId&&root.isConnected)output.replaceChildren(element('p',error.message,'error'));}
      } else if (view.name === 'Semaine') {
        const monday=weekMonday(picker.value);
        const days=Array.from({length:7},(_,i)=>moveDay(monday,i).toISOString().slice(0,10));
        const week=days[0],scope=root.dataset.scheduleScope==='mine'?'mine':'team';
        const status=element('p','Chargement du planning…','field-note');
        status.setAttribute('role','status');
        output.append(status);
        const current=()=>currentRequest===requestId&&root.isConnected;
        try{
          const [data,posts,templates]=await Promise.all([
            api('/api/schedule?week='+week+'&scope='+scope),api('/api/schedule-posts'),
            user.role==='admin'?api('/api/schedule-templates'):Promise.resolve([])
          ]);
          if(!current())return;
          const editable=user.role==='admin'&&data.canEdit===true;
          status.textContent='';
          const controls=[];
          const save=async(path,payload,message)=>{
            if(weekSaving||!current())return;
            weekSaving=true;
            const disabled=controls.map(control=>control.disabled);
            controls.forEach(control=>control.disabled=true);
            try{
              await api('/api/schedule/'+week+path,'POST',{...payload,revision:data.revision});
              if(current()){
                await redraw();
                if(requestId===currentRequest+1)output.querySelector('[role=status]').textContent=message;
                root.dispatchEvent(new Event('schedule-week-written'));
              }
            }catch(error){
              if(current())status.textContent=error.message;
              throw error;
            }finally{
              weekSaving=false;
              controls.forEach((control,i)=>control.disabled=disabled[i]);
            }
          };
          if(editable){
            const actions=element('div','','module-review-nav'),label=element('label','Semaine type ');
            const model=element('select');
            model.append(new Option('Choisir un modèle',''));
            for(const template of templates)model.append(new Option(template.name,String(template.id)));
            label.append(model);
            const locked=Object.values(data.lockedDays||{}).some(Boolean);
            const apply=button('Coller la semaine type',async()=>{
              const template=templates.find(item=>String(item.id)===model.value);
              if(!template||locked||weekSaving)return;
              if(!confirm('Coller « '+template.name+' » dans le brouillon de la semaine du '+dayHeading.format(monday)+' ? Le modèle remplacera les journées des collaborateurs concernés. Leurs tickets restaurant et heures réalisées seront remis à zéro. La version publiée ne change qu’à la prochaine publication.'))return;
              try{
                await save('/apply-template',{templateId:template.id,templateRevision:template.revision},'Semaine type collée dans le brouillon.');
              }catch{}
            });
            model.disabled=locked||!templates.length;
            apply.disabled=true;
            model.onchange=()=>{apply.disabled=!model.value||locked;};
            controls.push(model,apply);
            actions.append(label,apply);
            if(locked)actions.append(element('p','Une journée est verrouillée. Dévalidez-la avant de coller un modèle.','field-note'));
            else if(!templates.length)actions.append(element('p','Aucun modèle enregistré.','field-note'));
            if(!locked&&scope==='team'&&!data.draftEntryCount&&!data.publishedAt){
              mountWeekImport(actions,{api,week,isCurrent:current,onImported:async r=>{
                await redraw();const label=output.querySelector('[role=status]');if(label)label.textContent=r.imported+' journées importées dans le brouillon. Rien n’a été publié.';
                root.dispatchEvent(new Event('schedule-week-written'));
              }});
            }
            output.append(actions);
          }
          const grid=table(['Collaborateur',...days.map(day=>dayHeading.format(dateAt(day))),'Total de la semaine'],'Aucun collaborateur dans cette vue.');
          days.forEach((day,index)=>{
            const header=grid.tHead.rows[0].cells[index+1];
            const openDay=button(header.textContent,()=>openScheduleDay(day));
            openDay.setAttribute('aria-label','Afficher le planning du '+fullDayHeading.format(dateAt(day)));
            header.replaceChildren(openDay);
          });
          const body=grid.tBodies[0];
          if(data.people.length)body.replaceChildren();
          const entries=new Map(data.entries.map(entry=>[entry.userId+':'+entry.day,entry]));
          const postById=new Map(posts.map(post=>[post.id,post]));
          const hours=formatWeeklyHours,comparisonRows=[];
          for(const person of data.people){
            const row=body.insertRow(),name=element('th',person.name);
            name.scope='row';name.append(personOrderControls(person,data.people,status));row.append(name);
            let total=0,tickets=0;
            for(const day of days){
              const cell=row.insertCell(),entry=entries.get(person.id+':'+day);
              if(day===today)cell.classList.add('schedule-today');
              const slots=element('div','','schedule-day '+(entry?.kind||'empty-day'));
              if(entry){
                slots.append(element('span',scheduleLabels[entry.kind]||entry.kind,'schedule-day-kind'));
                for(const [index,[start,end]] of (entry.slots||[]).entries()){
                  const kind=entry.slotKinds?.[index]||entry.kind,post=postById.get(entry.postIds?.[index]);
                  const item=element('span',start+' – '+end+' · '+(scheduleLabels[kind]||kind)+(post?' · '+post.name:''),'schedule-slot '+kind);
                  if(post&&kind==='travail')paintSchedulePost(item,post.color);
                  if(entry.comments?.[index]){item.title=entry.comments[index];item.tabIndex=0;}
                  slots.append(item);
                }
                for(const item of entry.durations||[])slots.append(element('span',(scheduleLabels[item.kind]||item.kind)+' · '+hours(item.minutes),'schedule-slot '+item.kind));
              }else slots.append(element('span','—'));
              cell.append(slots);
              total+=workMinutes(entry);
              if(entry?.mealTicket)tickets++;
              if(editable){
                const label=element('label','','schedule-meal-ticket'),check=element('input');
                check.type='checkbox';check.checked=!!entry?.mealTicket;check.disabled=!!data.lockedDays?.[day];
                check.setAttribute('aria-label','Ticket restaurant · '+person.name+' · '+dayHeading.format(dateAt(day)));
                label.title='Ticket restaurant';label.append(check,mealIcon());cell.append(label);
                controls.push(check);
                check.onchange=async()=>{
                  if(weekSaving){check.checked=!!entry?.mealTicket;return;}
                  try{await save('/meal-ticket',{userId:person.id,day,enabled:check.checked},'Ticket restaurant enregistré.');}
                  catch{check.checked=!!entry?.mealTicket;}
                };
              }else if(entry?.mealTicket)cell.append(mealIcon('schedule-meal-mark'));
            }
            const totalCell=row.insertCell();totalCell.className='schedule-total';
            totalCell.append(element('span',hours(total)),element('small',tickets+' ticket'+(tickets>1?'s':'')));
            comparisonRows.push({cell:totalCell,userId:person.id,total});
          }
          if(user.role==='admin')mountWeeklyComparison({
            header:grid.tHead.rows[0].cells[8],rows:comparisonRows,templates,api,isCurrent:current,
            weekNumber:Number(isoWeek(monday).split('-W')[1]),weekStart:week,
            selectedId:comparisonByWeek.get(week),onSelection:id=>comparisonByWeek.set(week,id)
          });
          output.append(grid);
        }catch(error){if(current())status.textContent=error.message;}
      } else {
        output.append(table(['Collaborateur','Heures','Congés','Autres absences','Tickets restaurant'], 'Aucun planning à récapituler pour ce mois.'));
      }
    };
    const advance = offset => {
      if (!picker.value) return;
      if (view.name === 'Mois') {
        const date = dateAt(picker.value+'-01');
        date.setUTCMonth(date.getUTCMonth()+offset);
        picker.value = date.toISOString().slice(0,7);
      } else if (view.name === 'Semaine') {
        picker.value = isoWeek(moveDay(weekMonday(picker.value),7*offset));
      } else {
        picker.value = moveDay(dateAt(picker.value),offset).toISOString().slice(0,10);
      }
      redraw();
    };
    toolbar.append(button('← Précédent',()=>advance(-1)),button(view.current,()=>{
      picker.value = view.value;
      redraw();
    }),button('Suivant →',()=>advance(1)));
    picker.onchange = redraw;
    root.addEventListener('leave-planning-changed',redraw);
    if(view.name!=='Mois')root.addEventListener('schedule-people-reordered',redraw);
    if(view.name==='Semaine'){
      root.addEventListener('schedule-scope-change',redraw);
      root.addEventListener('schedule-day-written',redraw);
    }
    if(view.name==='Jour'){
      root.addEventListener('schedule-week-written',redraw);
      root.addEventListener('schedule-scope-change',redraw);
      root.addEventListener('schedule-posts-change',redraw);
      panel.querySelector('.module-review-table')?.remove();
    }
    panel.append(toolbar,output);
    redraw();
  }
  const templatePanel=byName('Semaines types');
  const templateContent=element('div');
  templatePanel.querySelector('.module-review-form')?.replaceWith(templateContent);
  if(user?.role==='admin')void import('./schedule-templates.js?v=20261202-templates').then(({renderScheduleTemplates})=>
    renderScheduleTemplates({container:templateContent,api,isCurrent:()=>root.isConnected,
      editDay:editScheduleDay,labels:scheduleLabels,paintPost:paintSchedulePost})
  ).catch(error=>templateContent.replaceChildren(element('p',error.message,'error')));
  const postPanel=byName('Postes');
  const postContent=element('div');
  postPanel.querySelector('.module-review-form')?.replaceWith(postContent);
  if(user?.role==='admin')void mountSchedulePosts({api,container:postContent,onChanged:()=>root.dispatchEvent(new Event('schedule-posts-change'))});
  const editor = byName('Créneau');
  find(editor,'Jour').value = today;
  const slots = element('div');
  const add = button('Ajouter un créneau', addSlot);
  function addSlot() {
    if (slots.children.length >= 10) return;
    const row = element('div', '', 'module-review-form schedule-review-slot');
    for (const [label, type] of [['Début','time'],['Fin','time'],['Poste','text'],['Commentaire','text']]) {
      const field = element('label',label,'field');
      const input = element('input');
      input.type = type;
      if (type === 'time') {
        input.min = '07:30';
        input.max = '21:30';
      }
      field.append(input);
      row.append(field);
    }
    row.append(button('Retirer le créneau',()=>{
      row.remove();
      add.disabled = false;
    }));
    slots.append(row);
    add.disabled = slots.children.length >= 10;
  }
  editor.append(element('h4','Créneaux de la journée'),slots,add);
  addSlot();
  find(byName('Publication'),'Semaine').value = views[1].value;
  find(byName('Publication'),'État').value = 'Brouillon';
}
