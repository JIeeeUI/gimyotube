const {test}=require('node:test');const assert=require('node:assert/strict');
const {loadRules,runPipeline}=require('../src/tag-pipeline');
test('P1 rules validate once, normalize channel Unicode, and unknown empty videos stay safe',()=>{
 const rules=loadRules();assert.equal(loadRules(),rules);assert.equal(rules.tag_rules.length,53);
 assert.deepEqual(runPipeline({title:'',channelName:'unknown',tags:[]}),{excluded:false,hidden:false,tags:[],hardOnly:true});
 const a=runPipeline({title:'',channelName:'홍시네마 HongCinema',tags:[]});
 assert.deepEqual(a.tags,['단편영화','결말포함','공포']);
 assert.deepEqual(runPipeline({title:'',channelName:' 홍시네마 𝘏𝘰𝘯𝘨𝘊𝘪𝘯𝘦𝘮𝘢 ',tags:[]}),a);
});
test('P1 excludes channel and off-topic but preserves horror override',()=>{
 assert.equal(runPipeline({channelName:'딱 봐도',title:'괴담',tags:[]}).excluded,true);
 for(const title of ['수능 응원','친구모아 아일랜드','콜 오브 듀티','츄르 직진냥','마인크래프트 어플만남'])assert.equal(runPipeline({title,channelName:'슈말코 Sumalco',tags:[]}).hidden,true,title);
 assert.equal(runPipeline({title:'콜 오브 듀티 시청자 공포썰&나폴리탄 괴담 낭독',channelName:'슈말코 Sumalco',tags:[]}).hidden,false);
});
test('P1 cleans boilerplate, uses priority and guarantees first default within three whitelist tags',()=>{
 const a=runPipeline({title:'백룸 SCP AI 이야기 ㅣ돌비공포라디오 공포툰 오싹툰',channelName:'돌비공포라디오',tags:['오싹툰','공포툰']});
 assert.deepEqual(a.tags,['백룸','SCP','공포라디오']);
 assert.ok(!runPipeline({title:'역사 이야기',channelName:'기묘한 밤',tags:['UFO','초고대문명']}).tags.includes('UFO'));
 for(const channelName of ['알론 공포라디오','으스스괴담극장','백룸 한글자막','Cryptid Lab','선오고등학교','스케줄']){
  const r=runPipeline({title:'',channelName,tags:[]});assert.equal(r.tags.length,3);assert.equal(r.hardOnly,true);
 }
 const unknown=runPipeline({title:'',channelName:'unknown',tags:['멈추지 않는 잔혹 열차','여우개담','미스테리']});assert.deepEqual(unknown.tags,['미스터리']);
});
test('P1 OFF is four-channel whitelist minus final blocked tags',()=>{
 for(const channelName of loadRules().hard_mode_config.off.allowed_channels){
  assert.equal(runPipeline({title:'사건 이야기',channelName,tags:[]}).hardOnly,false);
  assert.equal(runPipeline({title:'귀신 빙의 저주',channelName,tags:[]}).hardOnly,true);
 }
 assert.equal(runPipeline({title:'사건',channelName:'철멍뭉',tags:[]}).hardOnly,true);
});
