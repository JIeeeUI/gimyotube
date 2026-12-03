const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {openDb}=require('../src/db');
const {createCollector}=require('../src/collector');
const {createCollection}=require('../src/collection');
const {createYoutube}=require('../src/youtube');
const {createApp,startCollection}=require('../server');
const {loadConfig}=require('../src/config');
const initial=Date.parse('2026-12-02T00:00:00Z');
function setup(t,close=true) {
 const db=openDb(':memory:');if(close)t.after(()=>db.close());
 let time=initial,calls=0,fail=false;
 const fetchImpl=async raw=>{
  calls++;if(fail)return Response.json({error:{errors:[{reason:'quotaExceeded'}]}},{status:403});
  const u=new URL(raw);let items=[];
  if(u.pathname.endsWith('/search'))items=[{id:{channelId:'channel'},snippet:{title:u.searchParams.get('q')}}];
  if(u.pathname.endsWith('/channels'))items=u.searchParams.get('forHandle')==='@missing'?[]:[{id:'channel',snippet:{title:'test'},contentDetails:{relatedPlaylists:{uploads:'uploads'}}}];
  if(u.pathname.endsWith('/playlistItems'))items=[{contentDetails:{videoId:'video01'}}];
  if(u.pathname.endsWith('/videos'))items=[{id:'video01',snippet:{title:'test',channelId:'channel',channelTitle:'test',publishedAt:new Date(time).toISOString()},contentDetails:{duration:'PT1M'},status:{madeForKids:false,embeddable:true}}];
  return Response.json({items});
 };
 const youtube=createYoutube({key:'fake',fetchImpl});
 const collector=defaults=>createCollector({db,youtube,config:{defaultChannels:defaults},now:()=>time});
 return {db,collector,fetchImpl,now:()=>time,clock:n=>time=n,calls:()=>calls,fail:()=>fail=true};
}

test('C1 expanding recent twenty-channel cache to 25 refreshes immediately and skips one failed handle',async t=>{
 const entries=require('../default-channels');assert.equal(entries.length,25);
 const f=setup(t),old=entries.slice(0,20).map(c=>c.input);
 await f.collector(old).refresh();assert.equal(f.collector(old).needsRefresh,false);
 const current=entries.map(c=>c.input),expanded=f.collector(current);
 assert.equal(expanded.needsRefresh,true);const before=f.calls();
 await expanded.ensureFresh();assert.ok(f.calls()>before);assert.equal(expanded.needsRefresh,false);
 const partial=f.collector(['@missing',...current]);const result=await partial.refresh();
 assert.equal(result.skipped,1);assert.equal(result.videos,1);
 assert.equal(f.db.prepare('SELECT count(*) n FROM default_channels').get().n,25);
 assert.equal(partial.needsRefresh,false);
});
test('H2 signatures are sorted, persist only full success, and changed defaults refresh recent cache',async t=>{
 const f=setup(t),a=f.collector(['@b','@a']);await a.collectChannel('@a');
 assert.equal(f.db.prepare('SELECT count(*) n FROM app_state').get().n,0);
 assert.equal(a.needsRefresh,true);await a.ensureFresh();
 const state=f.db.prepare('SELECT value FROM app_state WHERE key=?').get('default_channels_signature');
 assert.equal(state.value,createHash('sha256').update(JSON.stringify({channels:['@a','@b'],excludedPlaylists:require('../default-channels').filter(c=>c.excludedPlaylistId).map(c=>[c.input,c.excludedPlaylistId]).sort()})).digest('hex'));
 const b=f.collector(['@a','@b']),before=f.calls();assert.equal(b.needsRefresh,false);await b.ensureFresh();assert.equal(f.calls(),before);
 const c=f.collector(['@a','@new']);assert.equal(c.needsRefresh,true);await c.ensureFresh();assert.ok(f.calls()>before);assert.equal(c.needsRefresh,false);
 f.clock(initial+864e5);assert.equal(c.needsRefresh,true);
});
test('H2 partial skips persist full success time across restarts and do not retry each hour',async t=>{
 const f=setup(t);f.db.prepare('INSERT INTO channels(id,name,fetched_at) VALUES(?,?,?)').run('old','old',new Date(initial-2*864e5).toISOString());
 const a=f.collector(['@a','@missing']);assert.equal((await a.refresh()).skipped,1);
 f.clock(initial+3600000);const b=f.collector(['@missing','@a']);const before=f.calls();
 assert.equal(b.needsRefresh,false);await b.ensureFresh();assert.equal(f.calls(),before);
});
test('H2 failed refresh leaves signature unchanged and honors ten minute cooldown',async t=>{
 const f=setup(t);await f.collector(['@a']).refresh();const state=f.db.prepare('SELECT * FROM app_state ORDER BY key').all();
 f.fail();const collector=f.collector(['@changed']),manager=createCollection(collector,{now:f.now});
 await manager.start();assert.equal(manager.errorKind,'quota');assert.equal(collector.needsRefresh,true);
 assert.deepEqual(f.db.prepare('SELECT * FROM app_state ORDER BY key').all(),state);
 const before=f.calls();f.clock(initial+599999);await manager.start();assert.equal(f.calls(),before);
 f.clock(initial+600000);await manager.start();assert.ok(f.calls()>before);
});
test('H2 startup with recent legacy cache and no signature collects without withholding cache',async t=>{
 const f=setup(t,false);await f.collector(['@a']).refresh();
 // Simulate a pre-signature database: recent cache but no persisted full-run state.
 f.db.exec('DELETE FROM app_state');
 let release;const gate=new Promise(r=>release=r);
 const config=loadConfig({DB_PATH:':memory:',YOUTUBE_API_KEY:'fake',DEFAULT_CHANNELS:'@a'});
 const app=createApp(config,{db:f.db,now:f.now,fetchImpl:async raw=>{await gate;return f.fetchImpl(raw);}});
 await new Promise(r=>app.listen(0,'127.0.0.1',r));
 t.after(async()=>{release();await app.collection.idle();await new Promise(r=>app.close(r));f.db.close();});
 const timer=startCollection(app,config);t.after(()=>clearInterval(timer));
 const get=async()=>{const res=await fetch(`http://127.0.0.1:${app.address().port}/api/feed?hard=1`,{signal:AbortSignal.timeout(1000)});assert.equal(res.status,200);return res.json();};
 const before=await get();assert.equal(before.collecting,true);assert.equal(before.stale,true);assert.deepEqual(before.videos.map(v=>v.id),['video01']);
 release();await app.collection.idle();const after=await get();assert.equal(after.collecting,false);assert.equal(after.stale,false);assert.equal(after.videos.length,1);
});

