const {test}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {loadConfig}=require('../src/config');
const {createApp}=require('../server');
const {openDb}=require('../src/db');

async function setup(t,env={}){
  const db=openDb(':memory:'),calls=[],profile={id:'owner-id',email:'admin@test.test'};
  const fetchImpl=async(url,options={})=>{
    calls.push({url:String(url),options});
    if(String(url)==='https://nid.naver.com/oauth2.0/token')return Response.json({access_token:'fake-access'});
    if(String(url)==='https://openapi.naver.com/v1/nid/me')return Response.json({resultcode:'00',response:{...profile}});
    throw Error('unexpected '+url);
  };
  const config=loadConfig({ALLOWED_HOSTS:'example.com',ADMIN_PUBLIC:'1',GOOGLE_CLIENT_ID:'fake-client',ADMIN_EMAILS:'admin@test.test',NAVER_CLIENT_ID:'fake-id',NAVER_CLIENT_SECRET:'fake-secret',NAVER_ADMIN_IDS:'owner-id',DB_PATH:':memory:',PORT:'0',FIXTURE:'1',...env});
  const app=createApp(config,{db,fetchImpl});
  await new Promise(r=>app.listen(0,'127.0.0.1',r));
  t.after(async()=>{await new Promise(r=>app.close(r));db.close();});
  const req=(path,cookie='')=>new Promise((resolve,reject)=>{const request=http.request({hostname:'127.0.0.1',port:app.address().port,path,agent:false,headers:{Host:'example.com','X-Forwarded-Proto':'https','X-Forwarded-For':'192.0.2.1',Cookie:cookie}},res=>{res.resume();res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,cookies:res.headers['set-cookie']||[]}));});request.on('error',reject);request.end();});
  async function login(){
    const start=await req('/api/auth/naver');
    const state=new URL(start.headers.location).searchParams.get('state');
    return req('/api/auth/naver/callback?code=abc&state='+state,start.cookies[0].split(';')[0]);
  }
  const session=res=>res.cookies.find(c=>c.startsWith('gimyo_sid='))?.split(';')[0];
  return {db,calls,profile,config,req,login,session};
}
test('start sends the browser to Naver with a state bound to a Secure HttpOnly cookie',async t=>{
  const {req}=await setup(t),res=await req('/api/auth/naver'),url=new URL(res.headers.location);
  assert.equal(res.status,302);
  assert.equal(url.origin+url.pathname,'https://nid.naver.com/oauth2.0/authorize');
  assert.equal(url.searchParams.get('redirect_uri'),'https://example.com/api/auth/naver/callback');
  assert.match(res.cookies[0],new RegExp(`^gimyo_naver_state=${url.searchParams.get('state')};`));
  for(const part of ['HttpOnly','Secure','SameSite=Lax'])assert.ok(res.cookies[0].includes(part));
  assert.ok(!res.headers.location.includes('fake-secret'));
});
test('the allowlisted Naver id becomes admin with a browser-session cookie',async t=>{
  const s=await setup(t),res=await s.login();
  assert.equal(res.status,302);assert.equal(res.headers.location,'/admin.html');
  const raw=res.cookies.find(c=>c.startsWith('gimyo_sid='));
  assert.match(raw,/Secure/);assert.doesNotMatch(raw,/Max-Age/);
  for(const path of ['/admin.html','/api/admin/audit'])assert.equal((await s.req(path,s.session(res))).status,200);
  assert.ok(!s.calls[0].url.includes('fake-secret'));
});
test('another Naver id is refused even when its email equals an admin email',async t=>{
  const s=await setup(t);s.profile.id='attacker-id';
  t.mock.method(console,'warn',()=>{});
  const res=await s.login();
  assert.equal(res.status,403);assert.equal(s.session(res),undefined);
  assert.equal(s.db.prepare('SELECT count(*) n FROM users').get().n,0);
});
test('removing the id from the allowlist revokes admin from a live session, regardless of email',async t=>{
  const s=await setup(t),res=await s.login();
  s.config.naverAdminIds.length=0;
  assert.equal((await s.req('/admin.html',s.session(res))).status,403);
});
test('a missing or mismatched state is refused before any request leaves the server',async t=>{
  const s=await setup(t),start=await s.req('/api/auth/naver'),cookie=start.cookies[0].split(';')[0];
  for(const [query,c] of [['code=abc&state=wrong',cookie],['code=abc',cookie],['code=abc&state=',''],['code=abc&state=x','']])
    assert.equal((await s.req('/api/auth/naver/callback?'+query,c)).status,403);
  assert.equal(s.calls.length,0);
});
test('routes do not exist without Naver keys or without ADMIN_PUBLIC',async t=>{
  for(const env of [{NAVER_CLIENT_ID:''},{NAVER_CLIENT_SECRET:''},{ADMIN_PUBLIC:''}]){
    const {req}=await setup(t,env);
    assert.equal((await req('/api/auth/naver')).status,404);
    assert.equal((await req('/api/auth/naver/callback?code=a&state=b')).status,404);
  }
});
test('Naver-only operation: emptying ADMIN_EMAILS closes the Google admin path, including live sessions and the actor recheck',async t=>{
  const s=await setup(t),{createSessions}=require('../src/session'),{createAdmin}=require('../src/admin');
  const google=s.db.prepare("INSERT INTO users(google_sub,email) VALUES('1234567890','admin@test.test') RETURNING id").get().id;
  const cookie='gimyo_sid='+createSessions(s.db).create(google,12*3600000);
  const admin=createAdmin({db:s.db,collector:{refresh:async()=>{}},config:s.config});
  assert.equal((await s.req('/api/admin/audit',cookie)).status,200);
  s.config.adminEmails.length=0;
  for(const path of ['/admin.html','/admin.js','/api/admin/audit'])assert.equal((await s.req(path,cookie)).status,403,path);
  assert.throws(()=>admin.hideVideo(google,'fixture1'),{code:'admin_only'});
  assert.equal(s.db.prepare('SELECT count(*) n FROM audit_log').get().n,0);
  const naver=await s.login();
  assert.equal((await s.req('/api/admin/audit',s.session(naver))).status,200);
});
