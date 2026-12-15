const {test}=require('node:test');const assert=require('node:assert/strict');
const {createCollection}=require('../src/collection');const {createApp,startCollection}=require('../server');const {loadConfig}=require('../src/config');
function flaky(){
 const state={broken:true,reads:0,ensured:0};
 const collector={
  get needsRefresh(){state.reads++;if(state.broken)throw Object.assign(new Error('database is locked: secret-token'),{code:'SQLITE_BUSY'});return true;},
  ensureFresh:async()=>{state.ensured++;return {};},refresh:async()=>({}),
 };
 return {state,collector};
}
test('T13-2 a throwing needsRefresh getter is contained, logged safely, and retried after the 10 minute cooldown',async t=>{
 const logs=[];t.mock.method(console,'error',(...args)=>logs.push(args.join(' ')));
 let clock=1000000;const {state,collector}=flaky();const collection=createCollection(collector,{now:()=>clock});
 await assert.doesNotReject(async()=>collection.start());
 assert.equal(collection.errorKind,'internal');assert.equal(logs.length,1);assert.ok(!logs[0].includes('secret-token'));
 clock+=599999;await collection.start();assert.equal(state.reads,1,'no retry inside the cooldown');assert.equal(logs.length,1);
 clock+=1;state.broken=false;await collection.start();
 assert.equal(state.reads,2);assert.equal(state.ensured,1);assert.equal(collection.errorKind,null);
});
test('T13-2 recovery with nothing to refresh clears the error',async t=>{
 t.mock.method(console,'error',()=>{});
 let clock=0,broken=true;const collection=createCollection({get needsRefresh(){if(broken)throw new Error('x');return false;}},{now:()=>clock});
 await collection.start();assert.equal(collection.errorKind,'internal');
 clock=600000;broken=false;await collection.start();assert.equal(collection.errorKind,null);
});
test('T13-2 /api/feed keeps serving the feed when needsRefresh throws',async t=>{
 t.mock.method(console,'error',()=>{});
 const {collector}=flaky();
 const app=createApp(loadConfig({DB_PATH:':memory:',YOUTUBE_API_KEY:'fake'}),{collector});
 await new Promise(r=>app.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>app.close(r)));
 const res=await fetch(`http://127.0.0.1:${app.address().port}/api/feed`);
 assert.equal(res.status,200);const body=await res.json();assert.ok(Array.isArray(body.videos));assert.equal(body.stale,true);
});
test('T13-2 collection timer callback never throws or leaves a rejection',async t=>{
 const logs=[];t.mock.method(console,'error',(...args)=>logs.push(args.join(' ')));
 let mode='throw',callback,delay,cleared;const timer={unref(){}};
 const app={collection:{start(){if(mode==='throw')throw new Error('sync boom');if(mode==='reject')return Promise.reject(new Error('async boom'));}},once(){}};
 const result=startCollection(app,{fixture:false,youtubeKey:'k'},{setInterval:(fn,ms)=>{callback=fn;delay=ms;return timer;},clearInterval:handle=>{cleared=handle;}});
 assert.equal(result,timer);assert.equal(delay,3600000);
 assert.doesNotThrow(()=>callback());mode='reject';assert.doesNotThrow(()=>callback());
 await new Promise(r=>setImmediate(r));assert.ok(logs.length>=3);
});
