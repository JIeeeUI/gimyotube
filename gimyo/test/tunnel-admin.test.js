const {test}=require('node:test');
const assert=require('node:assert/strict');
const {isProxied}=require('../src/http');
const {adminGuard}=require('../src/admin');
const {createSessions}=require('../src/session');
const {setup}=require('../test-support/tunnel-helper');
const names=['cf-connecting-ip','cf-ray','x-forwarded-for','x-forwarded-host','forwarded',
 'x-real-ip','true-client-ip','x-client-ip','via','x-forwarded-proto'];
test('T2 proxy presence includes case duplicates empty values and IPv6 mapped loopback',()=>{
 for(const name of names)for(const spelling of [name,name.toUpperCase()]){
  const req={headers:{[spelling]:''},rawHeaders:[spelling,'',name,'second'],socket:{remoteAddress:'::ffff:127.0.0.1'}};
  assert.equal(isProxied(req),true);
  assert.throws(()=>adminGuard({req,user:{isAdmin:true}}),e=>e.status===403&&e.code==='admin_only');
  assert.equal(isProxied({headers:{},rawHeaders:[spelling,'']}),true);
 }
 assert.equal(isProxied({headers:{'content-type':'application/json'}}),false);
 assert.doesNotThrow(()=>adminGuard({req:{headers:{},socket:{remoteAddress:'::ffff:127.0.0.1'}},user:{isAdmin:true}}));
});
test('T2 every proxy header blocks admin APIs and both static assets in either mode',async t=>{
 for(const TUNNEL_MODE of ['0','1']){
  const {app,req}=await setup(t,{TUNNEL_MODE,GOOGLE_CLIENT_ID:'fake',ADMIN_EMAILS:'admin@test.test'});
  app.db.exec("INSERT INTO users(id,email,google_sub) VALUES(1,'admin@test.test','verified')");
  for(const name of names)assert.equal((await req('/api/config',{[name]:'https'})).status,200);
  const Cookie=`gimyo_sid=${createSessions(app.db).create(1)}`;
  for(const url of ['/api/admin/reports','/api/admin/videos?hidden=1','/admin.html','/admin.js']){
   assert.equal((await req(url,{Cookie})).status,200);
   for(const name of names)for(const value of ['', '127.0.0.1', ['','127.0.0.1']]){
    const r=await req(url,{Cookie,[name.toUpperCase()]:value});assert.equal(r.status,403);assert.equal(r.data.error.code,'admin_only');assert.ok(!r.text.includes('test content'));
   }
  }
 }
});

