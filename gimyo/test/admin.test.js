const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync,writeFileSync,rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { openDb } = require('../src/db');
const { createAdmin,adminGuard } = require('../src/admin');
const { createPicks } = require('../src/picks');
const { createFeed } = require('../src/feed');
const { createSessions } = require('../src/session');
const { createApp } = require('../server');
const { loadConfig } = require('../src/config');
const { createComments } = require('../src/comments');
const now=()=>Date.parse('2026-12-01T00:00:00Z');
function setup(t,options={}) {
  const db=openDb(':memory:');t.after(()=>db.close());
  db.exec(`INSERT INTO users(id,email) VALUES(1,'admin@test.test'),(2,'writer@test.test'),(3,'reporter@test.test');
    INSERT INTO gimyo_comments(id,user_id,video_id,text,created_at) VALUES(1,2,'video00','first','2026-11-30T00:00:00Z'),(2,2,'video00','second','2026-11-30T00:00:01Z');
    INSERT INTO reports(id,comment_id,user_id,reason,created_at) VALUES(1,1,2,'reason A','2026-11-30T01:00:00Z'),(2,1,3,'reason B','2026-11-30T02:00:00Z'),(3,2,3,'reason C','2026-11-30T03:00:00Z');
    INSERT INTO comment_recs(comment_id,user_id) VALUES(1,3);`);
  const config=loadConfig({DB_PATH:':memory:',YOUTUBE_API_KEY:'synthetic-secret',ADMIN_EMAILS:' Admin@Test.Test ',...options.env});
  const collector=options.collector||{refresh:async()=>({videos:2,comments:0}),ensureFresh:async()=>{}};
  const admin=createAdmin({db,collector,config,now});
  return {db,config,collector,admin};
}
function privateKeys(value) {
  if(!value || typeof value!=='object') return;
  for(const [key,child] of Object.entries(value)){assert.ok(!['user_id','email','author'].includes(key));privateKeys(child);}
}
test('guard requires login, admin and actual loopback without reading proxy headers',()=>{
  assert.throws(()=>adminGuard({remoteAddress:'127.0.0.1',user:null}),e=>e.status===401 && e.code==='login_required');
  assert.throws(()=>adminGuard({remoteAddress:'127.0.0.1',user:{isAdmin:false}}),e=>e.status===403 && e.code==='admin_only');
  for(const remoteAddress of ['127.0.0.1','::1','::ffff:127.0.0.1']) assert.doesNotThrow(()=>adminGuard({remoteAddress,user:{isAdmin:true}}));
  assert.throws(()=>adminGuard({remoteAddress:'203.0.113.5',user:{isAdmin:true},req:{headers:{'x-forwarded-for':'127.0.0.1'}}}),e=>e.status===403);
  assert.throws(()=>adminGuard({remoteAddress:'127.0.0.1',user:{isAdmin:true},req:{socket:{remoteAddress:'203.0.113.5'},headers:{'x-forwarded-for':'127.0.0.1'}}}),e=>e.status===403);
  const req={socket:{remoteAddress:'127.0.0.1'},get headers(){throw new Error('proxy headers must not be read');}};
  assert.doesNotThrow(()=>adminGuard({req,user:{isAdmin:true}}));
});
test('reports group by comment, sort by count and contain no identities',t=>{
  const {admin}=setup(t);const rows=admin.reports('open');assert.equal(rows.length,2);
  assert.equal(rows[0].id,1);assert.equal(rows[0].count,2);assert.deepEqual(rows[0].reasons,['reason A','reason B']);
  assert.equal(rows[0].firstReportedAt,'2026-11-30T01:00:00Z');assert.equal(rows[0].comment.recommendCount,1);privateKeys(rows);
  const text=JSON.stringify(rows);assert.ok(!text.includes('writer@test.test'));assert.ok(!text.includes('reporter@test.test'));
});
test('hide actions all open reports, restore returns live featured and writes audit',t=>{
  const f=setup(t);
  for(const id of ['video00','video01']) f.db.prepare('INSERT INTO videos(id,channel_id,channel_name,title,duration_sec,published_at,fetched_at,made_for_kids,embeddable) VALUES(?,?,?,?,?,?,?,?,1)')
    .run(id,'default','default',id,60,new Date(now()).toISOString(),new Date(now()).toISOString(),0);
  const feed=createFeed({db:f.db,defaultChannels:['default'],fixture:false,now});const picks=createPicks({db:f.db,feed,now});
  assert.deepEqual(picks.today({}).featured.video00.map(c=>c.id),[1,2]);
  f.admin.hide(1,1,'reason');assert.deepEqual(picks.today({}).featured.video00.map(c=>c.id),[2]);
  assert.deepEqual(f.db.prepare('SELECT status FROM reports WHERE comment_id=1').all().map(r=>r.status),['actioned','actioned']);
  assert.equal(f.admin.hiddenComments()[0].id,1);privateKeys(f.admin.hiddenComments());
  assert.equal(f.admin.hiddenComments()[0].hiddenBy,'admin');
  f.admin.restore(1,1);assert.deepEqual(picks.today({}).featured.video00.map(c=>c.id),[1,2]);
  assert.equal(f.admin.hiddenComments().length,0);
  const audit=f.admin.audit(50);assert.deepEqual(audit.map(r=>r.action),['restore','hide']);assert.equal(audit[1].detail,'reason');assert.equal(audit[1].targetId,'1');
  assert.ok(audit.every(r=>r.actorEmail==='admin@test.test'));privateKeys(audit);
});
test('dismiss representative closes every open report for the comment',t=>{
  const {admin,db}=setup(t);admin.dismiss(1,1);
  assert.deepEqual(admin.reports('open').map(r=>r.comment.id),[2]);
  assert.equal(admin.reports('all')[0].status,'dismissed');
  assert.equal(db.prepare("SELECT count(*) AS n FROM reports WHERE comment_id=1 AND status='dismissed'").get().n,2);
  assert.equal(admin.audit(1)[0].action,'dismiss');
});
test('moderation rolls back if writing its audit fails',t=>{
  const {admin,db}=setup(t);db.exec("CREATE TRIGGER reject_audit BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT,'test failure'); END");
  assert.throws(()=>admin.hide(1,1,'reason'));assert.equal(db.prepare('SELECT hidden FROM gimyo_comments WHERE id=1').get().hidden,0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM reports WHERE status='open'").get().n,3);
});
test('refresh requires connected live mode, records actor and sanitizes failures',async t=>{
  for(const env of [{YOUTUBE_API_KEY:''},{FIXTURE:'1'}]) {
    const f=setup(t,{env});await assert.rejects(f.admin.refresh(1),e=>e.status===409 && e.code==='youtube_not_connected');
  }
  const f=setup(t);await f.admin.refresh(1);assert.equal(f.admin.audit(1)[0].action,'refresh');
  const failed=setup(t,{collector:{refresh:async()=>{throw new Error('https://upstream/?key=synthetic-secret',{cause:{key:'synthetic-secret'}});}}});
  await assert.rejects(failed.admin.refresh(1),e=>{
    assert.equal(e.status,502);assert.match(e.message,/[가-힣]/);assert.ok(!e.message.includes('synthetic-secret'));assert.ok(!JSON.stringify(e).includes('https://'));assert.equal(e.cause,undefined);return true;
  });
  assert.ok(!JSON.stringify(failed.admin.audit(50)).includes('synthetic-secret'));
});
async function server(t,options={}) {
  const f=setup(t,options);const dir=mkdtempSync(join(tmpdir(),'gimyo-admin-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  if (!options.noFiles) {writeFileSync(join(dir,'admin.html'),'PRIVATE ADMIN HTML');writeFileSync(join(dir,'admin.js'),'PRIVATE ADMIN JS');}
  const sessions=createSessions(f.db,{now});const cookies={admin:`gimyo_sid=${sessions.create(1)}`,user:`gimyo_sid=${sessions.create(2)}`};
  const app=createApp({...f.config,webDir:dir},{db:f.db,sessions,now,collector:f.collector,fetchImpl:async()=>{throw new Error('network forbidden');}});
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>app.close(resolve)));
  async function req(path,who='admin',method='GET',body) {
    const r=await fetch(`http://127.0.0.1:${app.address().port}${path}`,{method,headers:{'X-Gimyo':'1','Content-Type':'application/json',...(cookies[who]?{Cookie:cookies[who]}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    const text=await r.text();const data=r.headers.get('content-type')?.includes('application/json')?JSON.parse(text):null;
    if (path.startsWith('/api/admin/')) privateKeys(data);return {status:r.status,text,data};
  }
  return {...f,req};
}
test('API and temporary static admin assets share the guard including encoded and case aliases',async t=>{
  const f=await server(t);
  for(const path of ['/api/admin/reports','/api/admin/audit','/api/admin/comments?hidden=1','/admin.html','/admin.js','/%61dmin.html','/ADMIN.HTML','//admin.js','/admin.html.']) {
    for(const [who,status] of [['none',401],['user',403]]) {
      const r=await f.req(path,who);assert.equal(r.status,status,path);assert.ok(!r.text.includes('PRIVATE'));assert.equal(r.data.error.code,status===401?'login_required':'admin_only');
    }
  }
  assert.equal((await f.req('/admin.html')).text,'PRIVATE ADMIN HTML');assert.equal((await f.req('/admin.js')).text,'PRIVATE ADMIN JS');
  assert.equal((await f.req('/api/admin/reports')).status,200);
});
test('empty admin list denies everyone; dev login normalizes administrator email',async t=>{
  const empty=await server(t,{env:{ADMIN_EMAILS:''}});assert.equal((await empty.req('/api/admin/reports')).status,403);
  const f=await server(t,{env:{DEV_LOGIN:'1',GOOGLE_CLIENT_ID:''}});
  const login=await f.req('/api/auth/dev','none','POST',{email:' ADMIN@Test.Test '});assert.equal(login.status,200);assert.equal(login.data.user.isAdmin,true);
});
test('HTTP moderation, listing, refresh and unsupported DELETE follow contract without logging email',async t=>{
  const logs=[];for(const name of ['log','warn','error']) t.mock.method(console,name,(...args)=>logs.push(args));
  const f=await server(t);
  assert.equal((await f.req('/api/admin/comments/1/hide','admin','POST',{reason:'reason'})).status,204);
  assert.equal((await f.req('/api/admin/comments?hidden=1')).data.comments.length,1);
  assert.equal((await f.req('/api/admin/comments/1/restore','admin','POST')).status,204);
  assert.equal((await f.req('/api/admin/reports/3/dismiss','admin','POST')).status,204);
  assert.equal((await f.req('/api/admin/refresh','admin','POST')).status,204);
  const audit=(await f.req('/api/admin/audit?limit=2')).data;assert.equal(audit.length,2);assert.equal(audit[0].actorEmail,'admin@test.test');
  assert.equal((await f.req('/api/admin/comments/1','admin','DELETE')).status,404);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM gimyo_comments').get().n,2);
  assert.deepEqual(logs,[]);
});
test('restoring auto-hidden comments dismisses old reports and only five new reporters rehide',t=>{
  const f=setup(t);
  for(let i=4;i<=11;i++) f.db.prepare('INSERT INTO users(id,email) VALUES(?,?)').run(i,`new${i}@test.test`);
  const comments=createComments({db:f.db,picks:{},now});
  for(const user of [4,5,6]) comments.report(user,1);
  assert.equal(f.admin.reports('open')[0].comment.hiddenBy,'auto');
  f.admin.restore(1,1);
  const row=f.db.prepare('SELECT hidden,hidden_by FROM gimyo_comments WHERE id=1').get();assert.equal(row.hidden,0);assert.equal(row.hidden_by,null);
  assert.equal(f.db.prepare("SELECT count(*) AS n FROM reports WHERE comment_id=1 AND status='dismissed'").get().n,5);
  for(const user of [2,7,8,9,10]) comments.report(user,1);
  assert.equal(f.db.prepare('SELECT hidden FROM gimyo_comments WHERE id=1').get().hidden,0);
  comments.report(11,1);assert.equal(f.db.prepare('SELECT hidden_by FROM gimyo_comments WHERE id=1').get().hidden_by,'auto');
  assert.equal(f.db.prepare("SELECT count(*) AS n FROM audit_log WHERE action='auto_hide'").get().n,2);
});
test('existing dev session is not admin when Google client is configured',async t=>{
  const f=await server(t,{env:{GOOGLE_CLIENT_ID:'client'}});
  assert.equal((await f.req('/api/me')).data.user.isAdmin,false);
  assert.equal((await f.req('/api/admin/reports')).status,403);assert.equal((await f.req('/admin.html')).status,403);
  f.db.exec("UPDATE users SET google_sub='verified-sub' WHERE id=1");
  assert.equal((await f.req('/api/me')).data.user.isAdmin,true);assert.equal((await f.req('/api/admin/reports')).status,200);
});
test('guard runs even when admin assets do not exist',async t=>{
  const f=await server(t,{noFiles:true});
  for(const asset of ['/admin.html','/admin.js']) {
    assert.equal((await f.req(asset,'none')).status,401);assert.equal((await f.req(asset,'user')).status,403);
    assert.equal((await f.req(asset)).status,404);
  }
});

test('S3 refresh audit records the count of skipped channels',async t=>{
  const f=setup(t,{collector:{refresh:async()=>({videos:4,comments:0,skipped:2,stats:{calls:4}})}});
  await f.admin.refresh(1);assert.match(f.admin.audit(1)[0].detail,/건너뜀 2/);
});
