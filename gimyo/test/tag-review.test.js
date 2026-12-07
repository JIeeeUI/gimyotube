const {test}=require('node:test'),assert=require('node:assert/strict');
const {runPipeline,loadRules}=require('../src/tag-pipeline');
const cases=require('../test-support/tag-review-cases.json');
const tags=title=>runPipeline({title,channelName:'unknown',durationSec:600,tags:[]}).tags;
for(const c of cases){
 if(c.negative)test(`T7 negative ${c.tag}: ${c.negative}`,()=>assert.ok(!tags(c.negative).includes(c.tag)));
 test(`T7 positive ${c.tag}: ${c.positive}`,()=>assert.ok(tags(c.positive).includes(c.tag)));
}
test('T7 exactly 28 approved replacements; all 53 names priorities and deferred patterns stay unchanged',()=>{
 const rules=loadRules();assert.equal(cases.filter(c=>c.proposedPattern).length,28);
 assert.deepEqual(rules.tag_rules.map(r=>r.tag),cases.map(c=>c.tag));
 for(const [i,c]of cases.entries())assert.equal(rules.tag_rules[i].pattern,c.proposedPattern||c.originalPattern,c.tag);
 assert.equal(rules.meta.max_tags_per_card,3);assert.notEqual(rules.meta.version,'1.1.1');
 for(const title of cases.map(c=>c.positive))assert.ok(tags(title).length<=3);
 assert.equal(runPipeline({channelName:'딱봐도',title:'공포 괴담',tags:[]}).excluded,true);
 assert.equal(runPipeline({channelName:'슈말코 Sumalco',title:'콜 오브 듀티',tags:[]}).hidden,true);
 assert.equal(runPipeline({channelName:'슈말코 Sumalco',title:'콜 오브 듀티 시청자 공포썰',tags:[]}).hidden,false);
 const mixed=tags('백룸 SCP AI 괴담');assert.deepEqual(mixed,['백룸','SCP','AI']);
});
test('T7 Korean attached words use context/lookahead, while English token boundaries reject substrings',()=>{
 for(const [title,tag]of [['로블록스공포게임','공포게임'],['인공지능괴담','AI'],['무당의굿','무당'],['살인사건','살인사건']])assert.ok(tags(title).includes(tag),title);
 for(const [title,tag]of [['살인적인 물가','살인사건'],['굿즈 언박싱','무당'],['steamroller 공포','공포게임'],['chair 공포','AI'],['entitylist 공포','인외']])assert.ok(!tags(title).includes(tag),title);
});
