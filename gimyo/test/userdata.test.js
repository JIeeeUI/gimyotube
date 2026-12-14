const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../src/db');
const { loadConfig } = require('../src/config');
const { createSessions } = require('../src/session');
const { createUserData } = require('../src/userdata');
const { createApp } = require('../server');
const { AppError } = require('../src/youtube');
const now = Date.parse('2026-12-01T00:00:00Z');
async function setup(t, options = {}) {
  const db = options.db || openDb(':memory:'); t.after(() => db.close());
  db.exec("INSERT INTO users(id,email) VALUES(1,'a@test.test'),(2,'b@test.test')");
  const sessions = createSessions(db, { now: () => now });
  const cookies = [null, `gimyo_sid=${sessions.create(1)}`, `gimyo_sid=${sessions.create(2)}`];
  const config = loadConfig({ DB_PATH: ':memory:', FIXTURE: options.live ? '' : '1', YOUTUBE_API_KEY: options.live ? 'synthetic' : '', DEFAULT_CHANNELS: 'Default' });
  const app = createApp(config, { db, sessions, now: () => now,
    youtube: options.youtube || { resolveChannel: async () => { throw new Error('unexpected YouTube call'); } },
    collector: options.collector || { ensureFresh: async () => {}, collectChannel: async () => { throw new Error('unexpected collection'); } },
    fetchImpl: async () => { throw new Error('external calls forbidden'); },
  });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => app.close(err => err ? reject(err) : resolve())));
  async function req(path, method = 'GET', body, user = 1) {
    const r = await fetch(`http://127.0.0.1:${app.address().port}${path}`, { method,
      headers: { 'X-Gimyo': '1', 'Content-Type': 'application/json', ...(cookies[user] ? { Cookie: cookies[user] } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text(); return { status: r.status, data: text ? JSON.parse(text) : null, cookie: r.headers.get('set-cookie') };
  }
  const state = async (user = 1) => (await req('/api/me/state', 'GET', undefined, user)).data;
  return { db, req, state, app, sessions, cookies };
}
test('every personal route requires a session', async t => {
  const f = await setup(t);
  for (const [method,path,body] of [
    ['GET','/api/me/state'], ['PUT','/api/me/bookmarks/vid-01'], ['DELETE','/api/me/bookmarks/vid-01'],
    ['POST','/api/me/bookmarks/order',{ videoIds: [] }], ['POST','/api/me/channels',{ input: 'x' }],
    ['DELETE','/api/me/channels/x'], ['POST','/api/me/blocked',{ channel: 'x' }], ['DELETE','/api/me/blocked/x'],
    ['POST','/api/me/channels/reset'], ['GET','/api/me/unknown'],
  ]) {
    const r = await f.req(path, method, body, 0); assert.equal(r.status,401,path); assert.equal(r.data.error.code,'login_required');
  }
});
test('bookmarks append once, preserve order and hide unavailable or kids videos', async t => {
  const f = await setup(t);
  for (const id of ['vid-01','vid-02','vid-01','vid-kids-true','vid-kids-null','missing01']) assert.equal((await f.req(`/api/me/bookmarks/${id}`, 'PUT')).status,204);
  const rows = (await f.state()).bookmarks;
  assert.deepEqual(rows.map(r => r.videoId), ['vid-01','vid-02','vid-kids-true','vid-kids-null','missing01']);
  assert.equal(rows[0].video.id,'vid-01'); assert.match(rows[0].savedAt,/Z$/);
  assert.ok(rows.slice(2).every(r => r.video === null));
  assert.equal((await f.req('/api/me/bookmarks/short','PUT')).data.error.code,'bad_id');
  await f.req('/api/me/bookmarks/vid-02','DELETE'); assert.equal((await f.state()).bookmarks.length,4);
});
test('reorder accepts only the exact owned set with no duplicate IDs', async t => {
  const f = await setup(t);
  for (const id of ['vid-01','vid-02']) await f.req(`/api/me/bookmarks/${id}`,'PUT');
  for (const videoIds of [['vid-01'],['vid-01','vid-01'],['vid-01','vid-03'],null]) {
    const r = await f.req('/api/me/bookmarks/order','POST',{ videoIds }); assert.equal(r.status,400); assert.equal(r.data.error.code,'bad_order');
  }
  assert.equal((await f.req('/api/me/bookmarks/order','POST',{ videoIds:['vid-02','vid-01'] })).status,204);
  assert.deepEqual((await f.state()).bookmarks.map(r => r.videoId),['vid-02','vid-01']);
});
test('A cannot affect B bookmarks, channels or blocks through body, query or route', async t => {
  const f = await setup(t);
  await f.req('/api/me/bookmarks/vid-02','PUT',undefined,2);
  await f.req('/api/me/channels','POST',{ input:'B channel' },2);
  await f.req('/api/me/blocked','POST',{ channel:'B blocked' },2);
  const before = await f.state(2);
  await f.req('/api/me/bookmarks/vid-01?userId=2','PUT',{ user_id:2 });
  await f.req('/api/me/bookmarks/vid-02','DELETE',{ userId:2 });
  await f.req('/api/me/channels','POST',{ input:'A channel',userId:2 });
  await f.req('/api/me/channels/b%20channel','DELETE',{ user_id:2 });
  await f.req('/api/me/blocked','POST',{ channel:'A blocked',userId:2 });
  await f.req('/api/me/blocked/b%20blocked','DELETE',{ userId:2 });
  assert.equal((await f.req('/api/me/2/state')).status,404);
  assert.deepEqual(await f.state(2),before);
  assert.deepEqual((await f.state()).bookmarks.map(r => r.videoId),['vid-01']);
  assert.ok(!(await f.state()).myChannels.some(c => c.name==='B channel'));
  assert.ok(!(await f.state()).blockedChannels.some(c => c.name==='B blocked'));
});
test('fixture channels retain names, return 200 and never call YouTube', async t => {
  const f = await setup(t);
  const r = await f.req('/api/me/channels','POST',{input:' My Channel '});
  assert.equal(r.status,200); assert.deepEqual(r.data,{channel:{key:'my channel',name:'My Channel'}});
  await f.req('/api/me/channels','POST',{input:'My Channel'});
  assert.equal((await f.state()).myChannels.filter(c => c.key==='my channel').length,1);
});
test('opaque channel keys containing URL characters round-trip through encoded paths', async t => {
  const f = await setup(t);
  const added = await f.req('/api/me/channels','POST',{input:'https://youtube.com/@test'});
  assert.equal(added.status,200);
  const key = added.data.channel.key;
  await f.req('/api/me/blocked','POST',{channel:key});
  assert.equal((await f.req(`/api/me/blocked/${encodeURIComponent(key)}`,'DELETE')).status,204);
  assert.equal((await f.state()).blockedChannels.length,0);
  assert.equal((await f.req(`/api/me/channels/${encodeURIComponent(key)}`,'DELETE')).status,204);
});
test('fixture defaults, block/unblock, remove and reset agree with feed', async t => {
  const f = await setup(t); const initial = await f.state();
  assert.equal(initial.myChannels.length,4); assert.ok(initial.myChannels.every(c => c.isDefault));
  const target = initial.myChannels.find(c => c.name==='기묘한 밤');
  await f.req('/api/me/bookmarks/vid-01','PUT');
  f.db.exec("INSERT INTO picks(user_id,date,video_id) VALUES(1,'2026-12-01','vid-01')");
  await f.req('/api/me/blocked','POST',{channel:target.key});
  assert.ok(!(await f.state()).myChannels.some(c => c.key===target.key));
  assert.equal((await f.state()).blockedChannels.length,1);
  assert.ok((await f.req('/api/feed?hard=1')).data.videos.every(v => v.channelName!=='기묘한 밤'));
  assert.ok((await f.req('/api/feed?hard=1','GET',undefined,2)).data.videos.some(v => v.channelName==='기묘한 밤'));
  await f.req(`/api/me/blocked/${encodeURIComponent(target.key)}`,'DELETE');
  assert.equal((await f.state()).blockedChannels.length,0);
  assert.ok(!(await f.state()).myChannels.some(c => c.key===target.key));
  assert.ok((await f.req('/api/feed?hard=1')).data.videos.every(v => v.channelName!=='기묘한 밤'));
  await f.req('/api/me/channels/reset','POST');
  assert.deepEqual((await f.state()).myChannels,initial.myChannels);
  assert.equal((await f.state()).bookmarks.length,1); assert.equal(f.db.prepare('SELECT count(*) AS n FROM picks').get().n,1);
  await f.req(`/api/me/channels/${encodeURIComponent(target.key)}`,'DELETE');
  assert.ok(!(await f.state()).myChannels.some(c => c.key===target.key));
});
test('live new channel resolves and collects immediately; duplicate returns 200', async t => {
  let collected = 0, f;
  f = await setup(t,{live:true,youtube:{resolveChannel:async input => {
    assert.equal(input,'@new'); return {channelId:'UCnew',title:'New',uploadsPlaylistId:'uploads'};
  }},collector:{ensureFresh:async()=>{},collectChannel:async id => {
    collected++; assert.equal(id,'UCnew');
    f.db.prepare('INSERT OR IGNORE INTO videos(id,channel_id,channel_name,title,duration_sec,published_at,fetched_at,made_for_kids,embeddable) VALUES(?,?,?,?,?,?,?,?,?)')
      .run('newvid1','UCnew','New','new',60,new Date(now).toISOString(),new Date(now).toISOString(),0,1);
  }}});
  assert.deepEqual((await f.state()).myChannels,[{key:'default',name:'Default',isDefault:true}]);
  const r = await f.req('/api/me/channels','POST',{input:'@new'}); assert.equal(r.status,201); assert.deepEqual(r.data,{channel:{key:'UCnew',name:'New'}});
  assert.equal(collected,1); assert.equal((await f.req('/api/feed?hard=1')).data.videos[0].id,'newvid1');
  assert.equal((await f.req('/api/feed?hard=1','GET',undefined,2)).data.videos.length,0);
  assert.equal((await f.req('/api/me/channels','POST',{input:'@new'})).status,200);
  assert.equal((await f.state()).myChannels.filter(c=>c.key==='UCnew').length,1);
});
test('live collection failure does not undo channel addition; resolution failure is 422', async t => {
  const f = await setup(t,{live:true,youtube:{resolveChannel:async input=>{
    if(input==='missing') throw new AppError('channel_not_found');
    return {channelId:'UCnew',title:'New'};
  }},collector:{ensureFresh:async()=>{},collectChannel:async()=>{throw new Error('private upstream');}}});
  assert.equal((await f.req('/api/me/channels','POST',{input:'new'})).status,201);
  assert.ok((await f.state()).myChannels.some(c=>c.key==='UCnew'));
  const bad = await f.req('/api/me/channels','POST',{input:'missing'}); assert.equal(bad.status,422); assert.equal(bad.data.error.code,'channel_not_found');
});
test('deletion removes every personal table and sessions without deleting B data', async t => {
  const f = await setup(t);
  f.db.exec(`
    INSERT INTO bookmarks(user_id,video_id) VALUES(1,'vid-01'),(2,'vid-02');
    INSERT INTO user_channels(user_id,key,name) VALUES(1,'mine','mine'),(2,'other','other');
    INSERT INTO picks(user_id,date,video_id) VALUES(1,'2026-12-01','vid-01'),(2,'2026-12-01','vid-02');
    INSERT INTO gimyo_comments(id,user_id,video_id,text) VALUES(1,1,'vid-01','private A'),(2,2,'vid-02','B');
    INSERT INTO comment_recs(comment_id,user_id) VALUES(2,1),(2,2),(1,2);
    INSERT INTO reports(comment_id,user_id) VALUES(2,1),(2,2),(1,2);
  `);
  const r = await f.req('/api/me','DELETE',{confirm:true,userId:2}); assert.equal(r.status,204); assert.match(r.cookie,/Max-Age=0/);
  for(const table of ['bookmarks','user_channels','picks','gimyo_comments','comment_recs','reports','sessions']) {
    assert.equal(f.db.prepare(`SELECT count(*) AS n FROM ${table} WHERE user_id=1`).get().n,0,table);
    assert.equal(f.db.prepare(`SELECT count(*) AS n FROM ${table} WHERE user_id=2`).get().n,1,table);
  }
  assert.deepEqual((await f.req('/api/me')).data,{user:null}); assert.equal((await f.req('/api/me/state')).status,401);
  assert.equal((await f.req('/api/me','GET',undefined,2)).data.user.id,2);
});
test('account deletion rolls back all data when a database deletion fails', async t => {
  const f = await setup(t); await f.req('/api/me/bookmarks/vid-01','PUT');
  f.db.exec("CREATE TRIGGER prevent_delete BEFORE DELETE ON users BEGIN SELECT RAISE(ABORT,'test failure'); END");
  assert.equal((await f.req('/api/me','DELETE',{confirm:true})).status,500);
  assert.equal((await f.state()).bookmarks.length,1); assert.equal((await f.req('/api/me')).data.user.id,1);
});
test('service rejects missing users rather than accepting arbitrary owner IDs', t => {
  const db = openDb(':memory:'); t.after(()=>db.close());
  const data = createUserData({db,config:{defaultChannels:[],fixture:true},feed:{videoById:()=>null}});
  assert.throws(()=>data.state(999),e=>e.code==='login_required');
});

test('S2 legacy reused user ID has a fresh comment rate limit after HTTP withdrawal',async t=>{
  const {DatabaseSync}=require('node:sqlite');
  const {mkdtempSync,rmSync}=require('node:fs');const {tmpdir}=require('node:os');const {join}=require('node:path');
  const dir=mkdtempSync(join(tmpdir(),'gimyo-legacy-rate-')),file=join(dir,'legacy.db');
  const old=new DatabaseSync(file);
  old.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,google_sub TEXT UNIQUE,email TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT '2026-12-01T00:00:00Z')");
  const schema=old.prepare("SELECT sql FROM sqlite_master WHERE name='users'").get().sql;old.close();
  const f=await setup(t,{db:openDb(file)});
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  assert.equal(f.db.prepare("SELECT sql FROM sqlite_master WHERE name='users'").get().sql,schema);
  const videoId=(await f.req('/api/picks/today?hard=1')).data.pair[0].id;
  for(let i=0;i<5;i++) assert.equal((await f.req('/api/comments','POST',{videoId,text:'old'},2)).status,201);
  assert.equal((await f.req('/api/comments','POST',{videoId,text:'sixth'},2)).status,429);
  // Failed withdrawal must retain the old user's rate limit.
  f.db.exec("CREATE TRIGGER reject_withdraw BEFORE DELETE ON users BEGIN SELECT RAISE(ABORT,'test'); END");
  assert.equal((await f.req('/api/me','DELETE',{confirm:true},2)).status,500);
  assert.equal((await f.req('/api/comments','POST',{videoId,text:'still limited'},2)).status,429);
  f.db.exec('DROP TRIGGER reject_withdraw');
  assert.equal((await f.req('/api/me','DELETE',{confirm:true},2)).status,204);
  const id=f.db.prepare("INSERT INTO users(email) VALUES('new@test.test') RETURNING id").get().id;
  assert.equal(id,2,'legacy schema reuses deleted highest ID');
  f.cookies[2]=`gimyo_sid=${f.sessions.create(id)}`;
  assert.equal((await f.req('/api/comments','POST',{videoId,text:'new user'},2)).status,201);
});

test('adding a channel responds within 20s during full refresh and collection continues', async t => {
  const {createCollector}=require('../src/collector');
  const db=openDb(':memory:'); t.after(()=>db.close());
  db.exec("INSERT INTO users(id,email) VALUES(1,'user@test.test')");
  const gate=Promise.withResolvers(), started=Promise.withResolvers();
  const config={fixture:false,defaultChannels:['Default']};
  const youtube={
    stats:{calls:0},
    async resolveChannel(input) {
      if(input==='Default'){started.resolve();await gate.promise;}
      const id=input==='Default'?'Default':'UCnew';
      return {channelId:id,title:id,uploadsPlaylistId:id};
    },
    listUploadIds:async id=>id==='Default'?[]:['newvid1'],
    getVideos:async ids=>ids.map(id=>({id,channelId:'UCnew',channelName:'UCnew',title:'미스터리',
      durationSec:600,publishedAt:new Date(now).toISOString(),tags:[],madeForKids:false,embeddable:true})),
    getComments:async()=>[]
  };
  const collector=createCollector({db,youtube,config,now:()=>now});
  const data=createUserData({db,collector,youtube,config});
  const full=collector.refresh();
  await started.promise;
  t.mock.timers.enable({apis:['setTimeout']});
  let response;
  const added=data.addChannel(1,'@new').then(result=>response=result);
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(data.state(1).myChannels.some(c=>c.key==='UCnew'));
  t.mock.timers.tick(20000);
  await new Promise(resolve=>setImmediate(resolve));
  try {
    assert.equal(response?.created,true);
    assert.equal(db.prepare('SELECT count(*) n FROM videos').get().n,0);
  } finally {
    gate.resolve();
    await Promise.all([full,added]);
    await new Promise(resolve=>setImmediate(resolve));
  }
  assert.equal(db.prepare('SELECT channel_id FROM videos WHERE id=?').get('newvid1')?.channel_id,'UCnew');
});

for (const [table,limit,code] of [['bookmarks',500,'bookmark_limit'],['user_hidden_videos',1000,'hidden_limit']]) {
  test(table+' caps new items per user and permits retries at capacity', async t=>{
    const {db,req}=await setup(t);
    const bookmarks=table==='bookmarks';
    const insert=db.prepare(bookmarks
      ? "INSERT INTO bookmarks(user_id,video_id,position,saved_at) VALUES(1,?,?,'old')"
      : "INSERT INTO user_hidden_videos(user_id,video_id,hidden_at) VALUES(1,?,?)");
    for(let i=1;i<limit;i++)insert.run(String(i).padStart(11,'0'),i);
    const save=(videoId,user=1)=>bookmarks
      ? req('/api/me/bookmarks/'+videoId,'PUT',undefined,user)
      : req('/api/me/hidden-videos','POST',{videoId},user);
    for(let i=0;i<2;i++)assert.equal((await save('missing0001')).status,204);
    const result=await save('missing0002');
    assert.equal(result.status,409);
    assert.equal(result.data.error.code,code);
    assert.match(result.data.error.message,new RegExp(limit+'개'));
    assert.equal(db.prepare('SELECT count(*) n FROM '+table+' WHERE user_id=1').get().n,limit);
    assert.equal((await save('missing0002',2)).status,204);
  });
}
