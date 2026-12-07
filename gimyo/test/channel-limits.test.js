const {test}=require('node:test');
const assert=require('node:assert/strict');
const {openDb}=require('../src/db');
const {createUserData}=require('../src/userdata');
function setup(t){
 const db=openDb(':memory:');t.after(()=>db.close());db.exec("INSERT INTO users(id,email) VALUES(1,'a@test'),(2,'b@test')");
 let clock=Date.parse('2026-12-07T00:00:00Z'),calls=0,collections=0;
 const data=createUserData({db,now:()=>clock,config:{defaultChannels:['Default'],fixture:false},youtube:{resolveChannel:async input=>{calls++;if(input.startsWith('bad'))throw Error('missing');return {channelId:'UC'+input,title:input};}},collector:{collectChannel:async()=>{collections++;}}});
 return {db,data,calls:()=>calls,collections:()=>collections,advance:n=>clock+=n};
}
test('S1 existing channels and defaults bypass calls and limits; concurrent new attempts stop at five',async t=>{
 const f=setup(t);await f.data.addChannel(1,'new');
 for(const input of ['new','UCnew','Default'])assert.equal((await f.data.addChannel(1,input)).created,false);
 assert.equal(f.calls(),1);assert.equal(f.collections(),1);
 const results=await Promise.allSettled(Array.from({length:6},(_,i)=>f.data.addChannel(1,'channel'+i)));
 assert.equal(results.filter(r=>r.status==='fulfilled').length,4);
 assert.ok(results.filter(r=>r.status==='rejected').every(r=>r.reason.code==='rate_limited'));
 assert.equal(f.calls(),5);await f.data.addChannel(2,'other');assert.equal(f.calls(),6);
});
test('S1 failed attempts count toward minute and KST daily limits',async t=>{
 const f=setup(t);
 for(let group=0;group<6;group++){for(let i=0;i<5;i++)await assert.rejects(f.data.addChannel(1,'bad'+group+i),e=>e.status===422);f.advance(60000);}
 await assert.rejects(f.data.addChannel(1,'badNext'),e=>e.status===429);assert.equal(f.calls(),30);
 f.advance(15*3600e3);await assert.rejects(f.data.addChannel(1,'badTomorrow'),e=>e.status===422);assert.equal(f.calls(),31);
});
test('S1 thirty active personal channels cap excludes defaults and releases removed slots',async t=>{
 const f=setup(t),save=f.db.prepare('INSERT INTO user_channels(user_id,key,name) VALUES(1,?,?)');
 for(let i=0;i<30;i++)save.run('c'+i,'c'+i);
 await assert.rejects(f.data.addChannel(1,'extra'),e=>e.status===409&&e.code==='channel_limit');assert.equal(f.calls(),0);
 assert.equal((await f.data.addChannel(1,'c0')).created,false);
 assert.equal((await f.data.addChannel(1,'Default')).created,false);
 f.data.removeChannel(1,'Default');assert.equal((await f.data.addChannel(1,'Default')).created,false);
 f.data.removeChannel(1,'c0');await f.data.addChannel(1,'extra');assert.equal(f.calls(),1);
});
