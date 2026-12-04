const {test}=require('node:test'),assert=require('node:assert/strict');
const {setup}=require('../test-support/user-video-helper');
test('U1 personal hide scopes state and feed only, restores idempotently, preserves picks detail bookmarks',async t=>{
 const f=await setup(t);const pair=(await f.req('/api/picks/today')).data.pair;const id=pair[0].id;
 await f.req('/api/me/bookmarks/'+id,1,'PUT');
 for(let i=0;i<2;i++)assert.equal((await f.req('/api/me/hidden-videos',1,'POST',{videoId:id,userId:2})).status,204);
 const state=(await f.req('/api/me/state')).data;
 assert.deepEqual(state.hiddenVideos,[{videoId:id,title:'미스터리 사건',channelName:'기묘한 밤',hiddenAt:new Date(f.now()).toISOString()}]);
 assert.equal((await f.req('/api/me/state',2)).data.hiddenVideos.length,0);
 assert.equal(state.bookmarks[0].video.id,id);assert.equal((await f.req('/api/video/'+id)).status,200);
 assert.deepEqual((await f.req('/api/picks/today')).data.pair,pair);
 for(const hard of [0,1])for(const tag of ['', '미스터리']){
  const q=`hard=${hard}&seed=user&tag=${encodeURIComponent(tag)}`;
  const all=async user=>{let offset=0,out=[],page;do{page=(await f.req(`/api/feed?${q}&offset=${offset}&limit=60`,user)).data;out.push(...page.videos.map(v=>v.id));offset+=60;}while(page.hasMore);return out;};
  const guest=await all(null);assert.equal(guest.length,125);assert.deepEqual(await all(2),guest);
  const own=await all(1);assert.deepEqual(own,guest.filter(v=>v!==id));assert.equal(new Set(own).size,124);
 }
 for(let i=0;i<2;i++)assert.equal((await f.req('/api/me/hidden-videos/'+id,1,'DELETE')).status,204);
 assert.equal((await f.req('/api/me/state')).data.hiddenVideos.length,0);
 const restored=[...f.app.feed.feedFor({userId:1,limit:100}).videos,...f.app.feed.feedFor({userId:1,limit:100,offset:100}).videos];
 assert.equal(restored.length,125);assert.ok(restored.some(v=>v.id===id));
});
test('U1 hidden video validation authorization cache deletion and withdrawal',async t=>{
 const f=await setup(t),id=f.ids[0];
 for(const [method,path,body] of [['POST','/api/me/hidden-videos',{videoId:id}],['DELETE','/api/me/hidden-videos/'+id]]){
  const r=await f.req(path,null,method,body);assert.equal(r.status,401);assert.equal(r.data.error.code,'login_required');
  assert.equal((await f.req(path,1,method,body,{'X-Gimyo':''})).status,403);
 }
 for(const videoId of ['x','a'.repeat(12),'bad!bad!bad',null,3]){const r=await f.req('/api/me/hidden-videos',1,'POST',{videoId});assert.equal(r.status,400);assert.equal(r.data.error.code,'bad_video_id');}
 assert.equal((await f.req('/api/me/hidden-videos/bad!',1,'DELETE')).status,400);
 await f.req('/api/me/hidden-videos',1,'POST',{videoId:id});await f.req('/api/me/hidden-videos',2,'POST',{videoId:id});
 f.db.prepare('DELETE FROM videos WHERE id=?').run(id);
 const hidden=(await f.req('/api/me/state')).data.hiddenVideos[0];assert.equal(hidden.title,'');assert.equal(hidden.channelName,'');
 assert.equal((await f.req('/api/me',1,'DELETE',{confirm:true})).status,204);
 assert.equal(f.db.prepare('SELECT count(*) n FROM user_hidden_videos WHERE user_id=1').get().n,0);
 assert.equal((await f.req('/api/me/state',2)).data.hiddenVideos.length,1);
});
