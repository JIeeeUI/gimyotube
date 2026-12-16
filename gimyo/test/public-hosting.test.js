const {test}=require('node:test');
const assert=require('node:assert/strict');
const {loadConfig}=require('../src/config');
const {hostGuard,csrfGuard}=require('../src/http');

test('public hosting is opt-in and accepts only configured exact hosts',()=>{
  assert.deepEqual(loadConfig({}).allowedHosts,[]);
  const config=loadConfig({ALLOWED_HOSTS:'example.com,www.example.com',GOOGLE_CLIENT_ID:'fake-client'});
  assert.deepEqual(config.allowedHosts,['example.com','www.example.com']);
  assert.doesNotThrow(()=>hostGuard({headers:{host:'example.com'}},config));
  assert.throws(()=>hostGuard({headers:{host:'evil.example.com'}},config),e=>e.code==='bad_host');
  assert.doesNotThrow(()=>csrfGuard({method:'POST',headers:{host:'example.com',origin:'https://example.com','x-forwarded-proto':'https','x-gimyo':'1'}},config));
});
test('public host configuration rejects unsafe syntax and unsafe authentication without exposing values',()=>{
  for(const value of ['*','*.example.com',' example.com','example.com ','example.com,,www.example.com','example.com,','EXAMPLE.COM','example.com:443','https://example.com','example.com/path','example.com\n','-example.com','example..com']){
    assert.throws(()=>loadConfig({ALLOWED_HOSTS:value,GOOGLE_CLIENT_ID:'fake-client'}),e=>!e.message.includes(value)&&/[가-힣]/.test(e.message));
  }
  for(const env of [{ALLOWED_HOSTS:'example.com'},{ALLOWED_HOSTS:'example.com',GOOGLE_CLIENT_ID:'fake-client',DEV_LOGIN:'1'}])assert.throws(()=>loadConfig(env));
  assert.deepEqual(loadConfig({ALLOWED_HOSTS:''}).allowedHosts,[]);
});
test('public HTTPS origin requires exact host and exact forwarded protocol, retaining local and tunnel behavior',()=>{
  const options={allowedHosts:['example.com']};
  for(const proto of [undefined,'http','HTTPS','https,http'])assert.throws(()=>csrfGuard({method:'POST',headers:{host:'example.com',origin:'https://example.com','x-gimyo':'1','x-forwarded-proto':proto}},options),e=>e.code==='csrf');
  for(const origin of ['https://evil.com','https://example.com:443'])assert.throws(()=>csrfGuard({method:'POST',headers:{host:'example.com',origin,'x-gimyo':'1','x-forwarded-proto':'https'}},options));
  for(const host of ['example.com:443','EXAMPLE.COM','evil.com'])assert.throws(()=>hostGuard({headers:{host}},options));
  assert.throws(()=>hostGuard({headers:{host:'example.com'}}));
  for(const host of ['localhost','127.0.0.1:1234']){assert.doesNotThrow(()=>hostGuard({headers:{host}},options));assert.doesNotThrow(()=>csrfGuard({method:'POST',headers:{host,origin:'http://'+host,'x-gimyo':'1'}},options));}
  // 가상 주소: 실제 터널이 아니라, 터널 모드가 허용하는 주소 형식만 확인하는 시험용 이름이다.
  assert.doesNotThrow(()=>hostGuard({headers:{host:'test.trycloudflare.com'}},{tunnelMode:true}));
});
test('public host rejects plain http Origin while local http Origin still passes',()=>{
  const options={allowedHosts:['example.com']},h=(host,origin,extra={})=>({method:'POST',headers:{host,origin,'x-gimyo':'1',...extra}});
  for(const extra of [{},{'x-forwarded-proto':'https'}])assert.throws(()=>csrfGuard(h('example.com','http://example.com',extra),options),e=>e.code==='csrf');
  assert.doesNotThrow(()=>csrfGuard(h('localhost:3000','http://localhost:3000'),options));
});
test('public HTTP wiring preserves cookies and rejects every proxied admin path including empty headers',async t=>{
  const {createApp}=require('../server'),{openDb}=require('../src/db'),http=require('node:http');
  const db=openDb(':memory:');db.exec("INSERT INTO users(id,email,google_sub) VALUES(1,'ordinary@test.test','one'),(2,'admin@test.test','two')");
  const config=loadConfig({ALLOWED_HOSTS:'example.com',GOOGLE_CLIENT_ID:'fake-client',ADMIN_EMAILS:'admin@test.test',DB_PATH:':memory:',PORT:'0',FIXTURE:'1'});
  const app=createApp(config,{db,fetchImpl:async()=>{throw Error('network forbidden');},auth:{isAdminEmail:email=>email==='admin@test.test',loginGoogle:async credential=>({id:credential==='admin'?2:1,email:credential==='admin'?'admin@test.test':'ordinary@test.test'})}});
  await new Promise(r=>app.listen(0,'127.0.0.1',r));const port=app.address().port;
  function req(path,headers={},method='GET',body){return new Promise((resolve,reject)=>{const request=http.request({hostname:'127.0.0.1',port,path,method,headers:{Host:'example.com','Content-Type':'application/json',...headers}},res=>{let text='';res.setEncoding('utf8');res.on('data',s=>text+=s);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text}));});request.on('error',reject);request.end(body===undefined?undefined:JSON.stringify(body));});}
  t.after(async()=>{await new Promise(r=>app.close(r));await assert.rejects(req('/api/config'));db.close();});
  assert.equal((await req('/api/config')).status,200);
  assert.equal((await req('/api/config',{Host:'evil.com'})).status,403);
  const https={'X-Gimyo':'1',Origin:'https://example.com','X-Forwarded-Proto':'https','X-Forwarded-For':'192.0.2.1'};
  const ordinary=await req('/api/auth/google',https,'POST',{credential:'ordinary'});assert.equal(ordinary.status,200);const cookie=ordinary.headers['set-cookie'][0];
  for(const part of ['HttpOnly','SameSite=Lax','Path=/','Secure','Max-Age=604800'])assert.ok(cookie.includes(part));
  const admin=await req('/api/auth/google',https,'POST',{credential:'admin'});assert.equal(admin.status,200);const adminCookie=admin.headers['set-cookie'][0];assert.match(adminCookie,/Secure/);assert.doesNotMatch(adminCookie,/Max-Age/);
  for(const name of ['cf-connecting-ip','cf-ray','x-forwarded-for','x-forwarded-host','forwarded'])for(const path of ['/admin.html','/admin.js','/api/admin/audit']){
    const res=await req(path,{Cookie:adminCookie.split(';')[0],[name]:''});assert.equal(res.status,403);assert.equal(JSON.parse(res.text).error.code,'admin_only');
  }
  for(const path of ['/admin.html','/admin.js','/api/admin/audit'])assert.equal((await req(path,{Cookie:adminCookie.split(';')[0]})).status,403);
  assert.equal((await req('/api/admin/audit',{Host:'localhost',Cookie:adminCookie.split(';')[0]})).status,200);
  const local=await req('/api/auth/google',{Host:'localhost','X-Gimyo':'1','X-Forwarded-Proto':'https'},'POST',{credential:'ordinary'});assert.doesNotMatch(local.headers['set-cookie'][0],/Secure/);
  const logout=await req('/api/auth/logout',{...https,Cookie:cookie.split(';')[0]},'POST');assert.match(logout.headers['set-cookie'][0],/Max-Age=0.*Secure/);
});
test('ADMIN_PUBLIC opens admin only to a logged-in admin over HTTPS on an allowed host',async t=>{
  const {createApp}=require('../server'),{openDb}=require('../src/db'),http=require('node:http');
  for(const flag of ['1',undefined]){
    const db=openDb(':memory:');db.exec("INSERT INTO users(id,email,google_sub) VALUES(1,'ordinary@test.test','one'),(2,'admin@test.test','two'),(3,'admin@test.test',NULL)");
    const config=loadConfig({ALLOWED_HOSTS:'example.com',ADMIN_PUBLIC:flag,GOOGLE_CLIENT_ID:'fake-client',ADMIN_EMAILS:'admin@test.test',DB_PATH:':memory:',PORT:'0',FIXTURE:'1'});
    const users={ordinary:{id:1,email:'ordinary@test.test'},admin:{id:2,email:'admin@test.test'},unverified:{id:3,email:'admin@test.test'}};
    const app=createApp(config,{db,fetchImpl:async()=>{throw Error('network forbidden');},auth:{isAdminEmail:email=>email==='admin@test.test',loginGoogle:async c=>users[c]}});
    await new Promise(r=>app.listen(0,'127.0.0.1',r));
    const req=(path,headers={},method='GET',body)=>new Promise((resolve,reject)=>{const request=http.request({hostname:'127.0.0.1',port:app.address().port,path,method,agent:false,headers:{Host:'example.com','Content-Type':'application/json',...headers}},res=>{res.resume();res.on('end',()=>resolve({status:res.statusCode,headers:res.headers}));});request.on('error',reject);request.end(body===undefined?undefined:JSON.stringify(body));});
    try{
      const https={'X-Forwarded-Proto':'https','X-Forwarded-For':'192.0.2.1'},write={...https,'X-Gimyo':'1',Origin:'https://example.com'};
      const cookies={};
      for(const who of Object.keys(users))cookies[who]=(await req('/api/auth/google',write,'POST',{credential:who})).headers['set-cookie'][0].split(';')[0];
      for(const path of ['/admin.html','/admin.js','/api/admin/audit']){
        const status=async headers=>(await req(path,headers)).status;
        assert.equal(await status({...https,Cookie:cookies.admin}),flag?200:403,path);
        assert.equal(await status(https),flag?401:403,path);
        assert.equal(await status({...https,Cookie:cookies.ordinary}),403,path);
        assert.equal(await status({...https,Cookie:cookies.unverified}),403,path);
        assert.equal(await status({'X-Forwarded-Proto':'http',Cookie:cookies.admin}),403,path);
        assert.equal(await status({'X-Forwarded-For':'192.0.2.1',Cookie:cookies.admin}),403,path);
        assert.equal(await status({...https,Host:'localhost',Cookie:cookies.admin}),403,path);
      }
    }finally{await new Promise(r=>app.close(r));db.close();}
  }
});
test('admin sessions expire on the server after 12 hours, ordinary sessions after 7 days',()=>{
  const {openDb}=require('../src/db'),{createSessions}=require('../src/session'),{registerAuthRoutes}=require('../src/routes');
  const db=openDb(':memory:');db.exec("INSERT INTO users(id,email) VALUES(1,'ordinary@test.test'),(2,'admin@test.test')");
  const sessions=createSessions(db,{now:()=>0}),handlers={};
  registerAuthRoutes({add:(m,p,h)=>handlers[p]=h},{db,sessions,auth:{isAdminEmail:e=>e==='admin@test.test',loginGoogle:async c=>c}});
  const login=user=>handlers['/api/auth/google']({req:{headers:{}},res:{setHeader(){}},body:{credential:user},json(){}});
  return Promise.all([login({id:1,email:'ordinary@test.test'}),login({id:2,email:'admin@test.test'})]).then(()=>{
    const expiry=id=>Date.parse(db.prepare('SELECT expires_at FROM sessions WHERE user_id=?').get(id).expires_at);
    assert.equal(expiry(1),7*86400000);assert.equal(expiry(2),12*3600000);db.close();
  });
});
