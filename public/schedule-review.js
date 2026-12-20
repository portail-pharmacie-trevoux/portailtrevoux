import {renderScheduleDay} from './schedule-day.js?v=20261201-planning';
import {showScheduleMenu,mountSchedulePosts} from './schedule-tools.js?v=20261201-planning';

const localDate = new Intl.DateTimeFormat('en-CA', {
  timeZone:'Europe/Paris', year:'numeric', month:'2-digit', day:'2-digit'
});
const dayHeading = new Intl.DateTimeFormat('fr-FR', {
  weekday:'short', day:'numeric', month:'short', timeZone:'UTC'
});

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

export function mountScheduleReview(panels,{api,user,root,editScheduleDay,paintSchedulePost,scheduleLabels}) {
  const byName = name => panels.find(entry => entry.name === name).panel;
  const find = (panel, name) => panel.querySelector('[data-field="'+name+'"]');
  const today = localDate.format(new Date());
  const views = [
    {name:'Jour', field:'Date', value:today, current:'Aujourd’hui'},
    {name:'Semaine', field:'Semaine', value:isoWeek(dateAt(today)), current:'Cette semaine'},
    {name:'Mois', field:'Mois', value:today.slice(0,7), current:'Ce mois'}
  ];
  for (const view of views) {
    const panel = byName(view.name), picker = find(panel, view.field);
    picker.value = view.value;
    const toolbar = element('div', '', 'module-review-nav');
    const output = element('div', '', 'module-review-table');
    let requestId=0;
    const redraw = async () => {
      const currentRequest=++requestId;
      output.replaceChildren();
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
            onMeal:async(person,enabled)=>{
              await api('/api/schedule/'+monday+'/meal-ticket','POST',{userId:person.id,day,enabled,revision:team.revision});
              if(timeline.isConnected&&requestId===currentRequest){
                const scrollTop=timeline.querySelector('.schedule-timeline-scroll')?.scrollTop??0;
                await redraw();
                const updated=output.querySelector('.schedule-timeline-scroll');
                if(updated&&requestId===currentRequest+1)updated.scrollTop=scrollTop;
              }
            },
            onError:error=>{if(timeline.isConnected)status.textContent=error.message;},
            isCurrent:()=>timeline.isConnected&&requestId===currentRequest
          });
        }catch(error){if(currentRequest===requestId&&root.isConnected)output.replaceChildren(element('p',error.message,'error'));}
      } else if (view.name === 'Semaine') {
        const monday = weekMonday(picker.value);
        const dates = Array.from({length:7}, (_, i) => dayHeading.format(moveDay(monday,i)));
        output.append(table(['Collaborateur', ...dates, 'Total heures', 'Tickets restaurant'], 'Aucun horaire saisi.'));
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
    if(view.name==='Jour'){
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
