const {test}=require('node:test'),assert=require('node:assert/strict');
const {runPipeline,loadRules}=require('../src/tag-pipeline');
test('P3 channel tone is replaced by normalized four-channel whitelist',()=>{
 const roster=require('../default-channels');assert.equal(roster.length,25);assert.ok(roster.every(c=>!('tone' in c)));assert.ok(!roster.some(c=>c.name==='딱봐도'));
 for(const channelName of loadRules().hard_mode_config.off.allowed_channels)assert.equal(runPipeline({channelName,title:'미스터리',tags:[]}).hardOnly,false);
 for(const channelName of ['철멍뭉','스케줄','알론 공포라디오','unknown'])assert.equal(runPipeline({channelName,title:'실화',tags:[]}).hardOnly,true);
});
test('P3 Unicode and spaces normalize names but unrelated channel IDs cannot grant OFF access',()=>{
 assert.equal(runPipeline({channelName:' 기 묘 한 밤 ',title:'실제 사건',tags:[]}).hardOnly,false);
 assert.equal(runPipeline({channelName:'unknown',channelId:'기묘한 밤',title:'실제 사건',tags:[]}).hardOnly,true);
 assert.equal(runPipeline({channelName:'기묘한 밤',title:'귀신 빙의',tags:[]}).hardOnly,true);
});
