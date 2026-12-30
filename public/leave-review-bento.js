const element=(tag,text='',cls='')=>{
  const node=document.createElement(tag);node.textContent=text;node.className=cls;return node;
};
const date=value=>new Date(value+'T12:00:00Z');
const iso=value=>value.toISOString().slice(0,10);
const format=value=>date(value).toLocaleDateString('fr-FR',{timeZone:'UTC'});
const endOfWeek=value=>{const day=date(value);day.setUTCDate(day.getUTCDate()+6);return iso(day);};
const weekOf=value=>{const day=date(value);day.setUTCDate(day.getUTCDate()-(day.getUTCDay()+6)%7);return iso(day);};
const parts={full:'journée entière',morning:'matin',afternoon:'après-midi'};
const button=(label,action,cls='btn small')=>{const b=element('button',label,cls);b.type='button';b.onclick=action;return b;};

export async function mountLeaveReview(panel){
  const root=element('section','','leave-review-bento');
  const notice=element('p','Chargement des demandes…');notice.setAttribute('role','status');
  const weeks=element('div');
  const toolbar=element('div','','leave-review-actions');
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const picker=element('input');picker.type='date';picker.value=panel.dataset.leaveRequestDay||today;
  const dateLabel=element('label','Choisir une date ');dateLabel.append(picker);
  const pendingOnly=element('input');pendingOnly.type='checkbox';
  const pendingLabel=element('label');pendingLabel.append(pendingOnly,' Demandes en attente uniquement');
  let selectedWeek=weekOf(picker.value),loadedRows=null;
  const changeWeek=offset=>{
    const day=date(selectedWeek);day.setUTCDate(day.getUTCDate()+offset*7);
    picker.value=iso(day);selectDate();
  };
  function selectDate(){
    if(!picker.value||!Number.isFinite(date(picker.value).getTime()))return;
    selectedWeek=weekOf(picker.value);
    if(loadedRows)draw(loadedRows);
  }
  picker.onchange=selectDate;
  pendingOnly.onchange=()=>{if(loadedRows)draw(loadedRows);};
  toolbar.style.flexWrap='wrap';toolbar.style.alignItems='center';
  toolbar.append(button('← Semaine précédente',()=>changeWeek(-1)),button('Cette semaine',()=>{picker.value=today;selectDate();}),button('Semaine suivante →',()=>changeWeek(1)),dateLabel,pendingLabel);
  root.append(toolbar,notice,weeks);
  panel.querySelector('.module-review-form')?.replaceWith(root);
  const request=async(path,payload)=>{
    const response=await fetch(path,payload?{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(payload)}:{});
    const body=await response.json();
    if(!response.ok)throw Error(body.error||'Opération indisponible.');
    return body;
  };
  let csrf,user,busy=false;
  function draw(rows){
    const week=selectedWeek;
    const items=rows.filter(row=>['pending','approved'].includes(row.status)&&row.start_date<=endOfWeek(week)&&row.end_date>=week);
    weeks.replaceChildren();
    {
      const block=element('section');
      block.append(element('h4','Semaine du '+format(week)+' au '+format(endOfWeek(week))));
      const grid=element('div','','leave-review-grid');
      const [pending,approved,application]=['Demandes de congés','Congés validés','Application sur l’emploi du temps'].map(label=>{
        const box=element('section','','leave-review-column');box.append(element('h5',label));grid.append(box);return box;
      });
      items.sort((a,b)=>a.start_date.localeCompare(b.start_date)||a.name.localeCompare(b.name,'fr'));
      const icon=(glyph,label,action,color)=>{
        const control=button(glyph,action,'leave-flow-icon '+color);
        control.setAttribute('aria-label',label);control.title=label;return control;
      };
      for(const row of items){
        const card=element('article','','leave-review-card leave-flow-card');
        const details=element('div','','leave-flow-details');
        details.append(element('strong',row.name),element('p',row.leave_type),element('p',format(row.start_date)+' ('+parts[row.start_part]+') → '+format(row.end_date)+' ('+parts[row.end_part]+')'));
        if(row.comment)details.append(element('p',row.comment));
        const actions=element('div','','leave-flow-actions');
        const url='/api/leave-requests/'+row.id;
        const perform=async(operation,success)=>{
          if(busy)return;busy=true;
          for(const control of actions.querySelectorAll('button'))control.disabled=true;
          try{
            if(await operation()===false)return;
            await refresh();
            notice.textContent=success;
            panel.dispatchEvent(new Event('leave-planning-changed',{bubbles:true}));
          }catch(error){notice.textContent=error.message;}
          finally{busy=false;for(const control of actions.querySelectorAll('button'))control.disabled=false;}
        };
        const cancelApproved=()=>perform(async()=>{
          if(!confirm('Annuler définitivement le congé de '+row.name+' ? Le collaborateur en sera informé dans la Messagerie.'))return false;
          await request(url+'/cancel-approved',{revision:row.revision});
        },'Congé annulé définitivement. Le collaborateur a été informé.');
        if(row.status==='pending'){
          pending.append(card);
          const approve=icon('→','Valider la demande de '+row.name,()=>perform(async()=>{
            if(!confirm('Valider la demande de '+row.name+' et lui envoyer un message de confirmation ?'))return false;
            await request(url+'/review',{status:'approved',note:'',revision:row.revision});
          },'Demande validée. Confirmation envoyée dans la Messagerie.'),'green');
          const refusal=element('form','','leave-flow-refusal');refusal.hidden=true;
          const note=element('textarea');note.rows=3;note.maxLength=400;note.placeholder='Motif du refus (facultatif)';
          const noteLabel=element('label','Commentaire envoyé au collaborateur');noteLabel.append(note);
          const submit=element('button','Confirmer le refus','btn small danger');submit.type='submit';
          refusal.onsubmit=async event=>{
            event.preventDefault();submit.disabled=true;
            try{await perform(()=>request(url+'/review',{status:'refused',note:note.value.trim(),revision:row.revision}),'Demande refusée. Réponse envoyée dans la Messagerie.');}
            finally{submit.disabled=false;}
          };
          refusal.append(noteLabel,submit,button('Annuler',()=>{refusal.hidden=true;},'btn small'));
          const refuse=icon('×','Refuser la demande de '+row.name,()=>{refusal.hidden=!refusal.hidden;if(!refusal.hidden)note.focus();},'red');
          actions.append(approve,refuse);card.append(details,actions,refusal);
        }else if(!row.planning_applied){
          approved.append(card);
          actions.append(icon('→','Intégrer le congé de '+row.name+' dans l’emploi du temps',()=>perform(async()=>{
            const preview=await request(url+'/integration-preview?boundary=13%3A30');
            const count=preview.days.filter(day=>day.changed).length;
            if(!confirm('Intégrer les créneaux existants de '+row.name+' en congés ? '+count+' jour(s) seront modifiés. Les jours sans créneau restent inchangés. Coupure des demi-journées : 13 h 30.'))return false;
            await request(url+'/integrate',{revision:preview.revision,boundary:'13:30',weekRevisions:preview.weekRevisions});
          },'Congé intégré à l’emploi du temps.'),'green'));
          actions.append(icon('×','Annuler le congé validé de '+row.name,cancelApproved,'red'));
          card.append(details,actions);
        }else{
          application.append(card);card.classList.add('leave-flow-applied');
          const choice=element('div','','leave-flow-refusal');choice.hidden=true;
          const restore=button('Restaurer les créneaux seulement',async()=>{
            restore.disabled=cancel.disabled=true;
            try{await perform(()=>request(url+'/remove-integration',{revision:row.revision}),'Créneaux d’origine restaurés. Le congé reste validé.');}
            finally{restore.disabled=cancel.disabled=false;}
          },'btn small');
          const cancel=button('Restaurer et annuler le congé',async()=>{
            restore.disabled=cancel.disabled=true;
            try{await cancelApproved();}finally{restore.disabled=cancel.disabled=false;}
          },'btn small danger');
          choice.append(element('strong','Retirer du planning'),restore,cancel,button('Fermer',()=>{choice.hidden=true;},'btn small'));
          actions.append(icon('←','Retirer l’intégration et restaurer les créneaux de '+row.name,()=>{choice.hidden=!choice.hidden;if(!choice.hidden)restore.focus();},'red'));
          card.append(actions,details,choice);
        }
      }
      if(pending.childElementCount===1)pending.append(element('p','Aucune demande en attente.'));
      if(approved.childElementCount===1)approved.append(element('p','Aucun congé validé en attente d’intégration.'));
      if(application.childElementCount===1)application.append(element('p','Aucun congé intégré cette semaine.'));
      if(pendingOnly.checked){approved.remove();application.remove();grid.style.gridTemplateColumns='minmax(0,1fr)';}
      block.append(grid);weeks.append(block);
    }
  }
  async function refresh(){loadedRows=await request('/api/leave-requests?scope=team');if(root.isConnected)draw(loadedRows);}
  try{
    const session=await request('/api/me');csrf=session.csrf;user=session.user;
    if(user.role!=='admin'){notice.textContent='Rubrique réservée à l’administration.';return;}
    panel.addEventListener('leave-requests-refresh',async()=>{try{await refresh();}catch(error){notice.textContent=error.message;}});
    panel.addEventListener('leave-request-created',async()=>{
      try{
        picker.value=panel.dataset.leaveRequestDay;
        selectDate();
        await refresh();
        notice.textContent='Demande créée et en attente de validation.';
      }catch(error){notice.textContent=error.message;}
    });
    await refresh();notice.textContent=panel.dataset.leaveRequestDay?'Demande créée et en attente de validation.':'';
  }catch(error){notice.textContent=error.message;}
}
