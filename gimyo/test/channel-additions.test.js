const {test}=require('node:test');
const assert=require('node:assert/strict');
const entries=require('../default-channels');
const {createYoutube}=require('../src/youtube');
test('C1 six requested channel profiles extend existing roster to 25',()=>{
 assert.equal(entries.length,25);
 assert.deepEqual(entries.slice(19).map(({name,input})=>({name,input})),[
  {name:'그것이 알고 싶다',input:'@sbstruth'},
  {name:'궁금한이야기 Y',input:'@sbswhystory'},
  {name:'스케줄',input:'@SCHZUL'},
  {name:'시니컬',input:'@cynicalism'},
  {name:'슈말코',input:'@sumalco'},
  {name:'알론 공포 라디오',input:'@알론공포라디오'}
 ]);
 assert.equal(new Set(entries.map(c=>c.input)).size,25);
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
