const {test}=require('node:test');const assert=require('node:assert/strict');
const {openDb}=require('../src/db');const {createCollector}=require('../src/collector');const {AppError}=require('../src/youtube');
function setup(t){
 const db=openDb(':memory:');t.after(()=>db.close());let time=Date.parse('2026-12-07T00:00:00Z'),resolves=0,commentCalls=0,active=0,peak=0,failure;
 const ids=Array.from({length:8},(_,i)=>'video'+i);
 const youtube={stats:{calls:0},resolveChannel:async()=>{resolves++;return {channelId:'UCtest',title:'test',uploadsPlaylistId:'uploads'};},listUploadIds:async()=>ids,
 getVideos:async()=>ids.map(id=>({id,channelId:'UCtest',channelName:'test',title:'미스터리',durationSec:60,publishedAt:new Date(time).toISOString(),tags:[],madeForKids:false,embeddable:true})),
 getComments:async(id)=>{commentCalls++;active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,2));active--;if(failure)throw new AppError(failure);return id==='video0'?[]:[{id:'c'+id,videoId:id,text:'댓글',likeCount:1,timeLinks:[]}];}};
 const make=()=>createCollector({db,youtube,config:{defaultChannels:['name']},now:()=>time});
 return {db,youtube,make,collector:make(),advance:ms=>time+=ms,counts:()=>({resolves,commentCalls,active,peak}),fail:kind=>failure=kind};
}
test('T2 recent and empty comment fetches survive restart; default mapping avoids resolution; 24h refreshes comments',async t=>{
 const f=setup(t);await f.collector.refresh();const before=f.db.prepare('SELECT * FROM yt_comments ORDER BY id').all();
 assert.equal(f.counts().commentCalls,16);await f.make().refresh();
 assert.equal(f.counts().resolves,1);assert.equal(f.counts().commentCalls,16);assert.deepEqual(f.db.prepare('SELECT * FROM yt_comments ORDER BY id').all(),before);
 f.advance(864e5);await f.collector.ensureFresh();assert.equal(f.counts().commentCalls,32);assert.equal(f.counts().resolves,1);
});
test('T2 comment workers have maximum concurrency three',async t=>{
 const f=setup(t);await f.collector.refresh();assert.equal(f.counts().peak,3);assert.equal(f.counts().active,0);
});
test('T2 quota/auth drains workers before rejection and preserves cache and completion marker',async t=>{
 const f=setup(t);await f.collector.refresh();f.advance(864e5);
 const snapshot=()=>['videos','yt_comments','app_state'].map(table=>f.db.prepare(`SELECT * FROM ${table}`).all());const before=snapshot();
 for(const kind of ['quota','auth']){f.fail(kind);await assert.rejects(f.collector.refresh(),e=>e.kind===kind);assert.equal(f.counts().active,0);assert.deepEqual(snapshot(),before);}
});

test('a failed second comment page keeps the old comments and fetch time until retry',async t=>{
 const f=setup(t);
 await f.collector.refresh();
 const snapshot=id=>[
  f.db.prepare('SELECT * FROM yt_comments WHERE video_id=?').all(id),
  f.db.prepare('SELECT fetched_at FROM comment_fetches WHERE video_id=?').get(id)
 ];
 const before=snapshot('video1'),other=snapshot('video2');
 f.advance(864e5);
 let fail=true;
 f.youtube.getComments=async(id,{order})=>{
  if(id==='video1' && order==='time' && fail)throw new AppError('timeout');
  return [];
 };
 await f.collector.refresh();
 assert.deepEqual(snapshot('video1'),before);
 assert.notDeepEqual(snapshot('video2'),other);
 fail=false;
 await f.collector.refresh();
 assert.deepEqual(snapshot('video1')[0],[]);
 assert.notDeepEqual(snapshot('video1')[1],before[1]);
});

for(const stage of ['purge','save','fetch','internal'])test('collector logs original redacted error during '+stage,async t=>{
 const f=setup(t),logs=[];
 t.mock.method(console,'error',line=>logs.push(line));
 if(stage==='purge')f.db.exec('DROP TABLE excluded_playlist_videos');
 if(stage==='save')f.db.exec("CREATE TRIGGER fail BEFORE INSERT ON videos BEGIN SELECT RAISE(ABORT,'owner@example.test secret-token'); END");
 if(stage==='internal')f.youtube.getVideos=async()=>{throw new AppError('internal');};
 if(stage==='fetch')f.youtube.getVideos=async()=>{throw Object.assign(new TypeError('owner@example.test secret-token'),{code:'ETIMEDOUT'});};
 if(stage==='purge')assert.throws(()=>f.collector.purgeExpired(),e=>e.kind==='internal');
 else await assert.rejects(f.collector.refresh(),e=>e.kind==='internal');
 const text=logs.join(' ');
 assert.equal(logs.length,1);
 if(stage==='fetch')assert.match(text,/TypeError.*ETIMEDOUT/);
 if(stage==='purge'||stage==='save')assert.match(text,/ERR_SQLITE_ERROR/);
 assert.match(text,/collector\.js:\d+:\d+/);
 assert.doesNotMatch(text,/owner@example|secret-token/);
 assert.equal(f.db.isTransaction,false);
});
