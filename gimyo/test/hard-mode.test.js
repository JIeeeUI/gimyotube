const {test}=require('node:test');const assert=require('node:assert/strict');
const {openDb}=require('../src/db');const {createFeed}=require('../src/feed');const {createPicks}=require('../src/picks');const {createComments}=require('../src/comments');
const {createApp}=require('../server');const {loadConfig}=require('../src/config');
const {classifyTone}=require('../src/content-filter');
const time=Date.parse('2026-12-02T00:00:00Z');
function setup(t){
 const db=openDb(':memory:');t.after(()=>db.close());
 db.exec("INSERT INTO users(id,email) VALUES(1,'a@test.test'),(2,'b@test.test')");
 for(let i=0;i<22;i++)db.prepare('INSERT INTO videos(id,title,channel_id,channel_name,duration_sec,published_at,fetched_at,made_for_kids,embeddable,tags) VALUES(?,?,\'test\',\'test\',60,?,?,0,1,?)').run('video'+String(i).padStart(3,'0'),i<2?'사회 사건':'귀신 공포',new Date(time).toISOString(),new Date(time).toISOString(),JSON.stringify([i<2?'사건사고':'공포']));
 const feed=createFeed({db,defaultChannels:['test'],now:()=>time,fixture:false});const picks=createPicks({db,feed,now:()=>time});
 return {db,feed,picks,comments:createComments({db,picks,now:()=>time})};
}
test('H1 tone is independent, hard wins over soft, tags and NFKC/case work',()=>{
 for(const title of ['귀신 실종 사건','흉가','ＧＨＯＳＴ case','AI 공포','백룸','HaUnTeD'])assert.equal(classifyTone({title}),'hard');
 for(const title of ['사이비 사건','실화 이야기','그것이 알고 싶다','사회 문제','범죄 수사','살인사건','불륜'])assert.equal(classifyTone({title}),'soft');
 assert.equal(classifyTone({title:'오늘의 이야기'}),'unknown');
 for(const tags of [['공포게임'],['SCP'],['아날로그호러'],'["귀신"]'])assert.equal(classifyTone({title:'실화 사건',tags}),'hard');
 assert.equal(classifyTone({title:'실화 사건',tags:['일상','게임']}),'soft');
});
test('H2 mode pairs persist separately, writes accept either existing pair, one vote per day',t=>{
 const f=setup(t);assert.equal(f.feed.feedFor().videos.length,22);assert.equal(f.feed.feedFor({hard:false}).videos.length,2);
 assert.throws(()=>f.comments.create(1,'video000','아직 후보가 없습니다'),e=>e.code==='not_candidate');
 f.db.exec("INSERT INTO daily_pairs(date,video_ids,featured_comment_ids) VALUES('2026-12-02','[\"legacy01\",\"legacy02\"]','{\"legacy01\":[999]}')");
 const legacy=f.db.prepare('SELECT * FROM daily_pairs').all();
 const off=f.picks.today({hard:false}),on=f.picks.today({hard:true});
 assert.deepEqual(off.pair.map(v=>v.id).sort(),['video000','video001']);assert.ok(on.pair.some(v=>v.title.includes('귀신')));
 assert.equal(f.db.prepare('SELECT count(*) n FROM daily_pair_sets').get().n,2);
 assert.deepEqual(f.db.prepare('SELECT * FROM daily_pairs').all(),legacy);
 for(const hard of [false,true])assert.deepEqual(f.picks.today({hard}).pair,(hard?on:off).pair);
 for(const v of new Map([...off.pair,...on.pair].map(v=>[v.id,v])).values())assert.ok(f.comments.create(1,v.id,'오늘 쓴 댓글입니다').id);
 assert.equal(f.picks.pick(1,on.pair[0].id).myPick,on.pair[0].id);assert.throws(()=>f.picks.pick(1,off.pair[0].id),e=>e.code==='already_picked');
 const hardId=on.pair.find(v=>v.title.includes('귀신')).id;assert.ok(f.feed.videoById(hardId));
 const {createUserData}=require('../src/userdata');const data=createUserData({db:f.db,feed:f.feed,config:{defaultChannels:['test']}});
 data.addBookmark(1,hardId);assert.equal(data.state(1).bookmarks[0].video.id,hardId);
 const frozen=f.db.prepare('SELECT * FROM daily_pair_sets ORDER BY hard').all();f.db.prepare('UPDATE videos SET title=\'브이로그\',tags=\'[]\' WHERE id=?').run(hardId);
 assert.equal(f.picks.today({hard:true}).pair,null);assert.deepEqual(f.db.prepare('SELECT * FROM daily_pair_sets ORDER BY hard').all(),frozen);
});
test('H3 featured updates immediately; youtube filters quality and sorts likes without exposing private fields',t=>{
 const f=setup(t);f.picks.today({hard:false});
 const a=f.comments.create(1,'video000','첫 번째 댓글');const b=f.comments.create(2,'video000','두 번째 댓글');
 assert.deepEqual(f.picks.today({hard:false}).featured.video000.map(c=>c.id),[b.id,a.id]);
 f.comments.recommend(2,a.id);assert.equal(f.picks.today({hard:false}).featured.video000[0].id,a.id);
 const add=(id,text,likes,links=[],age=0)=>f.db.prepare('INSERT INTO yt_comments(id,video_id,text,like_count,time_links,fetched_at) VALUES(?,\'video000\',?,?,?,?)').run(id,text,likes,JSON.stringify(links),new Date(time-age).toISOString());
 add('short','짧음',999);add('long','글'.repeat(201),999);add('url','좋은 영상 https://x.test',999);add('ftp','자료 링크 ftp://x.test',999);add('domain','여기 example.com 방문하세요',999);add('symbols','😀!😀!😀!😀!',999);add('repeat','가'.repeat(12)+'나다라마바사',999);add('pattern','하하호호'.repeat(4),999);add('timeline','영상 시각별 목록입니다',999,[1,2,3,4,5]);add('expired','지난 댓글 내용입니다',999,[],31*864e5);
 add('best','영상 내용을 잘 보았습니다',50);add('second','이번 사건의 결말이 인상적입니다',30);add('third','서로 다른 내용과 의견입니다',10);add('fourth','다음 이야기도 궁금합니다',1);
 const result=f.picks.today({hard:false});assert.deepEqual(result.youtube.video000.map(c=>c.id),['best','second','third']);
 assert.ok(!/likeCount|like_count|author|user_id|email/.test(JSON.stringify(result)));
 assert.ok(f.feed.videoById('video000').comments.some(c=>c.id==='long'));
});
test('H4 HTTP hard defaults off, validates all routes, filters tags, fixture mode and details remain usable',async t=>{
 const config=loadConfig({DB_PATH:':memory:',FIXTURE:'1',FEATURED_TAGS:'괴담,실화,폐가'});const app=createApp(config,{fetchImpl:async()=>{throw Error('network forbidden');}});
 await new Promise(r=>app.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>app.close(r)));
 const get=async path=>{const r=await fetch(`http://127.0.0.1:${app.address().port}${path}`);return {status:r.status,data:await r.json()};};
 for(const path of ['/api/feed','/api/config','/api/picks/today'])for(const value of ['2','true','','-1','1&hard=0']){const r=await get(path+'?hard='+value);assert.equal(r.status,400);assert.equal(r.data.error.code,'bad_hard');}
 const off=(await get('/api/feed?seed=x')).data,on=(await get('/api/feed?hard=1&seed=x')).data;
 assert.ok(off.videos.length<on.videos.length);assert.deepEqual(off.videos,(await get('/api/feed?hard=0&seed=x')).data.videos);
 assert.ok(off.videos.every(v=>app.feed.offVisible(v)));assert.equal(on.collecting,false);
 const hidden=on.videos.find(v=>!app.feed.offVisible(v));assert.equal((await get('/api/video/'+hidden.id)).status,200);
 // Shared tags may now match visible soft-channel videos in both modes.
 config.featuredTags.push('hidden-only');
 app.db.prepare('UPDATE videos SET tags=? WHERE id=?').run(JSON.stringify([...hidden.tags,'hidden-only']),hidden.id);
 for(const hard of [0,1]){const tags=(await get('/api/config?hard='+hard)).data.featuredTags;assert.deepEqual(tags,app.feed.featuredTags(config.featuredTags,{hard:Boolean(hard)}));}
 assert.notDeepEqual((await get('/api/config?hard=0')).data.featuredTags,(await get('/api/config?hard=1')).data.featuredTags);
});
