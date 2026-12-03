const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {openDb}=require('../src/db');
const {createApp}=require('../server');
const {loadConfig}=require('../src/config');
async function setup(t){
 const db=openDb(':memory:'),now=()=>Date.parse('2026-12-03');
 const config=loadConfig({DB_PATH:':memory:',DEFAULT_CHANNELS:'sample',YOUTUBE_API_KEY:'fake'});
 const ids=[];
 for(let i=0;i<245;i++){
  const id='video'+String(i).padStart(6,'0');ids.push(id);
  db.prepare('INSERT INTO videos(id,channel_id,channel_name,title,tags,duration_sec,published_at,fetched_at,made_for_kids,embeddable) VALUES(?,?,?,?,?,60,?,?,0,1)')
   .run(id,'sample','sample',i%2?'귀신 이야기':'사건 이야기',JSON.stringify([i%3?'선택':'다른태그']),new Date(now()).toISOString(),new Date(now()).toISOString());
 }
 db.prepare('INSERT INTO hidden_videos(video_id,hidden_at) VALUES(?,?)').run(ids[0],new Date(now()).toISOString());
 db.prepare('INSERT INTO excluded_playlist_videos(playlist_id,video_id,fetched_at) VALUES(?,?,?)').run('excluded',ids[1],new Date(now()).toISOString());
 db.prepare('UPDATE videos SET made_for_kids=1 WHERE id=?').run(ids[2]);
 const app=createApp(config,{db,now,collector:{needsRefresh:false,ensureFresh:async()=>{}},fetchImpl:async()=>{throw Error('network forbidden');}});
 await new Promise(r=>app.listen(0,'127.0.0.1',r));const root=`http://127.0.0.1:${app.address().port}`;
 t.after(async()=>{await new Promise(r=>app.close(r));await assert.rejects(fetch(root+'/api/config'));db.close();});
 const get=async query=>{const r=await fetch(root+'/api/feed?'+query);return {status:r.status,data:await r.json()};};
 return {get,ids};
}
test('E1 seeded chunks preserve full order without gaps for hard/tag filters and exhausted pages',async t=>{
 const {get,ids}=await setup(t);
 for(const hard of [0,1])for(const tag of ['', '선택']){
  const query=`seed=pages&hard=${hard}&tag=${encodeURIComponent(tag)}`;
  const rank=id=>createHash('sha256').update('pages:'+id).digest('hex');
  const expected=ids.filter((id,i)=>i>2&&(hard||i%2===0)&&(!tag||i%3!==0)).sort((a,b)=>rank(a).localeCompare(rank(b))||a.localeCompare(b));
  for(const limit of [60,100]){
   const all=[];let offset=0,last;
   do{const r=await get(`${query}&limit=${limit}&offset=${offset}`);assert.equal(r.status,200);last=r.data;
    all.push(...last.videos.map(v=>v.id));offset+=limit;assert.equal(last.hasMore,offset<expected.length);
   }while(last.hasMore);
   assert.deepEqual(all,expected);assert.equal(new Set(all).size,all.length);
   const extra=(await get(`${query}&limit=${limit}&offset=${offset}`)).data;assert.deepEqual(extra.videos,[]);assert.equal(extra.hasMore,false);
  }
 }
});
test('E1 HTTP offset validation and seed requirement',async t=>{
 const {get}=await setup(t);
 for(const offset of ['-1','1.5','10001','NaN','Infinity','','1e2','0&offset=1']){
  const r=await get(`seed=pages&offset=${offset}`);assert.equal(r.status,400,offset);assert.equal(r.data.error.code,'bad_offset');
 }
 const missing=await get('offset=60');assert.equal(missing.status,400);assert.equal(missing.data.error.code,'seed_required');
 for(const query of ['offset=0','']){const r=await get(query);assert.equal(r.status,200);assert.equal(r.data.videos.length,60);assert.equal(r.data.hasMore,true);}
 assert.equal((await get('seed=pages&offset=10000')).data.hasMore,false);
});
