const {test}=require('node:test');
const assert=require('node:assert/strict');
const {setup}=require('../test-support/user-video-helper');
const {loadRules}=require('../src/tag-pipeline');
const {createFeed}=require('../src/feed');
async function seeded(t){
 const f=await setup(t);
 for(const [i,id] of f.ids.entries())f.db.prepare('UPDATE videos SET title=?,channel_name=?,duration_sec=?,standard_tags=?,hard_only=?,rules_version=? WHERE id=?')
  .run(i%2?'Mystery Story':'Other Story',i%3?'기묘한 밤':'Mystery Channel',i%5?180:179,JSON.stringify(i%4?['미스터리']:['실화']),Number(i%7===0),loadRules().meta.version,id);
 const get=(options={},user=1)=>{const query=new URLSearchParams({hard:'1',seed:'search',limit:'100',...options});if(Array.isArray(options.tag)){query.delete('tag');for(const tag of options.tag)query.append('tag',tag);}return f.req('/api/feed?'+query,user);};
 return {...f,get};
}
test('T3 keyword matches title or channel ignoring spaces and case; normalized empty is no filter',async t=>{
 const f=await seeded(t);
 for(const user of [0,1]){
  const result=await f.get({q:'  mYsTeRy   sToRy  '},user);assert.equal(result.status,200);
  assert.deepEqual(result.data.videos.map(v=>v.id).sort(),f.ids.filter((_,i)=>i%2===1).sort());
  const channel=await f.get({q:'m y s t e r y CHAnnel'},user);
  assert.deepEqual(channel.data.videos.map(v=>v.id).sort(),f.ids.filter((_,i)=>i%3===0).sort());
  assert.deepEqual((await f.get({q:' \t '},user)).data,(await f.get({},user)).data);
  assert.deepEqual((await f.get({q:'no such title'},user)).data.videos,[]);
 }
});
test('T3 query length is checked after normalization and noShorts only accepts one',async t=>{
 const f=await seeded(t);
 for(const options of [{q:'가'.repeat(51)},{noShorts:'0'},{noShorts:''},{noShorts:'true'},{noShorts:'2'}]){
  const r=await f.get(options);assert.equal(r.status,400);assert.equal(r.data.error.code,'bad_query');assert.match(r.data.error.message,/[가-힣]/);
 }
 assert.equal((await f.get({q:'   '+'A'.repeat(50)+'  '})).status,200);
 assert.equal((await f.get({q:'a'+ ' '.repeat(100)+'b'})).status,200);
 assert.equal((await f.get({noShorts:'1'})).status,200);
});
test('T3 short boundary and hashtag are excluded; absent durations alone are retained',async t=>{
 const f=await seeded(t);
 f.db.prepare('UPDATE videos SET title=?,duration_sec=500 WHERE id=?').run('Mystery #ShOrTs',f.ids[1]);
 const r=await f.get({noShorts:'1'});
 assert.ok(!r.data.videos.some(v=>v.id===f.ids[0]||v.id===f.ids[1]));assert.ok(r.data.videos.some(v=>v.id===f.ids[2]));
 // Production schema is NOT NULL; simulate legacy/injected rows without changing it.
 const db={prepare(sql){const stmt=f.db.prepare(sql);if(sql==='SELECT * FROM videos WHERE made_for_kids=0 ORDER BY published_at DESC,id')return {all:()=>stmt.all().map((r,i)=>i===0?{...r,duration_sec:null}:i===1?{...r,duration_sec:undefined}:r)};return stmt;}};
 const feed=createFeed({db,defaultChannels:['sample'],now:f.now});
 const ids=feed.feedFor({noShorts:true,limit:100}).videos.map(v=>v.id);
 assert.ok(ids.includes(f.ids[0]));assert.ok(!ids.includes(f.ids[1]),'hashtag still excludes unknown duration');
 f.db.prepare('UPDATE videos SET title=? WHERE id=?').run('Mystery Story',f.ids[1]);
 assert.ok(feed.feedFor({noShorts:true,limit:100}).videos.some(v=>v.id===f.ids[1]));
});
test('T3 tag OR AND keyword AND shorts preserve seeded order and offset without gaps in both modes',async t=>{
 const f=await seeded(t);
 for(const hard of ['0','1'])for(const tags of [['미스터리'],['미스터리','실화']]){
  const unfiltered=[...(await f.get({hard})).data.videos,...(await f.get({hard,offset:'100'})).data.videos];
  const expected=unfiltered.filter(v=>v.tags.some(tag=>tags.includes(tag))&&/mysterystory/i.test(v.title.replace(/\s/g,''))&&v.durationSec>=180).map(v=>v.id);
  const options={hard,tag:tags,q:'mystery story',noShorts:'1',limit:'7'};const all=[];
  for(let offset=0;;offset+=7){const page=(await f.get({...options,offset:String(offset)})).data;all.push(...page.videos.map(v=>v.id));assert.equal(page.hasMore,offset+7<expected.length);if(!page.hasMore)break;}
  assert.deepEqual(all,expected);assert.equal(new Set(all).size,all.length);
  assert.deepEqual((await f.get({...options,offset:String(all.length)})).data.videos,[]);
 }
});
