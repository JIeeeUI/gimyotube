const {test}=require('node:test'),assert=require('node:assert/strict');
const {isVlog}=require('../src/content-filter');const {runPipeline}=require('../src/tag-pipeline');
test('P3 unconditional vlog exclusion survives replacement of old content classifier',()=>{
 for(const title of ['공포 VLOG','귀신 브이로그','myvlogvideo','ＶＬＯＧ 괴담'])assert.equal(isVlog(title),true);
 assert.equal(isVlog('귀신 이야기'),false);
});
test('P3 off-topic rules ignore common tags, allow configured horror override, and preserve unknown',()=>{
 assert.equal(runPipeline({title:'친구모아 아일랜드',tags:['공포게임'],channelName:'슈말코 Sumalco'}).hidden,true);
 assert.equal(runPipeline({title:'콜 오브 듀티 시청자 공포썰',tags:[],channelName:'슈말코 Sumalco'}).hidden,false);
 assert.equal(runPipeline({title:'알 수 없는 이야기',tags:[],channelName:'unknown'}).hidden,false);
});
