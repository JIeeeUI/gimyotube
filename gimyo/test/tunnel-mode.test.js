const {test}=require('node:test');
const assert=require('node:assert/strict');
const {loadConfig}=require('../src/config');
const {hostGuard,csrfGuard}=require('../src/http');
const {setup}=require('../test-support/tunnel-helper');
test('T1 exact tunnel flag and anchored Host allowlist',async t=>{
 assert.equal(loadConfig({TUNNEL_MODE:'1'}).tunnelMode,true);
 for(const value of [undefined,'0','true'])assert.equal(loadConfig({TUNNEL_MODE:value}).tunnelMode,false);
 const {req}=await setup(t,{TUNNEL_MODE:'1'});
 assert.equal((await req('/',{Host:'abc-1.trycloudflare.com'})).status,200);
 for(const Host of ['evil-trycloudflare.com','a.b.trycloudflare.com','trycloudflare.com.evil.com','ABC.trycloudflare.com','x.trycloudflare.com:443']){
  const r=await req('/',{Host});assert.equal(r.status,403);assert.equal(r.data.error.code,'bad_host');
 }
 assert.throws(()=>hostGuard({headers:{host:'x.trycloudflare.com'}}),e=>e.code==='bad_host');
});
test('T1 tunnel HTTPS origin permits login bookmark and comment writes but rejects mismatches',async t=>{
 // Inject login only for the origin and cookie tests, bypassing the startup policy.
 const {req}=await setup(t,{TUNNEL_MODE:'1'},{devLogin:true});
 const headers={Host:'abc-1.trycloudflare.com',Origin:'https://abc-1.trycloudflare.com','X-Gimyo':'1'};
 const login=await req('/api/auth/dev',headers,'POST',{email:'user@test.test'});assert.equal(login.status,200);
 headers.Cookie=login.headers['set-cookie'][0].split(';')[0];
 assert.equal((await req('/api/me/bookmarks/vid-01',headers,'PUT')).status,204);
 const pair=(await req('/api/picks/today?hard=1',headers)).data.pair;assert.ok(pair);
 assert.equal((await req('/api/comments',headers,'POST',{videoId:pair[0].id,text:'A useful comment'})).status,201);
 for(const Origin of ['https://evil.com','https://localhost','https://other.trycloudflare.com']){
  const r=await req('/api/auth/dev',{...headers,Origin},'POST',{email:'x@test.test'});assert.equal(r.status,403);assert.equal(r.data.error.code,'csrf');
 }
 assert.equal((await req('/api/auth/dev',{...headers,'X-Gimyo':''},'POST',{})).status,403);
 assert.throws(()=>csrfGuard({method:'POST',headers:{host:'localhost',origin:'https://localhost','x-gimyo':'1'}},{tunnelMode:true}),e=>e.code==='csrf');
 assert.throws(()=>csrfGuard({method:'POST',headers:{host:'x.trycloudflare.com',origin:'https://x.trycloudflare.com','x-gimyo':'1'}}),e=>e.code==='csrf');
});
test('T1 Secure cookies require tunnel mode and exact https header including cleared cookies',async t=>{
 for(const mode of ['0','1']){
  const {req}=await setup(t,{TUNNEL_MODE:mode},{devLogin:true});
  if(mode==='0'){const r=await req('/',{Host:'abc-1.trycloudflare.com'});assert.equal(r.status,403);assert.equal(r.data.error.code,'bad_host');}
  for(const proto of [undefined,'http','https','HTTPS','https, http']){
   const headers={'X-Gimyo':'1',...(proto?{'X-Forwarded-Proto':proto}:{})};
   const r=await req('/api/auth/dev',headers,'POST',{email:'cookie@test.test'});assert.equal(r.status,200);
   const cookie=r.headers['set-cookie'][0];assert.ok(cookie.includes('HttpOnly'));assert.ok(cookie.includes('SameSite=Lax'));
   assert.equal(cookie.includes('; Secure'),mode==='1'&&proto==='https');
   const logout=await req('/api/auth/logout',headers,'POST');assert.equal(logout.headers['set-cookie'][0].includes('; Secure'),mode==='1'&&proto==='https');
  }
 }
});

