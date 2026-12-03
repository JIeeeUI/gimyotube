const {test}=require('node:test');
const assert=require('node:assert/strict');
const entries=require('../default-channels');
const {createYoutube}=require('../src/youtube');
test('C1 six requested channel profiles extend existing roster to 26',()=>{
 assert.equal(entries.length,26);
 assert.deepEqual(entries.slice(20).map(({name,input,tone})=>({name,input,tone})),[
  {name:'그것이 알고 싶다',input:'@sbstruth',tone:'soft'},
  {name:'궁금한이야기 Y',input:'@sbswhystory',tone:'soft'},
  {name:'스케줄',input:'@SCHZUL',tone:'mixed'},
  {name:'시니컬',input:'@cynicalism',tone:'mixed'},
  {name:'슈말코',input:'@sumalco',tone:'mixed'},
  {name:'알론 공포 라디오',input:'@알론공포라디오',tone:'hard'}
 ]);
 assert.equal(new Set(entries.map(c=>c.input)).size,26);
});
test('C1 Korean handles and encoded channel URLs reach forHandle intact without search',async()=>{
 const seen=[];
 const youtube=createYoutube({key:'fake-test',fetchImpl:async raw=>{
  const u=new URL(raw);assert.ok(u.pathname.endsWith('/channels'));
  assert.equal(u.searchParams.get('forHandle'),'@알론공포라디오');
  assert.ok(!raw.includes('알론'));assert.ok(raw.includes('%EC%95%8C'));
  seen.push(raw);
  return Response.json({items:[{id:'UC0000000000000000000000',snippet:{title:'알론 공포 라디오'},contentDetails:{relatedPlaylists:{uploads:'uploads'}}}]});
 }});
 for(const input of ['  @알론공포라디오  ','https://www.youtube.com/@알론공포라디오','https://youtube.com/'+encodeURIComponent('@알론공포라디오')]){
  assert.equal((await youtube.resolveChannel(input)).channelId,'UC0000000000000000000000');
 }
 assert.equal(seen.length,3);
});
