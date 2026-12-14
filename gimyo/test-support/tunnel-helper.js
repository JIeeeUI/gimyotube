const http=require('node:http');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {loadConfig}=require('../src/config');
const {createApp}=require('../server');
async function setup(t,env={},configOverrides={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gimyo-tunnel-'));
 for(const name of ['index.html','admin.html','admin.js'])fs.writeFileSync(path.join(dir,name),'test content');
 const config={...loadConfig({DB_PATH:':memory:',PORT:'0',FIXTURE:'1',DEV_LOGIN:'1',...env}),...configOverrides,webDir:dir};
 const app=createApp(config,{fetchImpl:async()=>{throw Error('network forbidden');}});
 await new Promise(r=>app.listen(0,'127.0.0.1',r));const port=app.address().port;
 function req(url,headers={},method='GET',body){return new Promise((resolve,reject)=>{
  const request=http.request({host:'127.0.0.1',port,path:url,method,headers:{'Content-Type':'application/json',...headers}},res=>{
   let text='';res.setEncoding('utf8');res.on('data',s=>text+=s);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text,data:res.headers['content-type']?.includes('application/json')?JSON.parse(text):null}));
  });request.on('error',reject);request.end(body===undefined?undefined:JSON.stringify(body));
 });}
 t.after(async()=>{await new Promise(r=>app.close(r));await assert.rejects(req('/'));fs.rmSync(dir,{recursive:true,force:true});});
 return {app,req,config};
}
module.exports={setup};
