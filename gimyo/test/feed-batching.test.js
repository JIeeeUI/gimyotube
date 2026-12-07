const {test}=require('node:test');const assert=require('node:assert/strict');
const {openDb}=require('../src/db');const {createFeed}=require('../src/feed');
test('T1 feed batches global exclusions and selected comments once without changing order',t=>{
 const db=openDb(':memory:');t.after(()=>db.close());const now=Date.parse('2026-12-07T00:00:00Z'),at=new Date(now).toISOString();
 const save=db.prepare('INSERT INTO videos(id,channel_id,channel_name,title,duration_sec,published_at,tags,made_for_kids,embeddable,fetched_at) VALUES(?,?,?,?,?,?,?,?,?,?)');
 for(let i=0;i<80;i++){const id='v'+String(i).padStart(10,'0');save.run(id,'sample','기묘한 밤','미스터리 사건',60,at,'[]',0,1,at);db.prepare('INSERT INTO yt_comments(id,video_id,text,like_count,time_links,fetched_at) VALUES(?,?,?,?,?,?)').run(id,id,'0:20 관련 댓글입니다',i,'[20]',at);}
 db.prepare('INSERT INTO hidden_videos(video_id,hidden_at) VALUES(?,?)').run('v0000000001',at);
 db.prepare('INSERT INTO excluded_playlist_videos VALUES(?,?,?)').run('p','v0000000002',at);
 const queries=[];const wrapped={prepare(sql){queries.push(sql);return db.prepare(sql);}};
 const feed=createFeed({db:wrapped,defaultChannels:['sample'],now:()=>now});
 const result=feed.feedFor({hard:false,shuffle:true,seed:'stable',limit:60});
 assert.equal(result.videos.length,60);assert.equal(result.hasMore,true);
 assert.ok(result.videos.every(v=>v.comments[0].id===v.id));
 for(const table of ['hidden_videos','excluded_playlist_videos','yt_comments'])assert.equal(queries.filter(q=>new RegExp('FROM '+table+'\\b').test(q)).length,1,table);
 const direct=createFeed({db,defaultChannels:['sample'],now:()=>now});assert.deepEqual(result,direct.feedFor({hard:false,shuffle:true,seed:'stable',limit:60}));
 assert.equal(direct.feedFor({hard:false,limit:100}).videos.length,78);
});
