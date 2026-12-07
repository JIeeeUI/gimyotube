const {test}=require('node:test'),assert=require('node:assert/strict');
const {openDb}=require('../src/db');const {createYoutube}=require('../src/youtube');
test('T6 statistics parsed safely within the existing single batched videos request',async()=>{
 const values=[123,'456',0,'0',undefined,null,'private','',-1,1.5,'1.5',true,'9007199254740992'];let calls=0,part;
 const client=createYoutube({key:'fake',fetchImpl:async raw=>{
  calls++;const url=new URL(raw);part=url.searchParams.get('part');
  return Response.json({items:values.map((value,i)=>({id:'v'+i,snippet:{title:'title',channelId:'channel',channelTitle:'channel',publishedAt:'2026-12-07T00:00:00Z'},contentDetails:{duration:'PT10M'},status:{madeForKids:false,embeddable:true},...(value===undefined?{}:{statistics:{viewCount:value}})}))});
 }});
 const rows=await client.getVideos(values.map((_,i)=>'v'+i));assert.equal(part,'snippet,contentDetails,status,statistics');assert.deepEqual(rows.map(v=>v.viewCount),[123,456,0,0,...Array(9).fill(null)]);assert.equal(calls,1);
});
test('T6 legacy migration adds nullable view_count once and preserves existing rows',t=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gimyo-view-count-')),file=path.join(dir,'test.db');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let db=openDb(file);db.exec("INSERT INTO videos(id,title,channel_id,channel_name,duration_sec,published_at,fetched_at) VALUES('legacy','title','c','c',600,'2026-12-07','2026-12-07')");
 if(db.prepare('PRAGMA table_info(videos)').all().some(c=>c.name==='view_count'))db.exec('ALTER TABLE videos DROP COLUMN view_count');
 const before=db.prepare('SELECT * FROM videos').get();db.close();
 db=openDb(file);try{const row=db.prepare('SELECT * FROM videos').get();assert.equal(row.view_count,null);delete row.view_count;assert.deepEqual(row,before);db.prepare('UPDATE videos SET view_count=123').run();}finally{db.close();}
 db=openDb(file);try{assert.equal(db.prepare('SELECT view_count FROM videos').get().view_count,123);}finally{db.close();}
});
test('T6 collector upserts view counts even when comments stay fresh; shared Video responses include nullable counts',async t=>{
 const {createCollector}=require('../src/collector'),{createFeed}=require('../src/feed'),{createPicks}=require('../src/picks');
 const db=openDb(':memory:');t.after(()=>db.close());let count=10,commentCalls=0;const now=()=>Date.parse('2026-12-07T00:00:00Z');
 const youtube={stats:{calls:0},resolveChannel:async()=>({channelId:'sample',title:'기묘한 밤',uploadsPlaylistId:'uploads'}),listUploadIds:async()=>['video000001','video000002'],getVideos:async ids=>ids.map((id,i)=>({id,title:'미스터리 사건',channelId:'sample',channelName:'기묘한 밤',durationSec:600,publishedAt:'2026-12-07T00:00:00Z',tags:[],madeForKids:false,embeddable:true,viewCount:i?null:count})),getComments:async()=>{commentCalls++;return [];}};
 const collector=createCollector({db,youtube,config:{defaultChannels:['sample']},now});await collector.refresh();
 assert.equal(db.prepare('SELECT * FROM videos WHERE id=?').get('video000001').view_count,10);
 count=20;await collector.refresh();assert.equal(commentCalls,4);assert.equal(collector.needsRefresh,false);
 const feed=createFeed({db,defaultChannels:['sample'],now}),picks=createPicks({db,feed,now});
 assert.deepEqual(feed.feedFor().videos.map(v=>v.viewCount),[20,null]);
 assert.equal(feed.videoById('video000001').video.viewCount,20);assert.equal(feed.videoById('video000002').video.viewCount,null);
 assert.deepEqual(picks.today({hard:false}).pair.map(v=>v.viewCount).sort((a,b)=>(a??-1)-(b??-1)),[null,20]);
 count=null;await collector.refresh();assert.equal(feed.videoById('video000001').video.viewCount,null);
});
test('T6 HTTP list detail and picks serialize viewCount without requiring known statistics',async t=>{
 const {setup}=require('../test-support/user-video-helper');const f=await setup(t);
 f.db.exec('UPDATE videos SET view_count=1234');
 for(const path of ['/api/feed?hard=1','/api/picks/today?hard=1']){
  const response=await f.req(path);assert.equal(response.status,200);
  assert.ok((response.data.videos||response.data.pair).every(v=>v.viewCount===1234));
 }
 f.db.prepare('UPDATE videos SET view_count=NULL WHERE id=?').run(f.ids[0]);
 assert.equal((await f.req('/api/video/'+f.ids[0])).data.video.viewCount,null);
 assert.equal((await f.req('/api/video/'+f.ids[1])).data.video.viewCount,1234);
});
