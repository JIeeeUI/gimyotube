const {test}=require('node:test');const assert=require('node:assert/strict');
const {createApp,startCollection}=require('../server');const {loadConfig}=require('../src/config');
test('D1 all mixed default inputs collect and retain readable personal names',async t=>{
 const entries=require('../default-channels');const {createUserData}=require('../src/userdata');
 const config=loadConfig({DB_PATH:':memory:',YOUTUBE_API_KEY:'fake'});
 const rows=entries.map((c,i)=>({...c,id:c.input.startsWith('UC')?c.input:'UC'+String(i).padStart(22,'0'),video:'video'+String(i).padStart(3,'0')}));
 const app=createApp(config,{fetchImpl:async raw=>{
  const u=new URL(raw),q=u.searchParams;let items=[];
  if(u.pathname.endsWith('/search')){const r=rows.find(r=>r.input===q.get('q'));items=[{id:{channelId:r.id},snippet:{title:r.input}}];}
  if(u.pathname.endsWith('/channels')){const r=rows.find(r=>r.id===q.get('id')||r.input===q.get('forHandle'));items=[{id:r.id,snippet:{title:r.name},contentDetails:{relatedPlaylists:{uploads:r.id}}}];}
  if(u.pathname.endsWith('/playlistItems')){const row=rows.find(r=>r.id===q.get('playlistId'));items=row?[{contentDetails:{videoId:row.video}}]:[];}
  if(u.pathname.endsWith('/videos'))items=q.get('id').split(',').map(id=>{const r=rows.find(r=>r.video===id);return {id,snippet:{title:'test',channelId:r.id,channelTitle:r.name,publishedAt:new Date().toISOString()},contentDetails:{duration:'PT1M'},status:{madeForKids:false,embeddable:true}};});
  return Response.json({items});
 }});t.after(()=>app.db.close());
 app.db.exec("INSERT INTO users(id,email) VALUES(1,'test@test.test')");
 const data=createUserData({db:app.db,feed:app.feed,config});
 assert.deepEqual(data.state(1).myChannels.map(c=>c.name),entries.map(c=>c.name));
 await app.collection.start();assert.equal(app.collection.errorKind,null);
 assert.equal(app.feed.feedFor().videos.length,25);
 assert.equal(app.db.prepare('SELECT count(*) n FROM default_channels').get().n,25);
 assert.deepEqual(data.state(1).myChannels.map(c=>c.name),entries.map(c=>c.name));
 assert.ok(data.state(1).myChannels.every(c=>c.isDefault));
});
test('D2 fixture startup is inert and admin refresh waits for completion',async t=>{
 let release;const gate=new Promise(r=>release=r);
 const config=loadConfig({DB_PATH:':memory:',FIXTURE:'1',DEV_LOGIN:'1',ADMIN_EMAILS:'admin@test.test'});
 const app=createApp(config,{collector:{ensureFresh:async()=>{},refresh:async()=>gate}});
 await new Promise(r=>app.listen(0,'127.0.0.1',r));t.after(async()=>{release();await new Promise(r=>app.close(r));});
 assert.equal(startCollection(app,config),null);
 const root=`http://127.0.0.1:${app.address().port}`;
 assert.equal((await (await fetch(root+'/api/feed?hard=1')).json()).collecting,false);
 const login=await fetch(root+'/api/auth/dev',{method:'POST',headers:{'X-Gimyo':'1','Content-Type':'application/json'},body:JSON.stringify({email:'admin@test.test'})});
 const cookie=login.headers.get('set-cookie').split(';')[0];await login.text();
 config.fixture=false;config.youtubeKey='fake';let done=false;
 const request=fetch(root+'/api/admin/refresh',{method:'POST',headers:{'X-Gimyo':'1',Cookie:cookie}}).then(async r=>{await r.text();done=true;return r.status;});
 await new Promise(r=>setTimeout(r,30));assert.equal(done,false);release();assert.equal(await request,204);
});
test('D1 twenty-five defaults preserve labels before collection and allow overrides',()=>{
 const c=loadConfig({});assert.equal(c.defaultChannels.length,25);
 assert.equal(c.defaultChannels[0],'UC9aUIOFL_OeARVA6MtBTZAQ');
 assert.deepEqual(loadConfig({DEFAULT_CHANNELS:'  '}).defaultChannels,c.defaultChannels);
 assert.deepEqual(loadConfig({DEFAULT_CHANNELS:'@custom'}).defaultChannels,['@custom']);
 assert.ok(c.defaultChannelNames[c.defaultChannels[9]].includes('홍시네마'));
});
test('D2 slow fake fetch never blocks feed, completion and cooldown use injected clock',async t=>{
 let release;let gate=new Promise(r=>release=r);let calls=0,fail=false,time=Date.parse('2026-12-01');
 const config=loadConfig({DB_PATH:':memory:',YOUTUBE_API_KEY:'fake-key',DEFAULT_CHANNELS:'@test'});
 const app=createApp(config,{now:()=>time,fetchImpl:async raw=>{
  calls++;await gate;if(fail)throw new Error('https://private/?key=fake-key');const u=new URL(raw);
  let items=[];
  if(u.pathname.endsWith('/channels'))items=[{id:'channel',snippet:{title:'test'},contentDetails:{relatedPlaylists:{uploads:'uploads'}}}];
  if(u.pathname.endsWith('/playlistItems'))items=[{contentDetails:{videoId:'video01'}}];
  if(u.pathname.endsWith('/videos'))items=[{id:'video01',snippet:{title:'test',channelId:'channel',channelTitle:'test',publishedAt:'2026-12-01T00:00:00Z'},contentDetails:{duration:'PT1M'},status:{madeForKids:false,embeddable:true}}];
  return Response.json({items});
 }});
 await new Promise(r=>app.listen(0,'127.0.0.1',r));
 t.after(async()=>{release();try {await app.collection?.idle();} finally {await new Promise(r=>app.close(r));}});
 const timer=startCollection(app,config);assert.equal(timer.hasRef(),false);t.after(()=>clearInterval(timer));
 const get=async()=>{const r=await fetch(`http://127.0.0.1:${app.address().port}/api/feed?hard=1`,{signal:AbortSignal.timeout(1000)});assert.equal(r.status,200);return r.json();};
 let r=await get();assert.equal(r.collecting,true);assert.deepEqual(r.videos,[]);assert.match(r.notice,/[가-힣]/);
 release();await app.collection.idle();r=await get();assert.equal(r.collecting,false);assert.equal(r.videos.length,1);
 time+=25*3600000;gate=new Promise(r=>release=r);r=await get();assert.equal(r.stale,true);assert.equal(r.collecting,true);assert.equal(r.videos.length,1);
 fail=true;release();await app.collection.idle();r=await get();assert.equal(r.collecting,false);assert.match(r.notice,/[가-힣]/);assert.ok(!JSON.stringify(r).includes('fake-key'));const count=calls;
 time+=599999;await get();assert.equal(calls,count);time++;await get();await app.collection.idle();assert.ok(calls>count);
});
