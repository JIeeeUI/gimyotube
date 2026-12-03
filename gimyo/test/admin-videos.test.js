const {test}=require('node:test');
const assert=require('node:assert/strict');
const {openDb}=require('../src/db');
const {createAdmin}=require('../src/admin');
const {createFeed}=require('../src/feed');
const {createPicks}=require('../src/picks');
const {createCollector}=require('../src/collector');
const {createSessions}=require('../src/session');
const {createApp}=require('../server');
const {loadConfig}=require('../src/config');
function setup(t){
 const db=openDb(':memory:');t.after(()=>db.close());const now=()=>Date.parse('2026-12-03T00:00:00Z');
 const config=loadConfig({DB_PATH:':memory:',ADMIN_EMAILS:'admin@test.test,admin2@test.test',GOOGLE_CLIENT_ID:'test',DEFAULT_CHANNELS:'sample',YOUTUBE_API_KEY:'invalid-test-key'});
 db.exec("INSERT INTO users(id,email,google_sub) VALUES(1,'admin@test.test','verified'),(2,'user@test.test','other'),(3,'admin2@test.test',NULL)");
 for(let i=0;i<4;i++)db.prepare("INSERT INTO videos(id,channel_id,channel_name,title,published_at,fetched_at,duration_sec,made_for_kids,embeddable) VALUES(?,?,?,?,?,?,60,0,1)").run(`sample0000${i}`,"sample","sample","story",new Date(now()).toISOString(),new Date(now()).toISOString());
 const feed=createFeed({db,defaultChannels:['sample'],now,fixture:false});
 return {db,now,config,feed,picks:createPicks({db,feed,now}),admin:createAdmin({db,config,now})};
}
test('video hide and restore are idempotent, audited and preserve detail and bookmarks',t=>{
 const f=setup(t),id='sample00000';f.db.prepare('INSERT INTO bookmarks(user_id,video_id) VALUES(2,?)').run(id);
 f.admin.hideVideo(1,id);f.admin.hideVideo(1,id);
 for(const hard of [false,true])assert.equal(f.feed.feedFor({hard}).videos.some(v=>v.id===id),false);
 assert.ok(f.feed.videoById(id));assert.equal(f.db.prepare('SELECT count(*) n FROM bookmarks').get().n,1);
 assert.deepEqual(f.admin.hiddenVideos().map(r=>({...r})),[{id,title:"story",channelName:"sample",hiddenAt:new Date(f.now()).toISOString()}]);
 f.admin.restoreVideo(1,id);f.admin.restoreVideo(1,id);
 for(const hard of [false,true])assert.equal(f.feed.feedFor({hard}).videos.length,4);
 assert.equal(f.admin.hiddenVideos().length,0);assert.equal(f.admin.audit().filter(a=>a.action==='video_hide').length,2);
 assert.equal(f.admin.audit().filter(a=>a.action==='video_restore').length,2);
 f.admin.hideVideo(1,'missing0000');assert.equal(f.admin.hiddenVideos()[0].id,'missing0000');
 assert.throws(()=>f.admin.hideVideo(1,'bad!'),e=>e.code==='bad_video_id'&&e.status===400);
});
test('hidden records and title copies survive cache purge and recollection',t=>{
 const f=setup(t);f.admin.hideVideo(1,'sample00000');
 createCollector({db:f.db,defaultChannels:[],youtube:{},now:()=>f.now()+31*864e5}).purgeExpired();
 assert.equal(f.db.prepare('SELECT count(*) n FROM videos').get().n,0);
 assert.equal(f.admin.hiddenVideos()[0].title,"story");
});
for(const voted of [false,true])test(`fixed pairs replace only hidden slot when no votes: voted=${voted}`,t=>{
 const f=setup(t);
 for(const hard of [false,true]){
 f.db.exec('DELETE FROM picks');const pair=f.picks.today({hard}).pair.map(v=>v.id);
 if(voted)f.db.prepare('INSERT OR IGNORE INTO picks(user_id,date,video_id) VALUES(2,?,?)').run('2026-12-03',pair[0]);
 f.admin.hideVideo(1,pair[0]);const next=f.picks.today({hard}).pair;
 if(voted){assert.equal(next,null);assert.deepEqual(JSON.parse(f.db.prepare('SELECT video_ids FROM daily_pair_sets WHERE hard=?').get(Number(hard)).video_ids),pair);}
 else{assert.equal(next.length,2);assert.ok(next.some(v=>v.id===pair[1]));assert.ok(next.every(v=>v.id!==pair[0]));assert.deepEqual(f.picks.today({hard}).pair,next);}
 f.admin.restoreVideo(1,pair[0]);
 }
});
test('HTTP video moderation enforces verified admin, CSRF and ID format; server closes',async t=>{
 const f=setup(t);const sessions=createSessions(f.db,{now:f.now});
 const app=createApp(f.config,{db:f.db,sessions,now:f.now,fetchImpl:async()=>{throw Error('network forbidden');}});
 await new Promise(r=>app.listen(0,'127.0.0.1',r));const port=app.address().port;
 try{
 const req=(path,user,method='POST',csrf=true)=>fetch(`http://127.0.0.1:${port}${path}`,{method,headers:{...(user?{Cookie:`gimyo_sid=${sessions.create(user)}`} :{}),...(csrf?{'X-Gimyo':'1'}:{})}});
 for(const suffix of ['hide','restore']){
 const path=`/api/admin/videos/sample00000/${suffix}`;
 for(const [user,status] of [[null,401],[2,403],[3,403],[1,204]])assert.equal((await req(path,user)).status,status);
 assert.equal((await req(path,1,'POST',false)).status,403);
 assert.equal((await req(`/api/admin/videos/bad!/${suffix}`,1)).status,400);
 }
 assert.equal((await req('/api/admin/videos?hidden=1',1,'GET')).status,200);
 for(const [user,status] of [[null,401],[2,403]])assert.equal((await req('/api/admin/videos?hidden=1',user,'GET')).status,status);
 }finally{await new Promise(r=>app.close(r));}
 await assert.rejects(fetch(`http://127.0.0.1:${port}/api/config`));
});



