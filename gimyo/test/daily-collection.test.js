const {test}=require('node:test');
const assert=require('node:assert/strict');
const {openDb}=require('../src/db');
const {createCollector}=require('../src/collector');
const {createYoutube}=require('../src/youtube');
const at=iso=>Date.parse(iso);
function setup(t){
 const db=openDb(':memory:');t.after(()=>db.close());
 let time=0;
 const fetchImpl=async raw=>{
  const u=new URL(raw);let items=[];
  if(u.pathname.endsWith('/channels'))items=[{id:'channel',snippet:{title:'test'},contentDetails:{relatedPlaylists:{uploads:'uploads'}}}];
  if(u.pathname.endsWith('/playlistItems'))items=[{contentDetails:{videoId:'video01'}}];
  if(u.pathname.endsWith('/videos'))items=[{id:'video01',snippet:{title:'test',channelId:'channel',channelTitle:'test',publishedAt:new Date(time).toISOString()},contentDetails:{duration:'PT1M'},status:{madeForKids:false,embeddable:true}}];
  return Response.json({items});
 };
 const collector=createCollector({db,youtube:createYoutube({key:'fake',fetchImpl}),config:{defaultChannels:['@a']},now:()=>time});
 return {collector,clock:ms=>time=ms};
}
// 15:00 KST == 06:00 UTC
test('full collection becomes due at 15:00 KST, not 24 hours after the last one',async t=>{
 const f=setup(t);
 f.clock(at('2026-12-02T05:00:00Z'));await f.collector.refresh();
 f.clock(at('2026-12-02T05:59:59Z'));assert.equal(f.collector.needsRefresh,false,'14:59:59 KST is before the due time');
 f.clock(at('2026-12-02T06:00:00Z'));assert.equal(f.collector.needsRefresh,true,'15:00 KST is due');
 f.clock(at('2026-12-02T06:30:00Z'));await f.collector.refresh();
 f.clock(at('2026-12-03T05:59:59Z'));assert.equal(f.collector.needsRefresh,false);
 f.clock(at('2026-12-03T06:00:00Z'));assert.equal(f.collector.needsRefresh,true,'due the next day at 15:00 KST, 23.5 hours later');
});
test('a collection missed at 15:00 KST is still due the next morning',async t=>{
 const f=setup(t);
 f.clock(at('2026-12-02T06:10:00Z'));await f.collector.refresh();
 f.clock(at('2026-12-03T20:00:00Z'));assert.equal(f.collector.needsRefresh,true);
});
