const {test}=require('node:test');const assert=require('node:assert/strict');
const {securityHeaders}=require('../src/http');const {openDb}=require('../src/db');
const {EventEmitter}=require('node:events');
test('S2 S4 framing denied while YouTube and Google GIS remain allowed',()=>{
 const h={};securityHeaders({setHeader:(k,v)=>h[k]=v});
 assert.match(h['Content-Security-Policy'],/frame-ancestors 'none'/);assert.equal(h['X-Frame-Options'],'DENY');
 assert.match(h['Content-Security-Policy'],/frame-src https:\/\/www.youtube.com https:\/\/accounts.google.com/);
 assert.match(h['Content-Security-Policy'],/connect-src 'self' https:\/\/accounts.google.com\/gsi\//);
 assert.match(h['Content-Security-Policy'],/style-src 'self' 'unsafe-inline' https:\/\/accounts.google.com\/gsi\/style(;|$)/);
 assert.equal(h['Cross-Origin-Opener-Policy'],'same-origin-allow-popups');
 for(const d of ["object-src 'none'","base-uri 'none'","form-action 'self'"])assert.ok(h['Content-Security-Policy'].split('; ').includes(d),d);
});
test('S3 session cleanup runs immediately and hourly, survives failure, and stops on close',t=>{
 const db=openDb(':memory:');t.after(()=>db.close());db.exec("INSERT INTO users(id,email) VALUES(1,'a@test');INSERT INTO sessions(token_hash,user_id,expires_at) VALUES('old',1,'2026-12-07T00:00:00.000Z'),('new',1,'2026-12-07T01:00:00.000Z')");
 const {startSessionCleanup}=require('../server');assert.equal(typeof startSessionCleanup,'function');
 const app=new EventEmitter();app.db=db;let tick,delay,unref=false,cleared=false,time=Date.parse('2026-12-07T00:00:00Z');
 const timer={unref:()=>unref=true};
 startSessionCleanup(app,{now:()=>time,setInterval:(f,ms)=>{tick=f;delay=ms;return timer;},clearInterval:x=>{assert.equal(x,timer);cleared=true;}});
 assert.equal(db.prepare('SELECT count(*) n FROM sessions').get().n,1);assert.equal(delay,3600000);assert.ok(unref);
 db.exec("CREATE TRIGGER fail_cleanup BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT,'failure'); END");time+=3600000;assert.doesNotThrow(tick);
 db.exec('DROP TRIGGER fail_cleanup');tick();assert.equal(db.prepare('SELECT count(*) n FROM sessions').get().n,0);
 app.emit('close');assert.ok(cleared);
});
test('T1 T4 lookup indexes and five second busy timeout exist',t=>{
 const db=openDb(':memory:');t.after(()=>db.close());
 assert.equal(db.prepare('PRAGMA busy_timeout').get().timeout,5000);
 for(const [table,columns] of [['yt_comments',['video_id']],['excluded_playlist_videos',['video_id','fetched_at']]]){
  const indexes=db.prepare(`PRAGMA index_list(${table})`).all();
  assert.ok(indexes.some(i=>JSON.stringify(db.prepare(`PRAGMA index_info(${i.name})`).all().map(c=>c.name))===JSON.stringify(columns)),table);
 }
});
