const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../src/db');
const { createFeed } = require('../src/feed');
const { createPicks } = require('../src/picks');
const { createApp } = require('../server');
const { loadConfig } = require('../src/config');
const { createSessions } = require('../src/session');
const initial = Date.parse('2026-12-01T00:00:00Z');
function setup(t, count = 2) {
  const db = openDb(':memory:'); t.after(()=>db.close());
  let time = initial;
  db.exec("INSERT INTO users(id,email) VALUES(1,'a@test.test'),(2,'b@test.test'),(3,'c@test.test')");
  function add(id, kids = 0, channel = 'default') {
    db.prepare('INSERT INTO videos(id,channel_id,channel_name,title,duration_sec,published_at,fetched_at,made_for_kids,embeddable) VALUES(?,?,?,?,?,?,?,?,1)')
      .run(id,channel,channel,id,600,new Date(initial).toISOString(),new Date(time).toISOString(),kids);
  }
  for(let i=0;i<count;i++) add(`video0${i}`);
  const now=()=>time;
  const feed=createFeed({db,defaultChannels:['default'],fixture:false,now});
  const picks=createPicks({db,feed,now});
  return {db,feed,picks,now,add,advance:ms=>{time+=ms;}};
}
test('pair selection is deterministic and persists across calls and service recreation', t=>{
  const f=setup(t,6); const a=f.picks.today({});
  assert.equal(a.date,'2026-12-01'); assert.equal(a.pair.length,2);
  assert.deepEqual(f.picks.today({}),a);
  assert.deepEqual(createPicks({db:f.db,feed:f.feed,now:f.now}).today({}),a);
  f.db.exec('DELETE FROM daily_pair_sets');
  assert.deepEqual(f.picks.today({}).pair.map(v=>v.id),a.pair.map(v=>v.id));
  f.advance(864e5);
  assert.equal(f.picks.today({}).date,'2026-12-02'); assert.equal(f.db.prepare('SELECT count(*) AS n FROM daily_pair_sets').get().n,2);
});
test('fewer than two candidates stays unfixed and unsafe or personal-only channels never qualify', t=>{
  const f=setup(t,1); f.add('kid001',1); f.add('unset01',null); f.add('extra01',0,'personal');
  f.db.exec("INSERT INTO user_channels(user_id,key,name) VALUES(1,'personal','personal')");
  assert.equal(f.picks.today({userId:1}).pair,null); assert.equal(f.db.prepare('SELECT count(*) AS n FROM daily_pair_sets').get().n,0);
  f.add('video01'); const today=f.picks.today({userId:1});
  assert.deepEqual(today.pair.map(v=>v.id).sort(),['video00','video01']);
  f.db.exec("UPDATE videos SET made_for_kids=1 WHERE id='video00'");
  assert.equal(f.picks.today({}).pair,null);
  assert.deepEqual(JSON.parse(f.db.prepare('SELECT video_ids FROM daily_pair_sets').get().video_ids).sort(),['video00','video01']);
});
test('featured ranks are live, newest wins ties and hidden slots are replaced', t=>{
  const f=setup(t);
  for(let i=1;i<=5;i++) f.db.prepare('INSERT INTO gimyo_comments(id,user_id,video_id,text,created_at) VALUES(?,1,?,?,?)').run(i,'video00',`comment ${i}`,`2026-11-30T00:00:0${i}Z`);
  f.db.exec('INSERT INTO comment_recs(comment_id,user_id) VALUES(4,1),(4,2),(2,1),(3,1)');
  const first=f.picks.today({userId:1}); assert.deepEqual(first.featured.video00.map(c=>c.id),[4,3,2]);
  assert.equal(first.featured.video00[0].iRecommended,true);
  assert.ok(f.picks.today({}).featured.video00.every(c=>c.iRecommended===false));
  f.db.exec("INSERT INTO gimyo_comments(id,user_id,video_id,text) VALUES(6,1,'video00','new'); INSERT INTO comment_recs(comment_id,user_id) VALUES(3,2),(3,3),(6,1),(6,2),(6,3)");
  assert.deepEqual(f.picks.today({}).featured.video00.map(c=>c.id),[6,3,4]);
  assert.equal(f.picks.today({}).featured.video00[1].recommendCount,3);
  f.db.exec('UPDATE gimyo_comments SET hidden=1 WHERE id=2');
  assert.deepEqual(f.picks.today({}).featured.video00.map(c=>c.id),[6,3,4]);

});
test('picks enforce login, candidates and one pick per KST day', t=>{
  const f=setup(t); const today=f.picks.today({});
  assert.equal(today.myPick,null); assert.deepEqual(Object.values(today.picks),[0,0]);
  assert.throws(()=>f.picks.pick(null,'video00'),e=>e.status===401);
  assert.throws(()=>f.picks.pick(1,'missing'),e=>e.code==='not_candidate');
  const picked=f.picks.pick(1,'video00'); assert.equal(picked.myPick,'video00'); assert.equal(picked.picks.video00,1);
  assert.throws(()=>f.picks.pick(1,'video01'),e=>e.status===409 && e.code==='already_picked');
  f.advance(15*3600e3); assert.equal(f.picks.today({}).date,'2026-12-02');
  assert.equal(f.picks.pick(1,'video01').myPick,'video01');
});
test('HTTP public today and authenticated concurrent picks follow contract', async t=>{
  const f=setup(t); const sessions=createSessions(f.db,{now:f.now});
  const app=createApp(loadConfig({DB_PATH:':memory:',YOUTUBE_API_KEY:'synthetic',DEFAULT_CHANNELS:'default'}),{db:f.db,feed:f.feed,sessions,now:f.now,collector:{ensureFresh:async()=>{}},fetchImpl:async()=>{throw new Error('network forbidden');}});
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>app.close(resolve)));
  const root=`http://127.0.0.1:${app.address().port}`;
  const today=await (await fetch(root+'/api/picks/today?hard=1')).json(); assert.equal(today.myPick,null); assert.equal(today.pair.length,2);
  const request=cookie=>fetch(root+'/api/picks',{method:'POST',headers:{'X-Gimyo':'1','Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify({videoId:'video00'})});
  assert.equal((await request()).status,401);
  const cookie=`gimyo_sid=${sessions.create(1)}`;
  const responses=await Promise.all([request(cookie),request(cookie)]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
  for(const response of responses) await response.arrayBuffer();
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM picks').get().n,1);
});

test('a short cannot replace a hidden daily pick', t=>{
  const f=setup(t);
  const [first]=f.picks.today().pair;
  f.add('short01');
  f.db.exec("UPDATE videos SET duration_sec=30 WHERE id='short01'");
  f.db.prepare("INSERT INTO hidden_videos(video_id,hidden_at) VALUES(?,?)").run(first.id,new Date(initial).toISOString());
  assert.equal(f.picks.today().pair,null);
  f.add('long001');
  assert.equal(f.picks.today().pair[0].id,'long001');
});
