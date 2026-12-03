const {test}=require('node:test');const assert=require('node:assert/strict');
const {createApp}=require('../server');const {loadConfig}=require('../src/config');
test('R6 config removes hard tag text only OFF, preserves six soft tags and visible-match rule',async t=>{
 const keep=['괴담','미스터리','미스테리','실화','사건사고','도시전설'];
 const hard='공포|귀신|흉가|폐가|폐교|괴물|좀비|백룸|심령|저주|유령|악령|악귀|퇴마|무당|오싹|소름|무서운|호러|고스트|괴생명체|섬뜩|지박령|scp|ghost|haunted|scary|creepy|cryptid|horror|zombie'.split('|');
 const config=loadConfig({DB_PATH:':memory:',FIXTURE:'1',FEATURED_TAGS:[...keep,'공포','귀신','호러','ＳＣＰ','G h O s T','괴생명체'].join(',')});
 const app=createApp(config,{fetchImpl:async()=>{throw Error('network forbidden');}});
 await new Promise(r=>app.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>app.close(r)));
 app.db.prepare('INSERT INTO videos(id,title,channel_id,channel_name,duration_sec,published_at,fetched_at,made_for_kids,embeddable,fixture,tags) VALUES(?, ?, ?, ?,60, ?, ?,0,1,1,?)').run('tagtest01','사건 이야기','기묘한 밤','기묘한 밤','2026-12-02','2026-12-02',JSON.stringify([...keep,...hard,'ＳＣＰ','G h O s T']));
 const get=async mode=>{const r=await fetch(`http://127.0.0.1:${app.address().port}/api/config?hard=${mode}`);assert.equal(r.status,200);return (await r.json()).featuredTags;};
 assert.deepEqual(await get(0),keep);assert.deepEqual(await get(1),config.featuredTags);assert.equal((await get(1)).length,12);
 // Exercise every specified term plus NFKC, whitespace and case through HTTP.
 for(const tag of [...hard,'ＳＣＰ','G h O s T']){config.featuredTags=[tag];assert.deepEqual(await get(0),[],tag);}
 config.featuredTags=['없는태그'];assert.deepEqual(await get(0),[]);assert.deepEqual(await get(1),[]);
});
