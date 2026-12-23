const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../src/db');
const { createYoutube } = require('../src/youtube');
const { AppError } = require('../src/youtube');
const { createCollector } = require('../src/collector');
const day = 864e5;
const initial = Date.parse('2026-12-01T00:00:00Z');
const channelId = 'UC' + 'b'.repeat(22);
test('S4 resolved defaults drive feed and personal default classification',async t=>{
  const f=setup(t);await f.collector.refresh();
  const {createFeed}=require('../src/feed');const {createUserData}=require('../src/userdata');
  const feed=createFeed({db:f.db,defaultChannels:['@test'],now:()=>initial,fixture:false});
  assert.equal(feed.feedFor().videos.length,1);
  f.db.exec("INSERT INTO users(id,email) VALUES(1,'x@test.test')");
  const data=createUserData({db:f.db,feed,config:{defaultChannels:['@test'],fixture:false}});
  assert.deepEqual(data.state(1).myChannels,[{key:channelId,name:'test',isDefault:true}]);
  data.block(1,channelId);assert.equal(feed.feedFor({userId:1}).videos.length,0);
  assert.equal(data.state(1).myChannels.length,0);
});
function setup(t) {
  const db = openDb(':memory:'); t.after(() => db.close());
  let now = initial, calls = 0, fail = false;
  const orders = [];
  const youtube = createYoutube({ key: 'test-key', fetchImpl: async raw => {
    calls++;
    if (fail) throw new Error('private upstream error');
    const url = new URL(raw); let items;
    if (url.pathname.endsWith('/channels')) items = [{ id: channelId, snippet: { title: 'test' }, contentDetails: { relatedPlaylists: { uploads: 'uploads' } } }];
    else if (url.pathname.endsWith('/playlistItems')) {
      assert.equal(url.searchParams.get('maxResults'), '30');
      items = ['safe01','kids01','null01','unset01'].map(videoId => ({ contentDetails: { videoId } }));
    } else if (url.pathname.endsWith('/videos')) items = [false, true, null, undefined].map((value, i) => ({
      id: ['safe01','kids01','null01','unset01'][i], snippet: { channelId, channelTitle: 'test', title: 'title', publishedAt: new Date(initial).toISOString(), tags: ['tag'] },
      contentDetails: { duration: 'PT2M' }, status: { madeForKids: value, embeddable: true },
    }));
    else if (url.pathname.endsWith('/commentThreads')) {
      orders.push([url.searchParams.get('order'), Number(url.searchParams.get('maxResults'))]);
      items = [{ snippet: { topLevelComment: { id: url.searchParams.get('videoId') + '-comment', snippet: { textOriginal: '0:20 text', likeCount: 3, authorDisplayName: 'not-stored' } } } }];
    } else throw new Error('unexpected request');
    return new Response(JSON.stringify({ items }));
  } });
  const collector = createCollector({ db, youtube, config: { defaultChannels: ['@test'] }, now: () => now });
  return { db, collector, youtube, orders, calls: () => calls, clock: value => { now = value; }, fail: () => { fail = true; } };
}
test('refresh stores flags, deduplicates comments and counts every API call', async t => {
  const f = setup(t); const result = await f.collector.refresh();
  assert.equal(result.videos, 4); assert.equal(result.comments, 4); assert.equal(result.stats.calls, 11); assert.equal(f.calls(), 11);
  assert.deepEqual(f.db.prepare('SELECT made_for_kids FROM videos ORDER BY id').all().map(r => r.made_for_kids), [1,null,0,null]);
  assert.deepEqual(f.db.prepare('SELECT id FROM videos WHERE made_for_kids=0').all().map(r => r.id), ['safe01']);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM yt_comments').get().n, 4);
  assert.ok(!JSON.stringify(f.db.prepare('SELECT * FROM yt_comments').all()).includes('not-stored'));
  assert.ok(!f.db.prepare('PRAGMA table_info(yt_comments)').all().some(c => /author/.test(c.name)));
  assert.equal(f.orders.filter(([order, max]) => order === 'relevance' && max === 50).length, 4);
  assert.equal(f.orders.filter(([order, max]) => order === 'time' && max === 30).length, 4);
});
test('ensureFresh skips before the 15:00 KST boundary and collects after it', async t => {
  const f = setup(t); await f.collector.refresh(); const before = f.calls();
  f.clock(initial + 5 * 3600e3); const skipped = await f.collector.ensureFresh();
  assert.equal(f.calls(), before); assert.equal(skipped.stats.calls, 0);
  f.clock(initial + 31 * 3600e3); const collected = await f.collector.ensureFresh();
  assert.equal(f.calls(), before + 10); assert.equal(collected.stats.calls, 10); // cached channel mapping saves resolution
});
test('purge removes >30 day cache but retains boundary and personal bookmarks', async t => {
  const f = setup(t); await f.collector.refresh();
  f.db.exec("INSERT INTO users(id,email) VALUES(1,'x@test.test'); INSERT INTO bookmarks(user_id,video_id) VALUES(1,'safe01')");
  f.clock(initial + 30 * day); f.collector.purgeExpired(); assert.equal(f.db.prepare('SELECT count(*) AS n FROM videos').get().n, 4);
  f.clock(initial + 31 * day); f.collector.purgeExpired();
  for (const table of ['videos','yt_comments','channels']) assert.equal(f.db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n, 0);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM bookmarks').get().n, 1);
});
test('failure preserves unexpired cache and reports calls without upstream error', async t => {
  const f = setup(t); await f.collector.refresh();
  const rows = f.db.prepare('SELECT * FROM videos').all();
  f.clock(initial + 25 * 3600e3); f.fail();
  await assert.rejects(f.collector.ensureFresh(), e => e.kind === 'offline' && e.stats.calls === 1 && !JSON.stringify(e).includes('private'));
  assert.deepEqual(f.db.prepare('SELECT * FROM videos').all(), rows);
  f.clock(initial + 31 * day);
  await assert.rejects(f.collector.ensureFresh());
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM videos').get().n, 0);
});
test('one video comment failure preserves its cached comments and collection continues', async t => {
  const f = setup(t); await f.collector.refresh();
  f.clock(initial + 25 * 3600e3); // recent comments intentionally skip the upstream now
  const original = f.youtube.getComments;
  f.youtube.getComments = async (id, options) => {
    if (id === 'safe01' && options.order === 'time') throw new AppError('offline');
    return original(id, options);
  };
  const result = await f.collector.refresh();
  assert.equal(result.videos, 4); assert.equal(result.comments, 3);
  assert.equal(f.db.prepare("SELECT count(*) AS n FROM yt_comments WHERE video_id='safe01'").get().n, 1);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM videos').get().n, 4);
});
test('comment quota or auth failure aborts and preserves the complete cache', async t => {
  const f = setup(t); await f.collector.refresh();
  f.clock(initial + 25 * 3600e3);
  const before = f.db.prepare('SELECT * FROM videos').all();
  const comments = f.db.prepare('SELECT * FROM yt_comments').all();
  for (const kind of ['quota','auth']) {
    f.youtube.getComments = async () => { throw new AppError(kind); };
    await assert.rejects(f.collector.refresh(), e => e.kind === kind);
    assert.deepEqual(f.db.prepare('SELECT * FROM videos').all(), before);
    assert.deepEqual(f.db.prepare('SELECT * FROM yt_comments').all(), comments);
  }
});
test('active user channels join defaults while blocked and removed channels do not', async t => {
  const f = setup(t);
  f.db.exec("INSERT INTO users(id,email) VALUES(1,'x@test.test'); INSERT INTO user_channels(user_id,key,name,removed,blocked) VALUES(1,'@test','test',0,0),(1,'Other Name','Other Name',0,0),(1,'Blocked','Blocked',0,1),(1,'Removed','Removed',1,0)");
  const inputs = [], original = f.youtube.resolveChannel;
  f.youtube.resolveChannel = async input => { inputs.push(input); return original(input === 'Other Name' ? '@alias' : input); };
  const result = await f.collector.refresh();
  assert.deepEqual(inputs, ['@test','Other Name']);
  assert.equal(result.videos, 4); assert.equal(f.orders.length, 8);
});
test('collectChannel immediately stores just that channel without marking all channels fresh', async t => {
  const f = setup(t); const inputs = [], original = f.youtube.resolveChannel;
  f.youtube.resolveChannel = async input => { inputs.push(input); return original(input); };
  const result = await f.collector.collectChannel(channelId);
  assert.deepEqual(inputs, [channelId]); assert.equal(result.videos, 4);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM videos').get().n, 4);
  await f.collector.ensureFresh(); assert.deepEqual(inputs, [channelId, '@test']);
});
test('concurrent refresh calls share one collection', async t => {
  const f = setup(t); const [a,b] = await Promise.all([f.collector.refresh(), f.collector.refresh()]);
  assert.deepEqual(a,b); assert.equal(f.calls(), 11);
});
test('recreated collector uses the persisted successful collection time', async t => {
  const f = setup(t); await f.collector.refresh(); const count = f.calls();
  const restarted = createCollector({ db: f.db, youtube: f.youtube, config: { defaultChannels: ['@test'] }, now: () => initial + 5 * 3600e3 });
  const result = await restarted.ensureFresh();
  assert.equal(result.stats.calls, 0); assert.equal(f.calls(), count);
});
test('call accounting includes two channels, 60 videos in batches and both comment orders', async t => {
  const db = openDb(':memory:'); t.after(() => db.close());
  let calls = 0;
  const youtube = createYoutube({ key: 'synthetic', fetchImpl: async raw => {
    calls++; const url = new URL(raw); let items;
    if (url.pathname.endsWith('/channels')) {
      const id = url.searchParams.get('forHandle');
      items = [{ id, snippet: { title: id }, contentDetails: { relatedPlaylists: { uploads: id } } }];
    } else if (url.pathname.endsWith('/playlistItems')) {
      const id = url.searchParams.get('playlistId');
      items = Array.from({ length: 30 }, (_, i) => ({ contentDetails: { videoId: `${id}-${i}` } }));
    } else if (url.pathname.endsWith('/videos')) {
      items = url.searchParams.get('id').split(',').map(id => ({ id, snippet: { title: id, channelId: id.split('-')[0], channelTitle: 'test', publishedAt: new Date(initial).toISOString() }, contentDetails: { duration: 'PT1M' }, status: { madeForKids: false, embeddable: true } }));
    } else if (url.pathname.endsWith('/commentThreads')) items = [];
    else throw new Error('unexpected resource');
    return new Response(JSON.stringify({ items }));
  } });
  const collector = createCollector({ db, youtube, config: { defaultChannels: ['@one','@two'] }, now: () => initial });
  const result = await collector.refresh();
  assert.equal(result.videos, 60); assert.equal(result.stats.calls, 126); assert.equal(calls, 126);
});

test('S3 invalid personal channel is skipped while default videos are committed',async t=>{
  const f=setup(t);f.db.exec("INSERT INTO users(id,email) VALUES(1,'x@test.test'); INSERT INTO user_channels(user_id,key,name) VALUES(1,'missing','missing')");
  const resolve=f.youtube.resolveChannel;
  f.youtube.resolveChannel=async input=>{if(input==='missing') throw new AppError('channel_not_found');return resolve(input);};
  const result=await f.collector.refresh();assert.equal(result.skipped,1);assert.equal(result.videos,4);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM videos').get().n,4);
});

test('S3 schema failure in one default playlist skips that channel only',async t=>{
  const f=setup(t),resolve=f.youtube.resolveChannel,list=f.youtube.listUploadIds;
  f.youtube.resolveChannel=async input=>input==='bad'?{channelId:'bad',title:'bad',uploadsPlaylistId:'bad'}:resolve(input);
  f.youtube.listUploadIds=async id=>{if(id==='bad') throw new AppError('schema');return list(id);};
  const collector=createCollector({db:f.db,youtube:f.youtube,config:{defaultChannels:['bad','@test']},now:()=>initial});
  const result=await collector.refresh();assert.equal(result.skipped,1);assert.equal(result.videos,4);
  assert.equal(f.db.prepare("SELECT count(*) AS n FROM channels WHERE id='bad'").get().n,0);
});

test('S3 all skipped channels preserve old cache and do not mark a refresh successful',async t=>{
  const f=setup(t);await f.collector.refresh();f.clock(initial+25*3600e3);
  const before=['channels','videos','yt_comments'].map(table=>f.db.prepare(`SELECT * FROM ${table}`).all());
  let attempts=0;f.youtube.listUploadIds=async()=>{attempts++;throw new AppError('channel_not_found');}; // cached mapping bypasses resolve
  await assert.rejects(f.collector.ensureFresh(),e=>e.kind==='channel_not_found' && e.skipped===1);
  assert.deepEqual(['channels','videos','yt_comments'].map(table=>f.db.prepare(`SELECT * FROM ${table}`).all()),before);
  await assert.rejects(f.collector.ensureFresh());assert.equal(attempts,2);
});

test('S3 channel-wide quota auth offline and timeout abort staged collection and retain cache',async t=>{
  const f=setup(t);await f.collector.refresh();
  const before=f.db.prepare('SELECT * FROM videos').all(),resolve=f.youtube.resolveChannel;
  for(const kind of ['quota','auth','offline','timeout']) {
    f.youtube.resolveChannel=async input=>{if(input==='broken') throw new AppError(kind);return resolve(input);};
    const collector=createCollector({db:f.db,youtube:f.youtube,config:{defaultChannels:['@test','broken']},now:()=>initial+3600e3});
    await assert.rejects(collector.refresh(),e=>e.kind===kind);
    assert.deepEqual(f.db.prepare('SELECT * FROM videos').all(),before);
  }
});
