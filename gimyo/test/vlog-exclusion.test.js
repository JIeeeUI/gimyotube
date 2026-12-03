const {test}=require('node:test');const assert=require('node:assert/strict');
const {openDb}=require('../src/db');const {createFeed}=require('../src/feed');const {createPicks}=require('../src/picks');const {createCollector}=require('../src/collector');const {createYoutube}=require('../src/youtube');const {classifyContent}=require('../src/content-filter');
const playlist='PL4Q4wmoD74BmzIi5Y3sekgRwHzlwzwRAu',day=864e5,initial=Date.parse('2026-12-03');
test('V3 HTTP excludes vlog and playlist IDs, keeps detail, and closes its ephemeral port',async t=>{
 const {createApp}=require('../server');const {loadConfig}=require('../src/config');const net=require('node:net');
 const app=createApp(loadConfig({DB_PATH:':memory:',FIXTURE:'1',YOUTUBE_API_KEY:'invalid-test-key',GOOGLE_CLIENT_ID:'',ADMIN_EMAILS:''}),{now:()=>initial,fetchImpl:async()=>{throw Error('network forbidden');}});
 await new Promise(r=>app.listen(0,'127.0.0.1',r));const port=app.address().port;assert.notEqual(port,3000);
 t.after(async()=>{if(app.listening)await new Promise(r=>app.close(r));});
 for(const [id,title] of [['vlog0001','공포 VLOG'],['list0001','미스터리 사건']])app.db.prepare('INSERT INTO videos(id,title,channel_id,channel_name,duration_sec,published_at,fetched_at,made_for_kids,embeddable,fixture) VALUES(?,?,\'기묘한 밤\',\'기묘한 밤\',60,?,?,0,1,1)').run(id,title,new Date(initial).toISOString(),new Date(initial).toISOString());
 app.db.prepare('INSERT INTO excluded_playlist_videos VALUES(?,?,?)').run(playlist,'list0001',new Date(initial).toISOString());
 for(const hard of [0,1])for(const endpoint of ['feed','picks/today']){const res=await fetch(`http://127.0.0.1:${port}/api/${endpoint}?hard=${hard}`);assert.equal(res.status,200);const json=await res.json();assert.ok(!JSON.stringify(json).includes('invalid-test-key'));assert.ok(!(json.videos??json.pair??[]).some(v=>['vlog0001','list0001'].includes(v.id)));}
 for(const id of ['vlog0001','list0001']){const res=await fetch(`http://127.0.0.1:${port}/api/video/${id}`);assert.equal(res.status,200);await res.json();}
 await new Promise(r=>app.close(r));
 await assert.rejects(new Promise((resolve,reject)=>{const socket=net.connect({host:'127.0.0.1',port});socket.once('connect',()=>{socket.destroy();resolve();});socket.once('error',reject);}),e=>e.code==='ECONNREFUSED');
});
test('V1 vlog substring and Korean equivalent override horror without hiding other titles',()=>{
 for(const title of ['공포 VLOG','귀신 브이로그','myvlogvideo','ＶＬＯＧ 괴담'])assert.equal(classifyContent({title}),'non_horror',title);
 assert.equal(classifyContent({title:'귀신 이야기'}),'horror');
});
test('V2 playlist client reads every page with 50 entries and sanitizes failures',async()=>{
 const seen=[];const youtube=createYoutube({key:'secret-test-key',fetchImpl:async raw=>{
  const u=new URL(raw);seen.push(u);return Response.json({items:[{contentDetails:{videoId:u.searchParams.has('pageToken')?'second01':'first001'}}],...(!u.searchParams.has('pageToken')?{nextPageToken:'next'}:{})});
 }});
 assert.deepEqual(await youtube.listPlaylistIds(playlist),['first001','second01']);assert.equal(seen.length,2);assert.ok(seen.every(u=>u.searchParams.get('maxResults')==='50'&&u.searchParams.get('playlistId')===playlist));
 const failed=createYoutube({key:'secret-test-key',fetchImpl:async()=>{throw Error('https://upstream?key=secret-test-key');}});
 await assert.rejects(failed.listPlaylistIds(playlist),e=>!JSON.stringify(e).includes('secret-test-key')&&!e.message.includes('secret-test-key')&&!e.cause);
 const cycle=createYoutube({key:'secret-test-key',fetchImpl:async()=>Response.json({items:[{contentDetails:{videoId:'first001'}}],nextPageToken:'same'})});
 await assert.rejects(cycle.listPlaylistIds(playlist),e=>e.kind==='schema');
});
test('V2 full collection persists exclusions, refreshes daily, preserves failed pages and expires at 30 days',async t=>{
 const db=openDb(':memory:');t.after(()=>db.close());let time=initial,fail=false,empty=false,calls=0;const now=()=>time;
 const youtube=createYoutube({key:'secret-test-key',fetchImpl:async raw=>{
  calls++;const u=new URL(raw),q=u.searchParams;let items=[];
  if(u.pathname.endsWith('/search'))items=[{id:{channelId:'channel'},snippet:{title:'썸머썸머'}}];
  if(u.pathname.endsWith('/channels'))items=[{id:'channel',snippet:{title:'썸머썸머'},contentDetails:{relatedPlaylists:{uploads:'uploads'}}}];
  if(u.pathname.endsWith('/playlistItems')){
   if(q.get('playlistId')===playlist){
    assert.equal(q.get('maxResults'),'50');if(fail&&q.has('pageToken'))throw Error('https://upstream?key=secret-test-key');
    if(empty)return Response.json({items:[]});
    return Response.json({items:[{contentDetails:{videoId:q.has('pageToken')?'outside1':fail?'changed1':'video001'}}],...(!q.has('pageToken')?{nextPageToken:'next'}:{})});
   }
   items=['video001','video002','video003'].map(videoId=>({contentDetails:{videoId}}));
  }
  if(u.pathname.endsWith('/videos'))items=q.get('id').split(',').map(id=>({id,snippet:{title:'사건 이야기',channelId:'channel',channelTitle:'썸머썸머',publishedAt:new Date(initial).toISOString()},contentDetails:{duration:'PT1M'},status:{madeForKids:false,embeddable:true}}));
  return Response.json({items});
 }});
 const collector=createCollector({db,youtube,config:{defaultChannels:['썸머썸머'],fixture:false},now});
 const result=await collector.ensureFresh();assert.equal(result.stats.calls,calls);assert.ok(!JSON.stringify(result).includes('secret-test-key'));
 const original=db.prepare('SELECT * FROM excluded_playlist_videos ORDER BY video_id').all();assert.equal(original.length,2);
 const feed=createFeed({db,defaultChannels:['썸머썸머'],fixture:false,now});
 for(const hard of [false,true])assert.deepEqual(feed.feedFor({hard}).videos.map(v=>v.id),['video002','video003']);
 assert.ok(feed.videoById('video001'));const picks=createPicks({db,feed,now});assert.ok(picks.today({hard:true}).pair.every(v=>v.id!=='video001'));
 const count=calls;time+=23*3600e3;await collector.ensureFresh();assert.equal(calls,count);
 time+=2*3600e3;fail=true;await collector.ensureFresh();assert.deepEqual(db.prepare('SELECT * FROM excluded_playlist_videos ORDER BY video_id').all(),original);
 // Success with an empty playlist removes previous membership; no stale false exclusions.
 fail=false;empty=true;await collector.refresh();assert.equal(db.prepare('SELECT count(*) n FROM excluded_playlist_videos').get().n,0);
 empty=false;await collector.refresh();time+=30*day;collector.purgeExpired();assert.equal(db.prepare('SELECT count(*) n FROM excluded_playlist_videos').get().n,2);
 time++;collector.purgeExpired();assert.equal(db.prepare('SELECT count(*) n FROM excluded_playlist_videos').get().n,0);
});
test('V2 missing prior playlist and quota/auth failures do not abort collection; fixture does not query it',async t=>{
 const db=openDb(':memory:');t.after(()=>db.close());const {AppError}=require('../src/youtube');let attempts=0,kind='quota';
 const youtube={stats:{calls:0},resolveChannel:async()=>({channelId:'summer',title:'썸머썸머',uploadsPlaylistId:'uploads'}),listUploadIds:async()=>[],getVideos:async()=>[],listPlaylistIds:async()=>{attempts++;throw new AppError(kind);}};
 const config={defaultChannels:['썸머썸머'],fixture:false};const collector=createCollector({db,youtube,config,now:()=>initial});
 await collector.refresh();assert.equal(attempts,1);assert.equal(db.prepare('SELECT count(*) n FROM excluded_playlist_videos').get().n,0);
 db.prepare('INSERT INTO excluded_playlist_videos VALUES(?,?,?)').run(playlist,'oldvideo',new Date(initial).toISOString());kind='auth';await collector.refresh();assert.equal(attempts,2);assert.equal(db.prepare('SELECT video_id FROM excluded_playlist_videos').get().video_id,'oldvideo');
 config.fixture=true;await collector.refresh();assert.equal(attempts,2);
});
test('V1/V2 home and fixed picks hide exclusions in either mode while detail and bookmarks survive',t=>{
 const db=openDb(':memory:');t.after(()=>db.close());const now=()=>initial;
 for(const [id,title] of [['video001','공포 브이로그'],['video002','사건'],['video003','미스터리']])db.prepare('INSERT INTO videos(id,title,channel_id,channel_name,duration_sec,published_at,fetched_at,made_for_kids,embeddable,fixture) VALUES(?,?,\'test\',\'test\',60,?,?,0,1,1)').run(id,title,new Date(initial).toISOString(),new Date(initial).toISOString());
 const feed=createFeed({db,defaultChannels:['test'],fixture:true,now}),picks=createPicks({db,feed,now});
 for(const hard of [false,true])assert.deepEqual(feed.feedFor({hard}).videos.map(v=>v.id),['video002','video003']);
 const pair=picks.today({hard:true}).pair;db.prepare('INSERT INTO excluded_playlist_videos(playlist_id,video_id,fetched_at) VALUES(?,?,?)').run(playlist,pair[0].id,new Date(initial).toISOString());
 assert.equal(picks.today({hard:true}).pair,null);assert.ok(feed.videoById(pair[0].id));
 db.exec("INSERT INTO users(id,email) VALUES(1,'test@test.test')");const {createUserData}=require('../src/userdata');const data=createUserData({db,feed,config:{defaultChannels:['test']}});data.addBookmark(1,pair[0].id);assert.equal(data.state(1).bookmarks[0].video.id,pair[0].id);
});
