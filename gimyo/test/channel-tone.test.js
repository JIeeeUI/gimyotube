const {test}=require('node:test');const assert=require('node:assert/strict');
const {classifyTone,visibleInOff}=require('../src/content-filter');
const {openDb}=require('../src/db');const {createFeed}=require('../src/feed');const {createPicks}=require('../src/picks');
test('R5 creature and chilling titles are hard even on soft channels',()=>{
 for(const title of ['세계 곳곳에서 목격된 전설 속 미확인 괴생명체 TOP 3 [티저]','인류사에 기록되어 전해지는 기이하고 섬뜩한 실존 인물들 | 9월의 몰아보기','섬뜩하다']){
  assert.equal(classifyTone({title},'soft'),'hard');assert.equal(visibleInOff({title},'soft'),false);
 }
});
test('R5 other mystery storytelling titles remain visible with common horror tags',()=>{
 for(const title of ['카스파 하우저 [미스터리]','제주도 516 도로 [괴담]'])assert.equal(visibleInOff({title,tags:['공포','괴담','미스테리']},'soft'),true);
});
test('R4 soft channels ignore common hard tags but retain title hard signals',()=>{
 const tags=['공포','괴담','미스테리','기묘한밤'];
 for(const title of ['역사상 가장 기묘한 인물 [미스터리]','달에 대한 미스터리','실제 사건','중립 제목']){
  assert.equal(visibleInOff({title,tags},'soft'),true,title);
  assert.equal(visibleInOff({title,tags},'mixed'),false,title);
  assert.equal(visibleInOff({title,tags}),false,title);
 }
 for(const title of ['기괴한 호러하우스','악귀 빙의 사건','무서운이야기 실화','귀신 이야기'])assert.equal(visibleInOff({title,tags},'soft'),false,title);
});
test('R1 mystery storytelling is soft in title or tags, direct horror still wins',()=>{
 for(const word of ['괴담','실화괴담','도시전설','미스터리','미스테리','기묘한 이야기','역사 미스터리','스토리텔링','트루크라임','사건사고','실종','사이비','그알','범죄']){
  assert.equal(classifyTone({title:word}),'soft',word);assert.equal(classifyTone({title:'이야기',tags:[word]}),'soft',word);
 }
 assert.equal(classifyTone({title:'무서운이야기 실화',tags:['괴담']}),'hard');
 assert.equal(classifyTone({title:'괴담',tags:['공포']}),'hard');assert.equal(classifyTone({title:'이야기'}),'unknown');
});
test('R2 OFF channel policy is pure and covers hard soft mixed and unclassified channels',()=>{
 for(const [title,tone,visible] of [['사건','hard',false],['평범한 제목','soft',true],['평범한 제목','mixed',false],['사건','mixed',true],['평범한 제목',undefined,true],['귀신','soft',false],['브이로그','soft',false]])assert.equal(visibleInOff({title},tone),visible,`${title}/${tone}`);
 const roster=require('../default-channels');assert.equal(roster.length,26);
 assert.deepEqual(roster.filter(c=>c.tone==='soft').map(c=>c.name),['썸머썸머','기묘한 밤','그것이 알고 싶다','궁금한이야기 Y']);
 assert.deepEqual(roster.filter(c=>c.tone==='mixed').map(c=>c.name),['이정푼','철멍뭉','딱봐도','스케줄','시니컬','슈말코']);assert.equal(roster.filter(c=>c.tone==='hard').length,16);
});
test('R2 names and resolved IDs share policy across feed tags and fixed picks, details stay accessible',t=>{
 const db=openDb(':memory:');t.after(()=>db.close());const now=()=>Date.parse('2026-12-02');
 const rows=[['hardname','  종이 필름  ','h1','사건'],['hardmap','renamed','mapped-hard','괴담'],['softname','썸머 썸머','s1','중립 제목'],['softmap','renamed','mapped-soft','다른 이야기'],['mixedname','딱봐도','m1','중립 제목'],['mixedsoft','딱봐도','m2','미제 사건'],['customid','custom','custom','중립 제목'],['hardtitle','썸머썸머','s2','귀신'],['daily001','썸머썸머','s3','브이로그']];
 for(const [id,name,cid,title] of rows)db.prepare('INSERT INTO videos(id,channel_name,channel_id,title,duration_sec,published_at,fetched_at,made_for_kids,embeddable,tags) VALUES(?,?,?,?,60,?,?,0,1,?)').run(id,name,cid,title,new Date(now()).toISOString(),new Date(now()).toISOString(),JSON.stringify([id]));
 db.prepare('INSERT INTO default_channels(input,channel_id) VALUES(?,?)').run('@Jongie_film','mapped-hard');
 db.prepare('INSERT INTO default_channels(input,channel_id) VALUES(?,?)').run('썸머썸머','mapped-soft');
 // Soft-channel exemption must survive both name matching and ID mapping.
 db.exec("UPDATE videos SET tags='[\"공포\",\"괴담\"]' WHERE id IN ('softname','softmap')");
 const feed=createFeed({db,defaultChannels:rows.map(r=>r[2]),fixture:false,now});
 const off=feed.feedFor({hard:false}).videos.map(v=>v.id).sort();assert.deepEqual(off,['customid','mixedsoft','softmap','softname']);
 assert.equal(feed.feedFor({hard:true}).videos.length,8);assert.ok(feed.videoById('hardmap'));
 assert.deepEqual(feed.featuredTags(['hardmap','괴담','mixedname'],{hard:false}),['괴담']);
 const picks=createPicks({db,feed,now});const pair=picks.today({hard:false}).pair;assert.ok(pair.every(v=>off.includes(v.id)));
 // Rechecking a previously fixed OFF pair must use channel policy as well.
 db.prepare('UPDATE videos SET channel_name=? WHERE id=?').run('종이필름',pair[0].id);
 assert.equal(picks.today({hard:false}).pair,null);
});
