import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {registerNews} from '../news.mjs';
import {ensureScalingoSentMessageSchema} from '../scripts/ensure-scalingo-sent-message-schema.mjs';

const fail=(status,message)=>Object.assign(Error(message),{status});
test('Messages envoyés : seul l’auteur masque sa copie, sans toucher aux destinataires',async t=>{
  const app=express(),messages=[{id:12,sender_id:2,text:'Information équipe',sender_hidden_at:null},{id:13,sender_id:3,text:'Autre message',sender_hidden_at:null},{id:14,sender_id:null,text:'Rappel automatique',sender_hidden_at:null}];
  const recipients=[{message_id:12,user_id:3,seen:true,archived:true},{message_id:12,user_id:4,seen:false,archived:false},{message_id:12,user_id:2,seen:false,archived:false}];
  const before=structuredClone(recipients);let actor={id:2,role:'employee'},writes=0;
  const auth=(req,res,next)=>{if(!actor)return next(fail(401,'Connexion requise'));req.auth=actor;next();};
  const pass=(req,res,next)=>next(),csrf=(req,res,next)=>req.get('x-csrf-token')==='valid'?next():next(fail(403,'CSRF'));
  const db={query:async(sql,args)=>{
    if(sql.startsWith('UPDATE team_messages')){
      ++writes;
      assert.match(sql,/SET sender_hidden_at=COALESCE\(sender_hidden_at,now\(\)\) WHERE id=\$1 AND sender_id=\$2 RETURNING id$/);
      const message=messages.find(m=>m.id===args[0]&&m.sender_id===args[1]);
      if(!message)return {rows:[]};
      message.sender_hidden_at??='masked';
      return {rows:[{id:message.id}]};
    }
    if(sql.includes('WHERE m.sender_id=$1')){
      assert.match(sql,/m.sender_hidden_at IS NULL/);
      return {rows:messages.filter(m=>m.sender_id===args[0]&&!m.sender_hidden_at)};
    }
    if(sql.includes('FROM team_message_recipients r JOIN team_messages m')){
      assert.ok(!sql.includes('sender_hidden_at'));
      assert.match(sql,/AS has_replied/);
      return {rows:recipients.filter(r=>r.user_id===args[0]).map(r=>({...messages.find(m=>m.id===r.message_id),...r}))};
    }
    throw Error('Unexpected query: '+sql);
  }};
  registerNews({app,db,auth,ready:pass,csrf,viewUniverse:()=>pass,fail,purgeOnRead:false});
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  const request=(path,method='GET',token='valid')=>fetch('http://127.0.0.1:'+server.address().port+path,{method,headers:{'x-csrf-token':token}});
  const sent=()=>request('/api/news/sent').then(r=>r.json());
  const remove=(id,token)=>request('/api/news/sent/'+id,'DELETE',token);
  assert.deepEqual((await sent()).map(m=>m.id),[12]);
  actor=null;assert.equal((await remove(12)).status,401);
  actor={id:2,role:'employee'};assert.equal((await remove(12,'bad')).status,403);
  for(const id of ['0','-1','abc','1e1','2147483648'])assert.equal((await remove(id)).status,400);
  assert.equal(writes,0);
  assert.equal((await remove(13)).status,404);assert.equal((await remove(14)).status,404);
  actor={id:9,role:'admin'};assert.equal((await remove(12)).status,404);
  actor={id:2,role:'employee'};assert.equal((await remove(12)).status,200);
  assert.equal((await remove(12)).status,200);
  assert.deepEqual(await sent(),[]);
  assert.equal((await request('/api/news').then(r=>r.json()))[0].id,12);
  for(const id of [3,4]){
    actor={id,role:'employee'};
    const inbox=await request('/api/news').then(r=>r.json());
    assert.equal(inbox[0].text,'Information équipe');
    assert.equal(inbox[0].seen,id===3);
    assert.equal(inbox[0].archived,id===3);
  }
  assert.deepEqual(recipients,before);
  assert.equal(messages.length,3);
  assert.equal(messages[1].sender_hidden_at,null);
  assert.equal(messages[2].sender_hidden_at,null);
});

test('Migration Scalingo : ajout unique, sans modification de données métier',async()=>{
  const columns=['id','sender_id'];const queries=[];let releases=0;
  const db={connect:async()=>({query:async sql=>{
    queries.push(sql);
    if(sql.startsWith('SELECT column_name'))return {rows:columns.map(column_name=>({column_name}))};
    if(sql.startsWith('ALTER TABLE'))columns.push('sender_hidden_at');
    return {rows:[]};
  },release(){releases++;}})};
  assert.deepEqual(await ensureScalingoSentMessageSchema(db),{added:true});
  assert.deepEqual(await ensureScalingoSentMessageSchema(db),{added:false});
  assert.equal(queries.filter(q=>q.startsWith('ALTER TABLE')).length,1);
  assert.equal(queries.some(q=>/^(DELETE|INSERT|UPDATE|DROP)/.test(q)),false);
  assert.equal(releases,2);
});
