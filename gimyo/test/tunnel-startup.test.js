const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createApp}=require('../server');
const {loadConfig}=require('../src/config');
function config(env){return loadConfig({DB_PATH:':memory:',PORT:'0',FIXTURE:'1',...env});}
test('T3 tunnel startup refuses unverified admin configuration before opening database',()=>{
 const c=config({TUNNEL_MODE:'1',ADMIN_EMAILS:'private@test.test'});
 Object.defineProperty(c,'dbPath',{get(){throw Error('database must not be opened');}});
 assert.throws(()=>createApp(c),e=>e.code==='tunnel_needs_google_for_admin'&&!e.message.includes('private@test.test'));
});
test('T3 allowed startup warns once only in tunnel mode and binds to loopback',async t=>{
 const warnings=[];t.mock.method(console,'warn',(...args)=>warnings.push(args));
 for(const env of [{TUNNEL_MODE:'1',GOOGLE_CLIENT_ID:'fake',ADMIN_EMAILS:'private@test.test'},{TUNNEL_MODE:'1'},{TUNNEL_MODE:'0',ADMIN_EMAILS:'private@test.test'}]){
  const c=config(env),before=warnings.length;assert.equal(c.host,'127.0.0.1');
  const app=createApp(c,{fetchImpl:async()=>{throw Error('network forbidden');}});
  await new Promise(r=>app.listen(c.port,c.host,r));const root=`http://127.0.0.1:${app.address().port}`;
  try{assert.equal(app.address().address,'127.0.0.1');assert.equal(warnings.length-before,env.TUNNEL_MODE==='1'?1:0);}
  finally{await new Promise(r=>app.close(r));}
  await assert.rejects(fetch(root));
 }
 for(const warning of warnings)assert.deepEqual(warning,['터널 모드에서는 시험용 로그인을 사용할 수 없어 껐습니다.']);
});

test('tunnel disables requested dev login in public config and login route',async t=>{
 const {setup}=require('../test-support/tunnel-helper');
 for(const mode of ['1','0']){
  const {req}=await setup(t,{TUNNEL_MODE:mode,DEV_LOGIN:'1'});
  assert.equal((await req('/api/config')).data.devLogin,mode==='0');
  const r=await req('/api/auth/dev',{'X-Gimyo':'1'},'POST',{email:'user@test.test'});
  assert.equal(r.status,mode==='1'?404:200);
  if(mode==='1')assert.equal(r.data.error.code,'dev_disabled');
 }
});
