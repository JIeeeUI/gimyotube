const {test}=require('node:test'),assert=require('node:assert/strict');const {setup}=require('../test-support/user-video-helper');
test('both admin lists treat empty status as open and reject other unknown values',async t=>{
 const f=await setup(t);
 const id=f.ids[0];
 await f.req('/api/me/video-reports',1,'POST',{videoId:id});
 await f.req('/api/admin/video-reports/'+id+'/dismiss',3,'POST');
 assert.equal((await f.req('/api/admin/video-reports?status=all',3)).data.reports.length,1);
 for(const path of ['/api/admin/reports','/api/admin/video-reports']){
  const empty=await f.req(path+'?status=',3);
  assert.equal(empty.status,200);
  assert.deepEqual(empty.data,(await f.req(path+'?status=open',3)).data);
  assert.deepEqual(empty.data,{reports:[]});
  const invalid=await f.req(path+'?status=invalid',3);
  assert.equal(invalid.status,400);
  assert.equal(invalid.data.error.code,'bad_status');
 }
});
test('U1 reports are idempotent, anonymous aggregates, guarded, dismissed and actioned atomically',async t=>{
 const f=await setup(t),id=f.ids[0],other=f.ids[1];
 assert.equal((await f.req('/api/me/video-reports',null,'POST',{videoId:id})).status,401);
 for(const videoId of [null,'bad',123,'x'.repeat(12)]){const r=await f.req('/api/me/video-reports',1,'POST',{videoId});assert.equal(r.status,400);assert.equal(r.data.error.code,'bad_video_id');}
 for(const user of [1,1,2])assert.equal((await f.req('/api/me/video-reports',user,'POST',{videoId:id,userId:3})).status,204);
 await f.req('/api/me/video-reports',1,'POST',{videoId:other});
 assert.equal(f.app.feed.feedFor().videos.length,60);
 for(const [user,status] of [[null,401],[1,403]])assert.equal((await f.req('/api/admin/video-reports',user)).status,status);
 assert.equal((await f.req('/api/admin/video-reports',3,'GET',undefined,{'Cf-Ray':''})).status,403);
 const reports=(await f.req('/api/admin/video-reports',3)).data.reports;
 assert.deepEqual(reports[0],{videoId:id,title:'미스터리 사건',channelName:'기묘한 밤',count:2,firstReportedAt:new Date(f.now()).toISOString(),hidden:false});
 assert.ok(!/user_id|email|author|@test/.test(JSON.stringify(reports)));
 assert.equal((await f.req('/api/admin/video-reports?status=invalid',3)).status,400);
 assert.equal((await f.req('/api/admin/video-reports/bad/dismiss',3,'POST')).status,400);
 assert.equal((await f.req(`/api/admin/video-reports/${other}/dismiss`,1,'POST')).status,403);
 assert.equal((await f.req(`/api/admin/video-reports/${other}/dismiss`,3,'POST',{}, {'X-Gimyo':''})).status,403);
 assert.equal((await f.req(`/api/admin/video-reports/${other}/dismiss`,3,'POST')).status,204);
 assert.equal((await f.req('/api/me/video-reports',1,'POST',{videoId:other})).status,204);
 assert.equal(f.db.prepare('SELECT status FROM video_reports WHERE video_id=?').get(other).status,'dismissed');
 assert.equal(f.db.prepare("SELECT count(*) n FROM audit_log WHERE action='video_report_dismiss'").get().n,1);
 assert.equal((await f.req(`/api/admin/videos/${id}/hide`,3,'POST')).status,204);
 assert.equal(f.db.prepare("SELECT count(*) n FROM video_reports WHERE status='actioned'").get().n,2);
 assert.deepEqual((await f.req('/api/admin/video-reports',3)).data.reports,[]);
 assert.equal((await f.req('/api/admin/video-reports?status=all',3)).data.reports[0].hidden,true);
 await f.req(`/api/admin/videos/${id}/restore`,3,'POST');assert.deepEqual((await f.req('/api/admin/video-reports',3)).data.reports,[]);
});
test('U1 reports count 30 distinct per KST day, concurrent duplicates remain 204 and next day resets',async t=>{
 const f=await setup(t);
 const responses=await Promise.all(f.ids.slice(0,30).map(videoId=>f.req('/api/me/video-reports',1,'POST',{videoId})));assert.ok(responses.every(r=>r.status===204));
 for(const r of await Promise.all([1,2].map(()=>f.req('/api/me/video-reports',1,'POST',{videoId:f.ids[0]}))))assert.equal(r.status,204);
 let r=await f.req('/api/me/video-reports',1,'POST',{videoId:f.ids[30]});assert.equal(r.status,429);assert.equal(r.data.error.code,'rate_limited');
 await f.req(`/api/admin/video-reports/${f.ids[0]}/dismiss`,3,'POST');assert.equal((await f.req('/api/me/video-reports',1,'POST',{videoId:f.ids[30]})).status,429);
 f.advance(60000);assert.equal((await f.req('/api/me/video-reports',1,'POST',{videoId:f.ids[30]})).status,204);
 assert.equal((await f.req('/api/me/video-reports',1,'POST',{videoId:'missing0000'})).status,204);
 f.db.prepare('UPDATE videos SET made_for_kids=1 WHERE id=?').run(f.ids[31]);assert.equal((await f.req('/api/me/video-reports',1,'POST',{videoId:f.ids[31]})).status,204);
 f.db.exec('DELETE FROM videos');assert.equal((await f.req('/api/admin/video-reports',3)).data.reports[0].title,'');
 await f.req('/api/me/video-reports',2,'POST',{videoId:'missing0000'});
 await f.req('/api/me',1,'DELETE',{confirm:true});assert.equal(f.db.prepare('SELECT count(*) n FROM video_reports WHERE user_id=1').get().n,0);
 assert.equal(f.db.prepare('SELECT count(*) n FROM video_reports WHERE user_id=2').get().n,1);
});
test('U1 report moderation audit failure rolls back statuses and global hiding',async t=>{
 const f=await setup(t),id=f.ids[0];await f.req('/api/me/video-reports',1,'POST',{videoId:id});
 f.db.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT,'test'); END");
 for(const path of [`/api/admin/video-reports/${id}/dismiss`,`/api/admin/videos/${id}/hide`]){
  assert.equal((await f.req(path,3,'POST')).status,500);assert.equal(f.db.prepare('SELECT status FROM video_reports').get().status,'open');
  assert.equal(f.db.prepare('SELECT count(*) n FROM hidden_videos WHERE hidden=1').get().n,0);
 }
});
