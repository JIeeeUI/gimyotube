const assert=require('node:assert/strict');
const {openDb}=require('../src/db');const {loadConfig}=require('../src/config');
const {createApp}=require('../server');const {createSessions}=require('../src/session');
async function setup(t){
 const db=openDb(':memory:');let time=Date.parse('2026-12-03T14:59:00Z');const now=()=>time;
 db.exec("INSERT INTO users(id,email,google_sub) VALUES(1,'a@test.test','a'),(2,'b@test.test','b'),(3,'admin@test.test','admin')");
 const ids=Array.from({length:125},(_,i)=>'video'+String(i).padStart(6,'0'));
 for(const id of ids)db.prepare('INSERT INTO videos(id,title,channel_id,channel_name,duration_sec,published_at,fetched_at,made_for_kids,embeddable) VALUES(?,?,?,?,600,?,?,0,1)')
 .run(id,'미스터리 사건','sample','기묘한 밤',new Date(time).toISOString(),new Date(time).toISOString());
 const config=loadConfig({DB_PATH:':memory:',YOUTUBE_API_KEY:'fake',GOOGLE_CLIENT_ID:'fake',ADMIN_EMAILS:'admin@test.test',DEFAULT_CHANNELS:'sample'});
 const sessions=createSessions(db,{now});const cookies=Object.fromEntries([1,2,3].map(id=>[id,`gimyo_sid=${sessions.create(id)}`]));
 const app=createApp(config,{db,sessions,now,collector:{needsRefresh:false,ensureFresh:async()=>{}},fetchImpl:async()=>{throw Error('network forbidden');}});
 await new Promise(r=>app.listen(0,'127.0.0.1',r));const root=`http://127.0.0.1:${app.address().port}`;
 t.after(async()=>{await new Promise(r=>app.close(r));await assert.rejects(fetch(root));db.close();});
 async function req(path,user=1,method='GET',body,headers={}){
  const res=await fetch(root+path,{method,headers:{'Content-Type':'application/json','X-Gimyo':'1',...(cookies[user]?{Cookie:cookies[user]}:{}),...headers},body:body===undefined?undefined:JSON.stringify(body)});
  const text=await res.text();return {status:res.status,data:text?JSON.parse(text):null};
 }
 return {db,app,req,ids,now,advance:ms=>time+=ms};
}
module.exports={setup};
