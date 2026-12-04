const {test}=require('node:test'),assert=require('node:assert/strict');
const {setup}=require('../test-support/user-video-helper');
const {loadRules}=require('../src/tag-pipeline');
async function seeded(t){
 const f=await setup(t);const tags=[['미스터리'],['실화'],['미스터리','실화'],['귀신']];
 for(const [i,id] of f.ids.entries())f.db.prepare('UPDATE videos SET standard_tags=?,hard_only=?,rules_version=? WHERE id=?').run(JSON.stringify(tags[i%4]),Number(i%4===3),loadRules().meta.version,id);
 const get=async(values,hard=1,offset=0,limit=100)=>{const q=new URLSearchParams({seed:'multi',hard:String(hard),offset:String(offset),limit:String(limit)});for(const tag of values)q.append('tag',tag);return f.req('/api/feed?'+q);};
 return {...f,get};
}
test('T1 OR union includes both-tag videos once and preserves single string compatibility',async t=>{
 const {app,ids,get}=await seeded(t);const list=tag=>app.feed.feedFor({tag,hard:true,limit:100}).videos.map(v=>v.id);
 const expected=ids.filter((_,i)=>i%4!==3);assert.deepEqual(list(['미스터리','실화']),expected);
 assert.deepEqual(list(['미스터리']),list('미스터리'));
 const r=await get(['미스터리','실화']);assert.equal(r.status,200);assert.equal(new Set(r.data.videos.map(v=>v.id)).size,expected.length);
 assert.deepEqual(r.data.videos.map(v=>v.id).sort(),expected.slice().sort());
});
test('T1 repeated tags normalize empties hashes case duplicates and enforce fourteen distinct values',async t=>{
 const {get,db,ids}=await seeded(t);
 db.prepare('UPDATE videos SET standard_tags=? WHERE id=?').run('["ASMR"]',ids[3]);
 const single=(await get(['미스터리'])).data;
 assert.deepEqual((await get(['','#미 스 터 리','미스터리','  '])).data,single);
 assert.deepEqual((await get([''])).data,(await get([])).data);
 assert.deepEqual((await get(['#A S M R','asmr'])).data,(await get(['asmr'])).data);
 assert.equal((await get(['#A S M R','asmr'])).data.videos.length,1);
 const fourteen=Array.from({length:14},(_,i)=>'unknown'+i);
 assert.equal((await get(fourteen)).status,200);
 assert.equal((await get([...fourteen,'# UNKNOWN 0',''])).status,200);
 const bad=await get([...fourteen,'unknown14']);assert.equal(bad.status,400);assert.equal(bad.data.error.code,'bad_tag');assert.match(bad.data.error.message,/[가-힣]/);
 for(const tags of [['unknown'],['귀신'],['귀신','unknown']]){const r=await get(tags,0);assert.equal(r.status,200);assert.deepEqual(r.data.videos,[]);assert.equal(r.data.hasMore,false);}
 assert.deepEqual((await get(['귀신','실화','unknown'],0)).data,(await get(['실화'],0)).data);
});
test('T1 multi-tag seed ordering is independent of tag order and match count across offsets',async t=>{
 const {app,get}=await seeded(t);
 for(const hard of [0,1]){
  const expected=app.feed.feedFor({hard:Boolean(hard),shuffle:true,seed:'multi',limit:100}).videos.filter(v=>v.tags.some(tag=>['미스터리','실화'].includes(tag))).map(v=>v.id);
  // The unfiltered set has 125 rows; derive the rest with the same fixed order.
  expected.push(...app.feed.feedFor({hard:Boolean(hard),shuffle:true,seed:'multi',limit:100,offset:100}).videos.filter(v=>v.tags.some(tag=>['미스터리','실화'].includes(tag))).map(v=>v.id));
  const result=[];let offset=0,page;
  do{page=(await get(offset%40?['실화','미스터리']:['미스터리','실화'],hard,offset,20)).data;result.push(...page.videos.map(v=>v.id));offset+=20;assert.equal(page.hasMore,offset<expected.length);}while(page.hasMore);
  assert.deepEqual(result,expected);assert.equal(new Set(result).size,result.length);
  assert.deepEqual((await get(['미스터리','실화'],hard,offset,20)).data.videos,[]);
 }
});
