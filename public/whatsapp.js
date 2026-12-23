export function whatsappNumber(value){const raw=String(value||'').trim();if(!raw||!/^[+\d().\s-]+$/.test(raw))return null;let number=raw.replace(/[().\s-]/g,'');if(/^0[1-9]\d{8}$/.test(number))number='33'+number.slice(1);else if(number.startsWith('00'))number=number.slice(2);else if(number.startsWith('+'))number=number.slice(1);if(!/^[1-9]\d{7,14}$/.test(number)||(/^0/.test(raw)&&!raw.startsWith('00')&&!/^0[1-9]\d{8}$/.test(raw.replace(/[().\s-]/g,''))))return null;return number;}
const el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;n.className=cls;return n;};
const groupId='whatsapp-pharmacy-group';

export function whatsappGroupUrl(value){
 let url;
 try{url=new URL(String(value||'').trim());}catch{return null;}
 if(url.origin!=='https://chat.whatsapp.com'||url.username||url.password||!/^\/[A-Za-z0-9_-]{10,64}\/?$/.test(url.pathname))return null;
 return url.origin+url.pathname.replace(/\/$/,'');
}

export function setupWhatsApp({button,status,api,getUser}){
 const owner=getUser()?.id;
 let data=null;
 const current=()=>getUser()?.id===owner;
 const group=()=>whatsappGroupUrl(data?.links?.find(item=>item.id===groupId)?.url);
 function refreshLabel(){
  if(!current())return;
  button.disabled=false;
  button.title='Groupe WhatsApp de la pharmacie';
  status.textContent=group()?'Groupe de la pharmacie':'Groupe à configurer';
 }
 async function load(){
  const result=await api('/api/quick-links');
  if(current())data=result;
  refreshLabel();
 }
 refreshLabel();
 void load().catch(()=>{if(current())status.textContent='Groupe indisponible';});
 button.onclick=async()=>{
  if(!current())return;
  const dialog=el('dialog','','whatsapp-dialog'),title=el('h3','WhatsApp · Groupe de la pharmacie');
  const body=el('div'),message=el('p','Chargement du groupe…','field-note'),close=el('button','Fermer','btn');
  message.setAttribute('role','status');
  close.type='button';close.onclick=()=>dialog.close();
  dialog.append(title,body,message,close);
  document.body.append(dialog);
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.showModal();
  try{await load();}catch(error){if(dialog.isConnected)message.textContent=error.message;return;}
  if(!current()||!dialog.isConnected)return;
  message.textContent='';
  function draw(){
   body.replaceChildren();
   const url=group();
   if(url){
    const link=el('a','Ouvrir le groupe WhatsApp','btn primary');
    link.href=url;link.target='_blank';link.rel='noopener noreferrer';
    body.append(link,el('p','Utilisez votre compte WhatsApp sur cet appareil, puis rédigez et envoyez votre message dans le groupe.','field-note'));
   }else body.append(el('p','Le lien du groupe doit être renseigné par un administrateur.','field-note'));
   if(getUser()?.role!=='admin')return;
   const settings=el('details'),form=el('form'),label=el('label','Lien d’invitation du groupe', 'field'),input=el('input'),save=el('button','Enregistrer le lien','btn');
   input.type='url';input.required=true;input.placeholder='https://chat.whatsapp.com/…';input.value=url||'';
   save.type='submit';label.append(input);form.append(label,save);
   settings.append(el('summary',url?'Modifier le lien du groupe':'Configurer le groupe'),form);
   settings.open=!url;body.append(settings);
   form.onsubmit=async event=>{
    event.preventDefault();
    const href=whatsappGroupUrl(input.value);
    if(!href){message.textContent='Renseignez un lien d’invitation WhatsApp valide (chat.whatsapp.com).';return;}
    save.disabled=true;
    try{
     const item={id:groupId,name:'WhatsApp · Groupe de la pharmacie',url:href,imageUrl:''};
     const links=[...data.links];
     const index=links.findIndex(link=>link.id===groupId);
     if(index===-1)links.push(item);else links[index]=item;
     const result=await api('/api/quick-links','PUT',{revision:data.revision,links});
     if(!current()||!dialog.isConnected)return;
     data=result;refreshLabel();draw();message.textContent='Lien enregistré.';
    }catch(error){message.textContent=error.message;}
    finally{save.disabled=false;}
   };
  }
  draw();
 };
}
