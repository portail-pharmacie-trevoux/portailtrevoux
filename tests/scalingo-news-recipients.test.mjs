import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createScalingoProductionApp} from '../scripts/scalingo-production-profile.mjs';
import {digest} from '../security.mjs';

test('Scalingo : le compte administrateur principal historique est joignable par chaque collaborateur actif',async t=>{
  const owner={id:1,name:'Administrateur principal',email:'owner@example.invalid',role:'admin',active:true,must_change:false,csrf:'fixture',rights:[],directory_key:'historical:owner'};
  const employee={...owner,id:2,name:'Collaborateur A',role:'employee',email:'a@example.invalid',directory_key:'scalingo-new-directory:a',permissions_configured:true,rights:['Actualités'],edit_rights:[]};
  const users=[
    owner,employee,
    {...employee,id:3,name:'Collaborateur B',email:'b@example.invalid'},
    {...owner,id:4,name:'Administrateur TEST',email:'admin-test@portailplus.invalid',directory_key:'scalingo-new-directory:test'},
    {...employee,id:5,name:'Ancien collaborateur',email:'old@example.invalid',active:false},
    {...employee,id:6,name:'Compte historique',email:'historical@example.invalid',directory_key:'historical:employee'},
    {...owner,id:7,name:'Administrateur équipe',email:'admin@example.invalid',directory_key:'scalingo-new-directory:admin'}
  ];
  const sessions=new Map(users.map((u,i)=>[digest(String(i+1).repeat(43)),u]));
  const deliveries=[];
  let listScope;
  function verifyScope(sql,selfParam,ownerParam){
    assert.match(sql,/active=TRUE/);
    const scope=sql.slice(sql.indexOf("((directory_key LIKE"),sql.indexOf(selfParam===1?' ORDER BY':' FOR SHARE'));
    assert.ok(scope.includes("directory_key LIKE 'scalingo-new-directory:%'"));
    assert.ok(scope.includes('id=$'+selfParam));
    assert.ok(scope.includes("(role='admin' AND email=$"+ownerParam+')'));
    assert.ok(scope.endsWith("AND COALESCE(lower(btrim(email)),'')<>'admin-test@portailplus.invalid')"));
    if(selfParam===1)listScope=scope;
    else assert.equal(scope,listScope.replace('id=$1','id=$2').replace('email=$2','email=$12'));
  }
  const eligible=(user,selfId,ownerEmail)=>user.active&&user.email!=='admin-test@portailplus.invalid'&&
    (user.directory_key.startsWith('scalingo-new-directory:')||user.id===selfId||user.role==='admin'&&user.email===ownerEmail);
  const db={
    async connect(){return {async query(sql){
      if(sql.includes('current_database()'))return {rows:[{name:'portailplus_7495',tls:true}]};
      if(sql.includes('FROM users'))return {rows:[owner]};
      return {rows:[]};
    },release(){}};},
    async query(sql,args=[]){
      if(sql.includes('FROM sessions s JOIN users'))return {rows:sessions.has(args[0])?[sessions.get(args[0])]:[]};
      if(sql.startsWith('SELECT id,name FROM users')){
        verifyScope(sql,1,2);
        assert.equal(args.length,2);
        assert.equal(args[1],owner.email);
        return {rows:users.filter(u=>eligible(u,...args)).map(({id,name})=>({id,name}))};
      }
      if(sql.startsWith('WITH targets')){
        verifyScope(sql,2,12);
        assert.equal(args.length,12);
        assert.equal(args[11],owner.email);
        assert.match(sql,/COUNT\(\*\) FROM targets\)=cardinality\(\$1::int\[\]\)/);
        if(args[0].some(id=>!users.some(u=>u.id===id&&eligible(u,args[1],args[11]))))return {rows:[]};
        deliveries.push({sender:args[1],recipients:args[0],replyTo:args[8]});
        return {rows:[{id:deliveries.length,sent:args[0].length}]};
      }
      throw Error('Unexpected query '+sql);
    }
  };
  const origin='https://www.portailplus-officine.fr';
  const {app}=await createScalingoProductionApp(db,{APP_URL:origin,APP_SECRET:'fixture-secret-'.repeat(4),SCALINGO_INITIAL_ACCESS_EMAIL:owner.email,SCALINGO_MENU_ONLY:'true'});
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});
  const call=(actor,path='/api/news/recipients',body)=>fetch('http://127.0.0.1:'+server.address().port+path,{
    method:body?'POST':'GET',headers:{origin,cookie:'trevoux_session='+String(actor).repeat(43),'x-csrf-token':'fixture','content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})
  });
  for(const actor of [2,3,7,1]){
    const response=await call(actor);
    assert.equal(response.status,200);
    assert.deepEqual((await response.json()).map(u=>u.id),[1,2,3,7]);
  }
  for(const actor of [4,5,6])assert.equal((await call(actor)).status,401);
  const send=(actor,recipients,extras={})=>call(actor,'/api/news',{text:'Message local de test',recipients,...extras});
  for(const actor of [2,3]){
    const response=await send(actor,[1]);
    assert.equal(response.status,201);
    assert.deepEqual(await response.json(),{ok:true,sent:1});
  }
  assert.equal((await send(2,[1],{replyTo:10})).status,201);
  assert.equal((await send(2,[3,7])).status,201);
  for(const recipients of [[4],[5],[6],[1,4],[1,99]])assert.equal((await send(2,recipients)).status,409);
  assert.equal(deliveries.length,4);
  assert.deepEqual(deliveries.slice(0,3).map(d=>d.recipients),[[1],[1],[1]]);
  assert.equal(deliveries[2].replyTo,10);
});
