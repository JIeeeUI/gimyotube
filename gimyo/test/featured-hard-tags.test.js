const {test}=require('node:test'),assert=require('node:assert/strict');
const {openDb}=require('../src/db'),{createFeed}=require('../src/feed'),{loadRules}=require('../src/tag-pipeline');
test('P3 mode chips retain JSON order, ignore FEATURED_TAGS, and never lead to empty results',t=>{
 const db=openDb(':memory:');t.after(()=>db.close());const now=()=>Date.parse('2026-12-03'),rules=loadRules();
 for(const [i,title] of [...rules.hard_mode_config.on.ui_filter_chips,...rules.hard_mode_config.off.ui_filter_chips].entries())
 db.prepare('INSERT INTO videos(id,title,channel_id,channel_name,duration_sec,published_at,fetched_at,made_for_kids,embeddable) VALUES(?,?,?, ?,60,?,?,0,1)').run('tag'+i,title,'default','기묘한 밤',new Date(now()).toISOString(),new Date(now()).toISOString());
 const feed=createFeed({db,defaultChannels:['default'],now});
 for(const hard of [false,true]){
  const chips=feed.featuredTags(['ignored'],{hard});assert.deepEqual(chips,rules.hard_mode_config[hard?'on':'off'].ui_filter_chips);
  for(const tag of chips)assert.ok(feed.feedFor({hard,tag}).videos.length);
 }
 db.exec('DELETE FROM videos');assert.deepEqual(feed.featuredTags(undefined,{hard:true}),[]);
});
