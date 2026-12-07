const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');const {openDb}=require('../src/db');
const {createCollector}=require('../src/collector');const {createHash}=require('node:crypto');
const roster=require('../default-channels');
test('P2 legacy columns migrate safely; retag dry run never writes and apply backs up before migration',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gimyo-retag-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const file=path.join(dir,'test.db');
 let db=openDb(file);
 assert.ok(db.prepare('PRAGMA table_info(videos)').all().some(c=>c.name==='standard_tags'));
 db.exec("INSERT INTO videos(id,channel_id,channel_name,title,duration_sec,published_at,fetched_at,tags) VALUES('old','channel','기묘한 밤','미스터리',60,'2026-12-03','2026-12-03','[\"UFO\"]')");
 for(const col of ['standard_tags','hard_only','pipeline_hidden','rules_version'])db.exec(`ALTER TABLE videos DROP COLUMN ${col}`);db.close();
 const before=fs.readFileSync(file);const run=args=>spawnSync(process.execPath,[path.join(__dirname,'../scripts/retag.js'),'--db',file,...args],{encoding:'utf8'});
 let r=run([]);assert.equal(r.status,0,r.stderr);assert.equal(JSON.parse(r.stdout).apply,false);assert.deepEqual(fs.readFileSync(file),before);
 assert.equal(fs.readdirSync(dir).filter(n=>n.includes('.bak-')).length,0);
 r=run(['--apply']);assert.equal(r.status,0,r.stderr);const report=JSON.parse(r.stdout);assert.equal(report.updated,1);assert.ok(fs.existsSync(report.backup));
 const back=new DatabaseSync(report.backup,{readOnly:true});assert.ok(!back.prepare('PRAGMA table_info(videos)').all().some(c=>c.name==='standard_tags'));back.close();
 db=openDb(file);const row=db.prepare('SELECT * FROM videos').get();assert.equal(row.tags,'["UFO"]');assert.equal(row.rules_version,require('../src/tag-pipeline').loadRules().meta.version);assert.ok(!JSON.parse(row.standard_tags).includes('UFO'));db.close();
});
test('P2 legacy plus removed channel signature promotes without fetching; additions and 24h still refresh',async t=>{
 const db=openDb(':memory:');t.after(()=>db.close());const inputs=roster.map(c=>c.input),retired=roster.retiredInputs;
 assert.equal(inputs.length,25);assert.equal(retired.length,1);
 const hash=channels=>createHash('sha256').update(JSON.stringify({channels:[...channels].sort(),excludedPlaylists:roster.filter(c=>c.excludedPlaylistId).map(c=>[c.input,c.excludedPlaylistId]).sort()})).digest('hex');
 const save=db.prepare('INSERT INTO app_state(key,value) VALUES(?,?)');save.run('default_channels_signature',hash([...inputs,...retired]));save.run('full_collection_at','2026-12-03T00:00:00.000Z');
 let time=Date.parse('2026-12-03T01:00:00Z'),calls=0;const youtube={stats:{calls:0},resolveChannel:async()=>{calls++;throw Error('must not fetch');}};
 const make=defaultChannels=>createCollector({db,youtube,config:{defaultChannels},now:()=>time});
 const c=make(inputs);assert.equal(c.needsRefresh,false);await c.ensureFresh();assert.equal(calls,0);assert.equal(db.prepare("SELECT value FROM app_state WHERE key='default_channels_signature'").get().value,hash(inputs));
 assert.equal(make(inputs.slice(1)).needsRefresh,false);assert.equal(make([...inputs,'@new']).needsRefresh,true);
 time+=24*864e5;assert.equal(c.needsRefresh,true);
});
test('P2 collection saves pipeline fields and skips excluded channel before uploads',async t=>{
 const db=openDb(':memory:');t.after(()=>db.close());let uploads=0;
 const youtube={stats:{calls:0},resolveChannel:async input=>({channelId:input,title:input,uploadsPlaylistId:input}),listUploadIds:async input=>{uploads++;return [input];},getVideos:async ids=>ids.map(id=>({id,channelId:id,channelName:id,title:'수능 응원',tags:[],durationSec:60,publishedAt:'2026-12-03',madeForKids:false,embeddable:true})),getComments:async()=>[]};
 await createCollector({db,youtube,config:{defaultChannels:['딱봐도','윤시원']}}).refresh();assert.equal(uploads,1);
 const rows=db.prepare('SELECT * FROM videos').all();assert.equal(rows.length,1);assert.equal(rows[0].pipeline_hidden,1);assert.equal(rows[0].rules_version,require('../src/tag-pipeline').loadRules().meta.version);
});
