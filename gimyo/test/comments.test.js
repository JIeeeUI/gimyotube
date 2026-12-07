const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../src/db');
const { createFeed } = require('../src/feed');
const { createPicks } = require('../src/picks');
const { createComments } = require('../src/comments');
const { createApp } = require('../server');
const { loadConfig } = require('../src/config');
const { createSessions } = require('../src/session');
const initial=Date.parse('2026-12-01T00:00:00Z');
function setup(t) {
  const db=openDb(':memory:');t.after(()=>db.close()); let time=initial;
  for(let i=1;i<=8;i++) db.prepare('INSERT INTO users(id,email) VALUES(?,?)').run(i,`user${i}@test.test`);
  for(const id of ['video00','video01']) db.prepare('INSERT INTO videos(id,channel_id,channel_name,title,duration_sec,published_at,fetched_at,made_for_kids,embeddable) VALUES(?,?,?,?,?,?,?,?,1)')
    .run(id,'default','default',id,600,new Date(initial).toISOString(),new Date(initial).toISOString(),0);
  const now=()=>time;
  const feed=createFeed({db,defaultChannels:['default'],fixture:false,now});
  const picks=createPicks({db,feed,now}); picks.today({});
  const comments=createComments({db,picks,now});
  return {db,now,feed,picks,comments,advance:ms=>{time+=ms;}};
}
function noIdentity(value) {
  const text=JSON.stringify(value);
  for(const key of ['user_id','email','author']) assert.ok(!text.includes(key));
}
test('create rejects invalid text, links and non-candidates without consuming valid writes',t=>{
  const f=setup(t);
  for(const text of ['', '  ', 'x'.repeat(201), 'http://a', 'HTTPS://a', 'text WWW.a.com', null]) assert.throws(()=>f.comments.create(1,'video00',text),e=>e.status===400 && e.code==='bad_text');
  assert.throws(()=>f.comments.create(1,'missing','text'),e=>e.code==='not_candidate');
  const result=f.comments.create(1,'video00','  example.com example.kr  '); assert.equal(result.text,'example.com example.kr'); noIdentity(result);
  assert.equal(f.comments.create(1,'video00','가'.repeat(200)).text.length,200);
});
test('rate limit is per user, sliding 60 seconds and uses injected time',t=>{
  const f=setup(t);
  for(let i=0;i<5;i++) f.comments.create(1,'video00','text');
  assert.throws(()=>f.comments.create(1,'video00','sixth'),e=>e.status===429 && e.code==='rate_limited');
  assert.ok(f.comments.create(2,'video00','other user').id);
  f.advance(59999); assert.throws(()=>f.comments.create(1,'video00','early'),e=>e.code==='rate_limited');
  f.advance(1); assert.ok(f.comments.create(1,'video00','boundary').id);
});
test('all writes require users and recommend rejects hidden or missing comments',t=>{
  const f=setup(t);const c=f.comments.create(1,'video00','text');
  for(const action of [()=>f.comments.create(null,'video00','text'),()=>f.comments.recommend(null,c.id),()=>f.comments.report(null,c.id)]) assert.throws(action,e=>e.status===401);
  f.db.prepare('UPDATE gimyo_comments SET hidden=1 WHERE id=?').run(c.id);
  assert.throws(()=>f.comments.recommend(2,c.id),e=>e.status===404);
  assert.throws(()=>f.comments.recommend(2,999),e=>e.status===404);
  assert.throws(()=>f.comments.report(2,999),e=>e.status===404);
});
test('duplicate recommendations conflict; distinct reports trigger auto-hiding',t=>{
  const f=setup(t); const c=f.comments.create(1,'video00','text');
  assert.deepEqual(f.comments.recommend(2,c.id),{recommendCount:1});
  assert.throws(()=>f.comments.recommend(2,c.id),e=>e.status===409 && e.code==='already_recommended');
  f.comments.report(2,c.id,'reason'); f.comments.report(2,c.id,'duplicate');
  for(let i=3;i<=6;i++) f.comments.report(i,c.id);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM reports WHERE user_id=2').get().n,1);
  assert.equal(f.db.prepare('SELECT hidden FROM gimyo_comments WHERE id=?').get(c.id).hidden,1);
  assert.throws(()=>f.comments.report(1,c.id,'x'.repeat(101)),e=>e.status===400);
});
test('integration: featured updates the same day and hidden comments are replaced',t=>{
 const f=setup(t);
 const comments=Array.from({length:5},(_,i)=>f.comments.create(1,'video00','comment '+i));
 assert.deepEqual(f.picks.today({}).featured.video00.map(c=>c.id),comments.slice(2).reverse().map(c=>c.id));
 for(const user of [2,3,4])f.comments.recommend(user,comments[3].id);
 for(const user of [2,3]){f.comments.recommend(user,comments[1].id);f.comments.recommend(user,comments[2].id);}
 assert.deepEqual(f.picks.today({}).featured.video00.map(c=>c.id),[comments[3].id,comments[2].id,comments[1].id]);
 for(const user of [2,3,4,5])f.comments.recommend(user,comments[0].id);
 assert.equal(f.picks.today({}).featured.video00[0].id,comments[0].id);
 f.db.prepare('UPDATE gimyo_comments SET hidden=1 WHERE id=?').run(comments[0].id);
 assert.deepEqual(f.picks.today({}).featured.video00.map(c=>c.id),[comments[3].id,comments[2].id,comments[1].id]);
 assert.ok(f.picks.today({userId:2}).featured.video00.every(c=>c.iRecommended));noIdentity(f.picks.today({}));
});
async function httpSetup(t) {
  const f=setup(t);const sessions=createSessions(f.db,{now:f.now});
  const app=createApp(loadConfig({DB_PATH:':memory:',YOUTUBE_API_KEY:'synthetic',DEFAULT_CHANNELS:'default'}),{db:f.db,feed:f.feed,sessions,now:f.now,collector:{ensureFresh:async()=>{}},fetchImpl:async()=>{throw new Error('network forbidden');}});
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>app.close(resolve)));
  const cookies=Object.fromEntries(Array.from({length:8},(_,i)=>[i+1,`gimyo_sid=${sessions.create(i+1)}`]));
  async function request(path,body,user=1) {
    const r=await fetch(`http://127.0.0.1:${app.address().port}${path}`,{method:'POST',headers:{'X-Gimyo':'1','Content-Type':'application/json',...(cookies[user]?{Cookie:cookies[user]}:{})},body:JSON.stringify(body??{})});
    const text=await r.text();const data=text?JSON.parse(text):null;noIdentity(data);return {status:r.status,data};
  }
  return {...f,request};
}
test('HTTP writes require login and expose only contract fields',async t=>{
  const f=await httpSetup(t);
  for(const [path,body] of [['/api/comments',{videoId:'video00',text:'text'}],['/api/comments/1/recommend'],['/api/comments/1/report']]) {
    const r=await f.request(path,body,0);assert.equal(r.status,401);assert.equal(r.data.error.code,'login_required');
  }
  const created=await f.request('/api/comments',{videoId:'video00',text:' text ',user_id:2});
  assert.equal(created.status,201);assert.deepEqual(Object.keys(created.data.comment).sort(),['createdAt','id','text']);
  assert.equal(f.db.prepare('SELECT user_id FROM gimyo_comments').get().user_id,1);
});
test('concurrent HTTP recommendations add once and reports remain idempotent',async t=>{
  const f=await httpSetup(t);const c=(await f.request('/api/comments',{videoId:'video00',text:'text'})).data.comment;
  const recs=await Promise.all([f.request(`/api/comments/${c.id}/recommend`,{},2),f.request(`/api/comments/${c.id}/recommend`,{},2)]);
  assert.deepEqual(recs.map(r=>r.status).sort(),[200,409]);assert.equal(recs.find(r=>r.status===200).data.recommendCount,1);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM comment_recs').get().n,1);
  const reports=await Promise.all([f.request(`/api/comments/${c.id}/report`,{},2),f.request(`/api/comments/${c.id}/report`,{},2)]);
  assert.deepEqual(reports.map(r=>r.status),[204,204]);assert.equal(f.db.prepare('SELECT count(*) AS n FROM reports').get().n,1);
});
test('concurrent HTTP creates enforce five per user',async t=>{
  const f=await httpSetup(t);
  const writes=await Promise.all(Array.from({length:6},()=>f.request('/api/comments',{videoId:'video00',text:'text'})));
  assert.deepEqual(writes.map(r=>r.status).sort(),[201,201,201,201,201,429]);
});
test('four distinct reports plus duplicate do not hide; fifth hides and removes featured',t=>{
  const f=setup(t);const c=f.comments.create(1,'video00','text');f.advance(864e5);
  assert.equal(f.picks.today({}).featured.video00.length,1);
  for(const user of [1,2,3,4,4]) f.comments.report(user,c.id);
  assert.equal(f.db.prepare('SELECT hidden FROM gimyo_comments WHERE id=?').get(c.id).hidden,0);
  f.comments.report(5,c.id);
  const row=f.db.prepare('SELECT hidden,hidden_by FROM gimyo_comments WHERE id=?').get(c.id);
  assert.equal(row.hidden,1);assert.equal(row.hidden_by,'auto');assert.deepEqual(f.picks.today({}).featured.video00,[]);
  const log=f.db.prepare("SELECT * FROM audit_log WHERE action='auto_hide'").all();assert.equal(log.length,1);
  assert.equal(log[0].actor_id,null);assert.equal(log[0].actor_email,'system');assert.equal(log[0].target_id,String(c.id));assert.equal(log[0].detail,'신고 5건');
  assert.throws(()=>f.comments.report(6,c.id),e=>e.status===404);assert.equal(f.db.prepare('SELECT count(*) AS n FROM audit_log').get().n,1);
  assert.equal(f.db.prepare("SELECT count(*) AS n FROM reports WHERE status='open'").get().n,5);
});
test('closed reports do not count and already hidden comments are not re-audited',t=>{
  const f=setup(t);const c=f.comments.create(1,'video00','text');
  for(const user of [1,2]) f.comments.report(user,c.id);
  f.db.exec("UPDATE reports SET status=CASE user_id WHEN 1 THEN 'dismissed' ELSE 'actioned' END");
  for(const user of [3,4,5,6]) f.comments.report(user,c.id);
  assert.equal(f.db.prepare('SELECT hidden FROM gimyo_comments WHERE id=?').get(c.id).hidden,0);
  f.comments.report(7,c.id);assert.equal(f.db.prepare('SELECT hidden FROM gimyo_comments WHERE id=?').get(c.id).hidden,1);
  const other=f.comments.create(1,'video01','other');f.db.prepare("UPDATE gimyo_comments SET hidden=1,hidden_by='admin' WHERE id=?").run(other.id);
  for(const user of [1,2,3,4,5]) assert.throws(()=>f.comments.report(user,other.id),e=>e.status===404);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM audit_log').get().n,1);
});
test('report insert and auto-hide roll back together if audit fails',t=>{
  const f=setup(t);const c=f.comments.create(1,'video00','text');for(const user of [1,2,3,4]) f.comments.report(user,c.id);
  f.db.exec("CREATE TRIGGER fail_auto_audit BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT,'test'); END");
  assert.throws(()=>f.comments.report(5,c.id));
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM reports').get().n,4);
  assert.equal(f.db.prepare('SELECT hidden FROM gimyo_comments WHERE id=?').get(c.id).hidden,0);
});
test('concurrent fifth report hides with 204 and subsequent report is 404 with one audit',async t=>{
  const f=await httpSetup(t);const c=f.comments.create(1,'video00','text');
  for(const user of [1,2,3,4]) await f.request(`/api/comments/${c.id}/report`,{},user);
  const responses=await Promise.all([5,6].map(user=>f.request(`/api/comments/${c.id}/report`,{},user)));
  assert.deepEqual(responses.map(r=>r.status).sort(),[204,404]);
  assert.equal(responses.find(r=>r.status===404).data.error.code,'not_found');
  assert.equal(f.db.prepare("SELECT count(*) AS n FROM audit_log WHERE action='auto_hide'").get().n,1);
});

test('S1 hidden and missing comments both return 404 without adding reports',async t=>{
  const f=await httpSetup(t);const c=f.comments.create(1,'video00','text');
  f.comments.report(2,c.id);
  f.db.prepare("UPDATE gimyo_comments SET hidden=1,hidden_by='admin' WHERE id=?").run(c.id);
  f.db.exec("UPDATE reports SET status='actioned'");
  for(const user of [2,3]) {
    const hidden=await f.request(`/api/comments/${c.id}/report`,{},user);
    const missing=await f.request('/api/comments/999/report',{},user);
    assert.equal(hidden.status,404);assert.deepEqual(hidden,missing);
  }
  assert.equal(f.db.prepare("SELECT count(*) AS n FROM reports WHERE status='open'").get().n,0);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM reports').get().n,1);
});

test('S1 report reasons are trimmed including whitespace-only reasons',t=>{
  const f=setup(t);const c=f.comments.create(1,'video00','text');
  f.comments.report(2,c.id,'  reason \n');f.comments.report(3,c.id,' \t\n ');
  assert.deepEqual(f.db.prepare('SELECT reason FROM reports ORDER BY user_id').all().map(r=>r.reason),['reason','']);
});
