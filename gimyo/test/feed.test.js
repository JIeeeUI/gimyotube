const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../src/db');
const { createFeed, loadFixtures } = require('../src/feed');
const { createApp } = require('../server');
const { loadConfig } = require('../src/config');
const { createSessions } = require('../src/session');
const { createCollector } = require('../src/collector');
const { AppError } = require('../src/youtube');
const now = Date.parse('2026-12-01T00:00:00Z');
function dbFor(t) { const db = openDb(':memory:'); t.after(() => db.close()); return db; }
function noPrivateKeys(value) {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    assert.ok(!['author','likeCount','like_count'].includes(key), key); noPrivateKeys(child);
  }
}
function seed(db, { id = 'live01', channel = 'default', kids = 0, age = 0, fixture = 0 } = {}) {
  db.prepare('INSERT INTO videos(id,channel_id,channel_name,title,duration_sec,published_at,made_for_kids,embeddable,fetched_at,fixture,tags) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, channel, channel, '폐가 AI', 100, new Date(now).toISOString(), kids, 1, new Date(now - age).toISOString(), fixture, '["#폐가","AI"]');
}

test('H1 raw tags match exactly after hash whitespace and case normalization; titles remain substring matches',t=>{
  const db=dbFor(t),feed=createFeed({db,defaultChannels:['default'],fixture:false,now:()=>now});
  const cases=[
    ['partial','이야기',['공포게임추천'],'공포게임',false],
    ['hash','이야기',['#공포게임'],'공포게임',true],
    ['space','이야기',['공포 게임'],'공포게임',true],
    ['title','새로운 공포 게임 이야기',[],'공포게임',true],
    ['case','이야기',[' # HoRRoR Game '],'horror game',true],
    ['suffix','이야기',['horrorgames'],'horror game',false],
    ['engtitle','New HORROR GAME story',[],'horror game',true],
  ];
  for(const [id,title,tags,query,expected] of cases){
    db.exec('DELETE FROM videos');seed(db,{id});
    db.prepare('UPDATE videos SET title=?,tags=? WHERE id=?').run(title,JSON.stringify(tags),id);
    assert.deepEqual(feed.feedFor({tag:query,hard:true}).videos.map(v=>v.id),expected?[id]:[],id);
    assert.deepEqual(feed.featuredTags([query],{hard:true}),expected?[query]:[],id);
  }
});
test('fixture source copies 13 videos, preserves real IDs and excludes two unsafe videos', t => {
  const db = dbFor(t); const defaults = loadFixtures(db, { now: () => now });
  assert.equal(db.prepare('SELECT count(*) AS n FROM videos WHERE fixture=1').get().n, 13);
  const feed = createFeed({ db, defaultChannels: defaults, fixture: true, now: () => now });
  const videos = feed.feedFor({ userId: null }).videos;
  assert.equal(videos.length, 11); assert.ok(videos.some(v => v.id === 'jNQXAC9IVRw')); assert.ok(videos.some(v => v.id === 'aqz-KE-bpKQ'));
  assert.equal(feed.videoById('vid-kids-true'), null); assert.equal(feed.videoById('vid-kids-null'), null);
  assert.equal(feed.videoById('vid-01').video.durationSec, 868);
  noPrivateKeys(videos); noPrivateKeys(feed.videoById('vid-01'));
});
test('tag search handles hash prefix and case, with bounded limits', t => {
  const db = dbFor(t); const defaults = loadFixtures(db, { now: () => now });
  const f = createFeed({ db, defaultChannels: defaults, fixture: true, now: () => now });
  assert.deepEqual(f.feedFor({ tag: '폐가' }).videos, f.feedFor({ tag: '#폐가' }).videos);
  assert.ok(f.feedFor({ tag: '폐가' }).videos.length > 0);
  assert.deepEqual(f.feedFor({ tag: 'ai' }).videos, f.feedFor({ tag: 'AI' }).videos);
  assert.equal(f.feedFor({ limit: '2' }).videos.length, 2);
  assert.ok(f.feedFor({ tag: 'no match' }).videos.length === 0);
});
test('personal additions, blocks and removals affect only that user', t => {
  const db = dbFor(t); seed(db); seed(db, { id: 'extra01', channel: 'extra' });
  db.exec("INSERT INTO users(id,email) VALUES(1,'a@test.test'),(2,'b@test.test'); INSERT INTO user_channels(user_id,key,name,blocked,removed) VALUES(1,'default','default',1,0),(1,'extra','extra',0,0)");
  const f = createFeed({ db, defaultChannels: ['default'], fixture: false, now: () => now });
  assert.deepEqual(f.feedFor({ userId: 1 }).videos.map(v => v.id), ['extra01']);
  assert.deepEqual(f.feedFor({ userId: 2 }).videos.map(v => v.id), ['live01']);
  assert.deepEqual(f.feedFor({}).videos.map(v => v.id), ['live01']);
  db.exec("UPDATE user_channels SET blocked=0, removed=1 WHERE key='default'");
  assert.deepEqual(f.feedFor({ userId: 1 }).videos.map(v => v.id), ['extra01']);
});
test('comments prioritize timestamps; no timestamp uses likes without exposing counts', t => {
  const db = dbFor(t); const defaults = loadFixtures(db, { now: () => now });
  const f = createFeed({ db, defaultChannels: defaults, fixture: true, now: () => now });
  const noTime = f.videoById('vid-09'); assert.equal(noTime.video.noTimestampNote, true);
  assert.ok(noTime.comments[0].text.startsWith('분실물 대장'));
  assert.ok(noTime.comments[1].text.startsWith('마지막 쪽지'));
  assert.equal(noTime.video.comments.length, 2);
  db.prepare('INSERT INTO yt_comments(id,video_id,text,like_count,time_links,fetched_at) VALUES(?,?,?,?,?,?)').run('new-time','vid-09','0:05',0,'[5]',new Date(now).toISOString());
  const withTime = f.videoById('vid-09'); assert.equal(withTime.comments[0].id, 'new-time'); assert.equal(withTime.video.noTimestampNote, false);
  noPrivateKeys(withTime);
});
test('expired cache is never served; fixtures survive 30 day purging and modes do not mix', t => {
  const db = dbFor(t); const defaults = loadFixtures(db, { now: () => now });
  seed(db, { age: 31 * 864e5 });
  const live = createFeed({ db, defaultChannels: ['default'], fixture: false, now: () => now });
  assert.equal(live.feedFor({}).videos.length, 0); assert.equal(live.videoById('live01'), null);
  createCollector({ db, youtube: {}, config: { defaultChannels: [] }, now: () => now + 31 * 864e5 }).purgeExpired();
  assert.equal(db.prepare('SELECT count(*) AS n FROM videos WHERE fixture=1').get().n, 13);
  const f = createFeed({ db, defaultChannels: defaults, fixture: true, now: () => now + 31 * 864e5 });
  assert.equal(f.feedFor({}).videos.length, 11); assert.equal(f.feedFor({}).stale, false);
});
test('feed defaults to 60, caps at 100 and detail caps comments at 100', t => {
  const db = dbFor(t);
  for (let i = 0; i < 105; i++) seed(db, { id: `video${i.toString().padStart(3,'0')}` });
  const f = createFeed({ db, defaultChannels: ['default'], fixture: false, now: () => now });
  assert.equal(f.feedFor({}).videos.length, 60); assert.equal(f.feedFor({ limit: 200 }).videos.length, 100);
  for (let i = 0; i < 105; i++) db.prepare('INSERT INTO yt_comments(id,video_id,text,fetched_at) VALUES(?,?,?,?)').run(`c${i}`, 'video000', 'text', new Date(now).toISOString());
  assert.equal(f.videoById('video000').comments.length, 100);
});
async function appFor(t, { fixture = true, collector, db = dbFor(t), key, defaults = ['default'], fetchImpl } = {}) {
  const config = loadConfig({ DB_PATH: ':memory:', FIXTURE: fixture ? '1' : '', YOUTUBE_API_KEY: key ?? (fixture ? '' : 'synthetic-secret'), DEFAULT_CHANNELS: defaults.join(',') });
  const sessions = createSessions(db, { now: () => now });
  const app = createApp(config, { db, sessions, collector, now: () => now, fetchImpl: fetchImpl || (async () => { throw new Error('external calls forbidden'); }) });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => app.close(err => err ? reject(err) : resolve())));
  const root = `http://127.0.0.1:${app.address().port}`;
  async function get(path, cookie) {
    if (/^\/api\/(feed|config|picks\/today)$/.test(path.split('?')[0])) path += (path.includes('?') ? '&' : '?') + 'hard=1';
    const res = await fetch(root + path, { headers: cookie ? { Cookie: cookie } : {} });
    const data = await res.json(); noPrivateKeys(data); return { status: res.status, data };
  }
  return { get, db, sessions, app };
}
test('fixture HTTP config/feed/detail and invalid IDs follow the contract', async t => {
  const f = await appFor(t);
  const tags=loadConfig({}).featuredTags.filter(tag=>f.app.feed.feedFor({tag}).videos.length);
  assert.deepEqual((await f.get('/api/config')).data, { googleClientId: null, devLogin: false, mode: 'fixture', youtubeConnected: false, featuredTags:tags });
  assert.equal((await f.get('/api/feed')).data.videos.length, 11);
  assert.equal((await f.get('/api/video/jNQXAC9IVRw')).data.video.id, 'jNQXAC9IVRw');
  for (const id of ['vid-kids-true','vid-kids-null','missing01']) {
    const r = await f.get(`/api/video/${id}`); assert.equal(r.status, 404); assert.equal(r.data.error.code, 'not_found');
  }
  const bad = await f.get('/api/video/short'); assert.equal(bad.status, 400); assert.equal(bad.data.error.code, 'bad_id');
  const keyed = await appFor(t, { key: 'synthetic-secret' });
  assert.equal((await keyed.get('/api/config')).data.youtubeConnected, true);
});
test('S-A config tags use all visible videos, normalize spaces/case and honor session channels and blocks',async t=>{
 const f=await appFor(t,{fixture:false});
 for(let i=0;i<105;i++)seed(f.db,{id:'filler'+i});
 seed(f.db,{id:'match01'});f.db.exec("UPDATE videos SET title='A n A l O g',tags='[\"공 포\"]' WHERE id='match01'");
 seed(f.db,{id:'kids01',kids:1});f.db.exec("UPDATE videos SET title='귀신' WHERE id='kids01'");
 seed(f.db,{id:'daily01'});f.db.exec("UPDATE videos SET title='브이로그',tags='[\"공포툰\"]' WHERE id='daily01'");
 seed(f.db,{id:'extra01',channel:'extra'});f.db.exec("UPDATE videos SET title='사건사고' WHERE id='extra01'");
 f.db.exec("INSERT INTO users(id,email) VALUES(1,'tag@test.test'); INSERT INTO user_channels(user_id,key,name,blocked) VALUES(1,'default','default',1),(1,'extra','extra',0)");
 assert.deepEqual((await f.get('/api/config')).data.featuredTags,['공포']);
 assert.deepEqual((await f.get('/api/config',`gimyo_sid=${f.sessions.create(1)}`)).data.featuredTags,['사건사고']);
 assert.equal(f.app.feed.feedFor({tag:'an alog'}).videos.length,1);
 f.db.exec("UPDATE videos SET title='none',tags='[]' WHERE id='match01'");assert.deepEqual((await f.get('/api/config')).data.featuredTags,[]);
});

test('R1 HTTP shuffle preserves eligibility, stable seeds, tags and daily pair',async t=>{
  const f=await appFor(t);const ids=r=>r.data.videos.map(v=>v.id);
  const pair=(await f.get('/api/picks/today')).data.pair;
  f.db.exec("INSERT INTO users(id,email) VALUES(1,'shuffle@test.test'); INSERT INTO user_channels(user_id,key,name,blocked) VALUES(1,'기묘한 밤','기묘한 밤',1)");
  const cookie=`gimyo_sid=${f.sessions.create(1)}`;
  for(const who of [undefined,cookie]) {
    const first=ids(await f.get('/api/feed?seed=one',who));
    assert.deepEqual(ids(await f.get('/api/feed?seed=one',who)),first);
    const orders=new Set();for(let i=0;i<10;i++) {
      const order=ids(await f.get(`/api/feed?seed=s${i}`,who));orders.add(order.join(','));assert.deepEqual([...order].sort(),[...first].sort());
    }
    assert.ok(orders.size>1);
    const tagged=ids(await f.get('/api/feed?seed=one&tag='+encodeURIComponent('폐가'),who));
    assert.deepEqual(tagged,first.filter(id=>f.db.prepare('SELECT title,tags FROM videos WHERE id=?').get(id).title.includes('폐가')||f.db.prepare('SELECT tags FROM videos WHERE id=?').get(id).tags.includes('폐가')));
    assert.ok(!first.some(id=>id.includes('kids')));
  }
  const orders=new Set();for(let i=0;i<100;i++) orders.add(ids(await f.get('/api/feed')).join(','));assert.ok(orders.size>10);
  assert.deepEqual((await f.get('/api/picks/today')).data.pair,pair);
  for(const seed of ['', 'a b','한글','x'.repeat(33),'a!']) {
    const r=await f.get('/api/feed?seed='+encodeURIComponent(seed));assert.equal(r.status,400);assert.equal(r.data.error.code,'bad_seed');
  }
});

test('R1 shuffles all 90 matches before limit while internal feed stays latest first',async t=>{
  const db=dbFor(t);for(let i=0;i<90;i++) seed(db,{id:`video${String(i).padStart(3,'0')}`});
  const f=await appFor(t,{db,fixture:false,collector:{ensureFresh:async()=>{}}});
  const feed=createFeed({db,defaultChannels:['default'],fixture:false,now:()=>now});
  const original=feed.feedFor().videos.map(v=>v.id),union=new Set();
  for(let i=0;i<10;i++) {const rows=(await f.get(`/api/feed?limit=60&seed=s${i}`)).data.videos;assert.equal(rows.length,60);rows.forEach(v=>union.add(v.id));}
  assert.ok(union.size>60);assert.deepEqual(feed.feedFor().videos.map(v=>v.id),original);
  assert.deepEqual((await f.get('/api/feed?limit=100&seed=all')).data.videos.map(v=>v.id).sort(),feed.feedFor({limit:100}).videos.map(v=>v.id).sort());
});
test('HTTP resolves user session for feed block filtering', async t => {
  const f = await appFor(t);
  f.db.exec("INSERT INTO users(id,email) VALUES(1,'a@test.test'); INSERT INTO user_channels(user_id,key,name,blocked) VALUES(1,'기묘한 밤','기묘한 밤',1)");
  const cookie = `gimyo_sid=${f.sessions.create(1)}`;
  assert.ok((await f.get('/api/feed', cookie)).data.videos.every(v => v.channelName !== '기묘한 밤'));
  assert.ok((await f.get('/api/feed')).data.videos.some(v => v.channelName === '기묘한 밤'));
});
test('live feed failure returns stale cache or empty notice without secrets', async t => {
  for (const kind of ['quota','auth','offline','schema']) {
    const db = dbFor(t); seed(db, { age: 25 * 3600e3 });
    let calls = 0;
    const f = await appFor(t, { db, fixture: false, collector: { ensureFresh: async () => { calls++; const e = new AppError(kind); e.cause = new Error('https://upstream/?key=synthetic-secret'); throw e; } } });
    const cached = await f.get('/api/feed'); assert.equal(cached.status, 200); assert.equal(cached.data.stale, true); assert.equal(cached.data.videos.length, 1);
    db.exec('DELETE FROM videos');
    const empty = await f.get('/api/feed'); assert.equal(empty.data.videos.length, 0); assert.match(empty.data.notice, /[가-힣]/);
    assert.ok(!JSON.stringify(empty.data).includes('synthetic-secret')); assert.ok(!JSON.stringify(empty.data).includes('https://')); assert.equal(calls, 1);
  }
});
test('waiting on live collection leaves config requests responsive', async t => {
  let release, started;
  const entered = new Promise(resolve => { started = resolve; });
  const wait = new Promise(resolve => { release = resolve; });
  const f = await appFor(t, { fixture: false, collector: { ensureFresh: async () => { started(); await wait; } } });
  const waiting = f.get('/api/feed');
  try {
    await entered;
    const config = await f.get('/api/config'); assert.equal(config.status, 200); assert.equal(config.data.mode, 'live');
  } finally { release(); await waiting; }
});
test('live createApp wires real collector and client using fake fetch only', async t => {
  let calls = 0;
  const f = await appFor(t, { fixture: false, defaults: ['@test'], fetchImpl: async raw => {
    calls++; const url = new URL(raw); let items;
    if (url.pathname.endsWith('/channels')) items = [{ id: 'channel1', snippet: { title: '@test' }, contentDetails: { relatedPlaylists: { uploads: 'uploads' } } }];
    else if (url.pathname.endsWith('/playlistItems')) items = [{ contentDetails: { videoId: 'video01' } }];
    else if (url.pathname.endsWith('/videos')) items = [{ id: 'video01', snippet: { title: 'test', channelId: 'channel1', channelTitle: '@test', publishedAt: new Date(now).toISOString() }, contentDetails: { duration: 'PT1M' }, status: { madeForKids: false, embeddable: true } }];
    else items = [];
    return new Response(JSON.stringify({ items }));
  } });
  await f.app.collection.start();
  const r = await f.get('/api/feed'); assert.equal(r.data.videos.length, 1); assert.equal(calls, 5);
  await f.get('/api/feed'); assert.equal(calls, 5);
});
