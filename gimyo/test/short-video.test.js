const {test}=require('node:test'),assert=require('node:assert/strict');
const {runPipeline,forRow}=require('../src/tag-pipeline');
test('U4 single shorts predicate handles duration boundary titles and unknown length',()=>{
 const {isShortVideo}=require('../src/short-video');
 for(const video of [{durationSec:179},{duration_sec:179},{title:'#ShOrTs'},{title:'오늘 쇼츠'}])assert.equal(isShortVideo(video),true);
 for(const video of [{durationSec:180},{title:'짧은 그알',durationSec:840},{title:'숏와이'},{durationSec:null},{}])assert.equal(isShortVideo(video),false);
});
test('U4 shorts tags use duration/title only and replace old stored rules in memory',()=>{
 for(const title of ['짧은 그알','숏와이','ordinary']){
  assert.ok(!runPipeline({title,durationSec:840,tags:['쇼츠'],channelName:'unknown'}).tags.includes('쇼츠'));
  assert.ok(runPipeline({title,durationSec:120,tags:[],channelName:'unknown'}).tags.includes('쇼츠'));
 }
 const row={title:'짧은 그알',duration_sec:840,channel_name:'unknown',tags:'[]',standard_tags:'["쇼츠"]',rules_version:'1.1.0'};
 const before=JSON.stringify(row);assert.ok(!forRow(row).tags.includes('쇼츠'));assert.equal(JSON.stringify(row),before);
 assert.ok(forRow({...row,duration_sec:120,standard_tags:'[]'}).tags.includes('쇼츠'));
});
test('U3 new picks exclude shorts in both modes while an existing pair stays fixed',t=>{
 const {openDb}=require('../src/db'),{createFeed}=require('../src/feed'),{createPicks}=require('../src/picks');
 const db=openDb(':memory:');t.after(()=>db.close());const now=()=>Date.parse('2026-12-07T00:00:00Z');
 for(const [id,title,duration] of [['a','사건',179],['b','사건 쇼츠',800],['c','사건 #shorts',800],['d','사건',180],['e','사건',840]])db.prepare('INSERT INTO videos(id,title,channel_id,channel_name,duration_sec,published_at,fetched_at,made_for_kids,embeddable) VALUES(?,?,?,?,?,?,?,?,?)').run(id,title,'sample','기묘한 밤',duration,'2026-12-07','2026-12-07',0,1);
 const feed=createFeed({db,now,defaultChannels:['sample']}),picks=createPicks({db,feed,now});
 for(const hard of [false,true]){
  const all=feed.feedFor({hard,limit:100}).videos,shortIds=all.filter(v=>v.tags.includes('쇼츠')).map(v=>v.id);
  assert.deepEqual(shortIds,['a','b','c']);assert.deepEqual(feed.feedFor({hard,noShorts:true}).videos.map(v=>v.id),['d','e']);
  assert.deepEqual(picks.today({hard}).pair.map(v=>v.id).sort(),['d','e']);
 }
 db.exec("UPDATE daily_pair_sets SET video_ids='[\"a\",\"b\"]'");assert.deepEqual(picks.today({hard:true}).pair.map(v=>v.id),['a','b']);
 db.exec("DELETE FROM daily_pair_sets; DELETE FROM videos WHERE id='e'");assert.equal(picks.today().pair,null);
});
test('U4 retag dry-run consumes stored duration without writing synthetic database',t=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
 const {spawnSync}=require('node:child_process'),{openDb}=require('../src/db');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gimyo-shorts-dry-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'synthetic.db'),db=openDb(file);
 for(const [id,seconds] of [['short',120],['long',840]])db.prepare('INSERT INTO videos(id,title,channel_id,channel_name,duration_sec,published_at,fetched_at,tags) VALUES(?,?,?,?,?,?,?,?)').run(id,'ordinary','unknown','unknown',seconds,'2026-12-07','2026-12-07','[]');
 db.close();const before=fs.readFileSync(file);
 const result=spawnSync(process.execPath,[path.join(__dirname,'../scripts/retag.js'),'--db',file],{encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);const report=JSON.parse(result.stdout);
 assert.equal(report.total,2);assert.equal(report.emptyTags,1);assert.equal(report.apply,false);assert.equal(report.updated,0);
 assert.deepEqual(fs.readFileSync(file),before);assert.ok(!fs.readdirSync(dir).some(name=>name.includes('.bak-')));
 // SQLite read-only WAL connections may create empty coordination sidecars.
 if(fs.existsSync(file+'-wal'))assert.equal(fs.statSync(file+'-wal').size,0);
});
