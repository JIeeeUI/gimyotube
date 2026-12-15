const {test}=require('node:test');const assert=require('node:assert/strict');
const {openDb}=require('../src/db');const {loadConfig}=require('../src/config');
const {createUserData}=require('../src/userdata');const {createAdmin}=require('../src/admin');
function setup(t,fixture){
 const db=openDb(':memory:');t.after(()=>db.close());
 db.exec("INSERT INTO users(id,email) VALUES(1,'admin@test.test')");
 const config=loadConfig({DB_PATH:':memory:',ADMIN_EMAILS:'admin@test.test',DEFAULT_CHANNELS:'Default',...(fixture?{FIXTURE:'1'}:{FIXTURE:'',YOUTUBE_API_KEY:'synthetic'})});
 assert.equal(config.fixture,fixture);
 return {db,data:createUserData({db,config,feed:{}}),admin:createAdmin({db,config})};
}
const bad=e=>e.status===400&&e.code==='bad_video_id';
test('T13-4 fixture mode accepts 6-20 char ids for hide, unhide, report and admin hide/restore/dismiss',t=>{
 const f=setup(t,true);
 for(const id of ['vid-01','a'.repeat(20)]){
  f.data.hideVideo(1,id);f.data.unhideVideo(1,id);f.data.reportVideo(1,id);
  f.admin.hideVideo(1,id);f.admin.restoreVideo(1,id);f.admin.dismissVideoReport(1,id);
 }
 for(const id of ['short','a'.repeat(21),'bad!bad!bad',null,3]){
  assert.throws(()=>f.data.hideVideo(1,id),bad);assert.throws(()=>f.admin.hideVideo(1,id),bad);
 }
});
test('T13-4 live mode keeps the 11 char rule',t=>{
 const f=setup(t,false);
 for(const id of ['vid-01','a'.repeat(12)]){
  assert.throws(()=>f.data.hideVideo(1,id),bad);assert.throws(()=>f.data.unhideVideo(1,id),bad);assert.throws(()=>f.data.reportVideo(1,id),bad);
  assert.throws(()=>f.admin.hideVideo(1,id),bad);assert.throws(()=>f.admin.restoreVideo(1,id),bad);assert.throws(()=>f.admin.dismissVideoReport(1,id),bad);
 }
 const id='abcdefghijk';
 f.data.hideVideo(1,id);f.data.unhideVideo(1,id);f.data.reportVideo(1,id);f.admin.hideVideo(1,id);f.admin.restoreVideo(1,id);f.admin.dismissVideoReport(1,id);
});
