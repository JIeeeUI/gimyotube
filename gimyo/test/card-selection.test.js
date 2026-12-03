const {test}=require('node:test');const assert=require('node:assert/strict');
const {openDb}=require('../src/db');const {createFeed}=require('../src/feed');
test('S-B cards exclude long comments, prefer ordinary comments and allow only one timeline; detail remains intact',t=>{
 const db=openDb(':memory:');t.after(()=>db.close());
 db.exec("INSERT INTO videos(id,title,channel_id,channel_name,duration_sec,published_at,fetched_at,made_for_kids,embeddable,fixture) VALUES('video01','test','test','test',10,'2026-12-02','2026-12-02',0,1,1)");
 const add=(id,text,links,likes)=>db.prepare('INSERT INTO yt_comments(id,video_id,text,time_links,like_count,fetched_at) VALUES(?,\'video01\',?,?,?,\'2026-12-02\')').run(id,text,JSON.stringify(links),likes);
 add('long','😀'.repeat(201),[1],999);add('timeline1','one',[1,2,3,4,5],900);add('timeline2','two',[1,2,3,4,5,6],800);
 add('plain','😀'.repeat(200),[],1000);add('shorttime','short',[1],1);
 const feed=createFeed({db,defaultChannels:['test'],fixture:true});
 const result=()=>feed.videoById('video01');
 assert.deepEqual(result().video.comments.map(c=>c.id),['shorttime','plain']);assert.equal(result().comments.length,5);assert.equal([...result().comments[0].text].length,201);
 db.exec("DELETE FROM yt_comments WHERE id='shorttime'");assert.deepEqual(result().video.comments.map(c=>c.id),['plain','timeline1']);
 db.exec("DELETE FROM yt_comments WHERE id='plain'");assert.deepEqual(result().video.comments.map(c=>c.id),['timeline1']);
 db.exec("DELETE FROM yt_comments WHERE id LIKE 'timeline%'");assert.deepEqual(result().video.comments,[]);assert.equal(result().comments.length,1);assert.equal(result().video.noTimestampNote,true);
});
