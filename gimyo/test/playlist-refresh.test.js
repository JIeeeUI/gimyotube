const {test}=require('node:test');const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');const {openDb}=require('../src/db');const {createCollector}=require('../src/collector');const {createCollection}=require('../src/collection');const {AppError}=require('../src/youtube');
const initial=Date.parse('2026-12-03T01:00:00Z');const playlist='PL4Q4wmoD74BmzIi5Y3sekgRwHzlwzwRAu';
function setup(t){
 const db=openDb(':memory:');t.after(()=>db.close());let time=initial,fail=false,calls=0;
 const oldSignature=createHash('sha256').update(JSON.stringify(['썸머썸머'])).digest('hex');
 db.prepare('INSERT INTO app_state VALUES(?,?)').run('default_channels_signature',oldSignature);db.prepare('INSERT INTO app_state VALUES(?,?)').run('full_collection_at',new Date(initial).toISOString());
 const youtube={stats:{calls:0},resolveChannel:async()=>({channelId:'summer',title:'썸머썸머',uploadsPlaylistId:'uploads'}),listUploadIds:async()=>[],getVideos:async()=>[],listPlaylistIds:async()=>{calls++;if(fail)throw fail;return ['excluded01'];}};
 const now=()=>time,collector=createCollector({db,youtube,config:{defaultChannels:['썸머썸머'],fixture:false},now});
 return {db,collector,now,oldSignature,calls:()=>calls,fail:e=>fail=e,clock:n=>time=n};
}
test('V4 recent legacy signature triggers immediate playlist collection and becomes fresh on success',async t=>{
 const f=setup(t);assert.equal(f.collector.needsRefresh,true);await f.collector.ensureFresh();assert.equal(f.calls(),1);assert.equal(f.collector.needsRefresh,false);
 assert.notEqual(f.db.prepare("SELECT value FROM app_state WHERE key='default_channels_signature'").get().value,f.oldSignature);
 assert.equal(f.db.prepare('SELECT video_id FROM excluded_playlist_videos').get().video_id,'excluded01');
 await f.collector.ensureFresh();assert.equal(f.calls(),1);
 const profile=require('../default-channels').find(c=>c.excludedPlaylistId),original=profile.excludedPlaylistId;
 try{profile.excludedPlaylistId='changed-playlist';assert.equal(f.collector.needsRefresh,true);await f.collector.ensureFresh();assert.equal(f.calls(),2);assert.equal(f.collector.needsRefresh,false);}
 finally{profile.excludedPlaylistId=original;}
});
test('V4 failure without previous membership leaves completion unchanged, retries after cooldown, and logs only safe code',async t=>{
 const f=setup(t),logs=[];t.mock.method(console,'error',(...args)=>logs.push(args));
 const before=f.db.prepare('SELECT * FROM app_state ORDER BY key').all();const error=new AppError('quota');error.message='https://private/?key=secret';error.cause=new Error('secret');f.fail(error);
 const manager=createCollection(f.collector,{now:f.now});await manager.start();assert.equal(f.calls(),1);
 assert.deepEqual(f.db.prepare('SELECT * FROM app_state ORDER BY key').all(),before);assert.equal(f.collector.needsRefresh,true);
 assert.equal(f.db.prepare('SELECT count(*) n FROM channels').get().n,1);
 assert.deepEqual(logs,[['재생목록 제외 목록 조회 실패(quota)']]);
 f.clock(initial+599999);await manager.start();assert.equal(f.calls(),1);
 f.clock(initial+600000);f.fail(false);await manager.start();assert.equal(f.calls(),2);assert.equal(f.collector.needsRefresh,false);
});
test('V4 existing membership permits completion on failure and unknown exception details never reach logs',async t=>{
 const f=setup(t),logs=[];t.mock.method(console,'error',(...args)=>logs.push(args));
 f.db.prepare('INSERT INTO excluded_playlist_videos VALUES(?,?,?)').run(playlist,'oldvideo',new Date(initial).toISOString());
 f.fail(new Error('https://upstream/?key=secret'));await f.collector.ensureFresh();
 assert.equal(f.collector.needsRefresh,false);assert.equal(f.db.prepare('SELECT video_id FROM excluded_playlist_videos').get().video_id,'oldvideo');
 assert.deepEqual(logs,[['재생목록 제외 목록 조회 실패(internal)']]);
});
