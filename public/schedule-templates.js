import {slotKind,workMinutes} from './schedule-model.js';
const week='2000-01-03',days=['Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi','Dimanche'];
const el=(tag,text='',cls='')=>{const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e;};
const button=(text,action,cls='btn')=>{const b=el('button',text,cls);b.type='button';b.onclick=action;return b;};
const offset=i=>'2000-01-'+String(3+i).padStart(2,'0');
export async function renderScheduleTemplates({container,api,isCurrent,onBack,editDay,labels,paintPost}){
 let view=0;const current=v=>isCurrent()&&v===view;
 async function directory(){
  const v=++view;
  container.replaceChildren(el('p','Chargement des semaines types…'));
  try{
   const [templates,{people,weeks}]=await Promise.all([
    api('/api/schedule-templates'),api('/api/schedule-templates/sources')
   ]);
   if(!current(v))return;
   const layout=el('div','','people-workspace');
   const form=el('form','','template-card template-create');
   const status=el('p','','status-line'),list=el('section','','template-card');
   status.setAttribute('role','status');
   const name=el('input'), source=el('select'), weekPicker=el('select'), scope=el('select');
   const field=(title,input)=>{const label=el('label',title,'field');label.append(input);return label;};
   name.required=true;
   name.maxLength=120;
   name.placeholder='Ex. Semaine de garde';
   source.append(new Option('Partir d’une semaine vide','empty'),new Option('Importer une semaine existante','existing'));
   weekPicker.append(new Option('Choisir une semaine',''));
   const date=new Intl.DateTimeFormat('fr-FR',{dateStyle:'long',timeZone:'UTC'});
   for(const week of weeks)weekPicker.append(new Option('Semaine du '+date.format(new Date(week+'T12:00:00Z')),week));
   const weekField=field('Semaine à importer',weekPicker);
   weekField.hidden=true;
   weekPicker.disabled=true;
   source.onchange=()=>{
    const importing=source.value==='existing';
    weekField.hidden=!importing;
    weekPicker.disabled=!importing;
    weekPicker.required=importing;
   };
   scope.append(new Option('Équipe complète',''),...people.map(person=>new Option(person.name,person.id)));
   const save=el('button','Créer la semaine type','btn primary');
   save.type='submit';
   form.append(el('h3','Créer une semaine type'),field('Nom de la semaine type',name),field('Point de départ',source),weekField,field('Collaborateurs',scope),save,status);
   form.onsubmit=async event=>{
    event.preventDefault();
    save.disabled=true;
    try{
     const model=await api('/api/schedule-templates','POST',{
      name:name.value,userId:scope.value?Number(scope.value):null,
      sourceWeek:weekPicker.disabled?null:weekPicker.value
     });
     if(current(v))await open(model.id);
    }catch(error){if(current(v))status.textContent=error.message;}
    finally{save.disabled=false;}
   };
   list.append(el('h3','Semaines types enregistrées'));
   for(const model of templates){
    const row=el('article','','template-card');
    const edit=button('Modifier',()=>open(model.id));
    edit.setAttribute('aria-label','Modifier la semaine type '+model.name);
    row.append(el('strong',model.name),edit);
    list.append(row);
   }
   if(!templates.length)list.append(el('p','Aucune semaine type enregistrée.','field-note'));
   layout.append(form,list);
   container.replaceChildren(...(onBack?[button('Retour aux emplois du temps',onBack)]:[]),layout);
  }catch(error){
   if(current(v))container.replaceChildren(el('p',error.message,'error'),button('Réessayer',directory));
  }
 }
 async function open(id){const v=++view;container.replaceChildren(el('p','Chargement du modèle…'));try{const [model,posts]=await Promise.all([api('/api/schedule-templates/'+id),api('/api/schedule-posts')]);if(!current(v))return;const top=el('div','','schedule-toolbar'),name=el('input'),save=button('Renommer',async()=>{save.disabled=true;try{await api('/api/schedule-templates/'+id,'PUT',{name:name.value,revision:model.revision});await open(id);}catch(e){message.textContent=e.message;save.disabled=false;}}),message=el('p','','status-line');name.value=model.name;name.maxLength=120;name.setAttribute('aria-label','Nom de la semaine type');const backToTemplates=button('Toutes les semaines types',directory);backToTemplates.dataset.portalBack='true';top.append(backToTemplates,name,save);if(onBack)top.append(button('Supprimer le modèle',async()=>{if(!confirm('Supprimer le modèle « '+model.name+' » ? Les plannings datés seront conservés.'))return;try{await api('/api/schedule-templates/'+id,'DELETE',{revision:model.revision});await directory();}catch(e){message.textContent=e.message;}},'btn danger'));
  const table=el('table','','schedule-table'),head=el('thead'),header=el('tr');header.append(el('th','Collaborateur'));days.forEach(d=>header.append(el('th',d)));head.append(header);table.append(head);const body=el('tbody'),entries=new Map(model.entries.map(e=>[e.userId+':'+e.weekday,e]));
  model.people.forEach(person=>{const row=el('tr'),name=el('th',person.name);name.scope='row';const total=days.reduce((sum,d,i)=>sum+workMinutes(entries.get(person.id+':'+i)),0),hours=el('small','Total semaine : '+Math.floor(total/60)+' h '+String(total%60).padStart(2,'0'),'schedule-template-hours');name.append(hours);row.append(name);days.forEach((label,i)=>{const entry=entries.get(person.id+':'+i),cell=el('td'),b=button('',()=>editDay(person,offset(i),entry?{...entry,day:offset(i)}:undefined,{week,people:model.people,posts,revision:model.revision,templateId:id,onChanged:()=>open(id)},{}),'schedule-day '+(entry?.kind||'empty-day'));b.setAttribute('aria-label','Modifier '+person.name+' · '+label+' · semaine type');if(entry){b.append(el('span',labels[entry.kind],'schedule-day-kind'));entry.slots.forEach(([start,end],j)=>{const p=posts.find(p=>p.id===entry.postIds?.[j]),slot=el('span',start+' – '+end+' · '+labels[slotKind(entry,j)]+(p?' · '+p.name:''),'schedule-slot');if(p&&slotKind(entry,j)==='travail')paintPost(slot,p.color);if(entry.comments?.[j])slot.append(el('small',entry.comments[j],'schedule-slot-comment'));b.append(slot);});for(const d of entry.durations||[])b.append(el('span',labels[d.kind]+' · '+Math.floor(d.minutes/60)+' h '+String(d.minutes%60).padStart(2,'0')+(d.comment?' · '+d.comment:''),'schedule-slot '+d.kind));}else b.append(el('span','+'));cell.append(b);row.append(cell);});body.append(row);});table.append(body);const wrap=el('div','','schedule-scroll');wrap.append(table);container.replaceChildren(top,el('h2',model.name+' · semaine type'),el('p','Cliquez sur une journée pour préparer ses créneaux et ses postes. Ce modèle ne modifie aucun planning daté. Les tickets restaurant seront attribués sur les journées datées.','field-note'),message,wrap);
 }catch(e){if(current(v))container.replaceChildren(el('p',e.message,'error'),button('Retour aux modèles',directory));}}
 await directory();
}
