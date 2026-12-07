const {test}=require('node:test');const assert=require('node:assert/strict');const {openDb}=require('../src/db');
const {createFeed}=require('../src/feed');const {createPicks}=require('../src/picks');const {loadRules}=require('../src/tag-pipeline');
test('P3 legacy fallback is read-only and shared by feed detail picks chips and exact standard tag search',t=>{
 const db=openDb(':memory:');t.after(()=>db.close());const now=()=>Date.parse('2026-12-03');
 const rows=[['soft0000001','기묘한 밤','미스터리 사건',['UFO']],['soft0000002','썸머썸머','실제 사건',[]],['hard0000001','기묘한 밤','귀신 빙의',[]],['user0000001','personal','실제 사건',[]],['hide0000001','썸머썸머','친구모아 아일랜드',[]],['gone0000001','딱봐도','실제 사건',[]]];
 for(const [id,name,title,tags] of rows)db.prepare('INSERT INTO videos(id,channel_id,channel_name,title,tags,duration_sec,published_at,fetched_at,made_for_kids,embeddable) VALUES(?,?,?,?,?,600,?,?,0,1)').run(id,name,name,title,JSON.stringify(tags),new Date(now()).toISOString(),new Date(now()).toISOString());
 const before=db.prepare('SELECT * FROM videos').all();const feed=createFeed({db,defaultChannels:rows.map(r=>r[1]),now});
 assert.deepEqual(feed.feedFor({hard:false}).videos.map(v=>v.id).sort(),['soft0000001','soft0000002']);
 assert.equal(feed.feedFor({hard:true}).videos.length,4);
 const detail=feed.videoById('soft0000001').video;assert.ok(detail.tags.includes('미스터리'));assert.ok(!detail.tags.includes('UFO'));assert.ok(detail.tags.length<=3);
 assert.equal(feed.feedFor({tag:'미스테리',hard:true}).videos.length,0);
 assert.equal(feed.feedFor({tag:'#미 스 터 리',hard:true}).videos.length,2);
 for(const hard of [false,true])for(const tag of feed.featuredTags(undefined,{hard}))assert.ok(feed.feedFor({hard,tag}).videos.length);
 assert.deepEqual(createPicks({db,feed,now}).today({hard:false}).pair.map(v=>v.id).sort(),['soft0000001','soft0000002']);
 assert.deepEqual(db.prepare('SELECT * FROM videos').all(),before);
 assert.ok(feed.videoById('hide0000001'));assert.ok(feed.videoById('hard0000001'));
});

