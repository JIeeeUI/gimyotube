const fs=require('node:fs');const path=require('node:path');
const {DatabaseSync,backup}=require('node:sqlite');
const {openDb}=require('../src/db');const {runPipeline,loadRules}=require('../src/tag-pipeline');
async function retag(file,{apply=false}={}){
 const target=fs.realpathSync(file);
 const forbidden=path.resolve(__dirname,'../../data/gimyo.db');
 if(target.toLowerCase()===forbidden.toLowerCase())throw new Error('사용자 실제 DB에는 이 스크립트를 실행할 수 없습니다.');
 const source=new DatabaseSync(target,{readOnly:true});let rows,backupPath;
 try{
  rows=source.prepare('SELECT id,title,channel_name,tags,duration_sec AS durationSec FROM videos').all();
  if(apply){backupPath=target+'.bak-'+new Date().toISOString().replace(/[:.]/g,'-');await backup(source,backupPath);}
 }finally{source.close();}
 const results=rows.map(row=>{let tags;try{tags=JSON.parse(row.tags);}catch{tags=[];}return {id:row.id,...runPipeline({...row,tags})};});
 if(apply){const db=openDb(target);try{
  db.exec('BEGIN IMMEDIATE');const update=db.prepare('UPDATE videos SET standard_tags=?,hard_only=?,pipeline_hidden=?,rules_version=? WHERE id=?');
  for(const r of results)update.run(JSON.stringify(r.tags),Number(r.hardOnly),Number(r.hidden||r.excluded),loadRules().meta.version,r.id);
  db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}finally{db.close();}}
 return {apply,total:results.length,updated:apply?results.length:0,excluded:results.filter(r=>r.excluded).length,hidden:results.filter(r=>r.hidden).length,hardOnly:results.filter(r=>r.hardOnly).length,emptyTags:results.filter(r=>!r.tags.length).length,...(backupPath?{backup:backupPath}:{})};
}
if(require.main===module){const args=process.argv.slice(2),index=args.indexOf('--db');
 if(index<0||!args[index+1]||args.some((arg,i)=>i!==index+1&&!['--db','--apply'].includes(arg))) {console.error('사용법: retag.js --db <경로> [--apply]');process.exitCode=1;}
 else retag(args[index+1],{apply:args.includes('--apply')}).then(r=>console.log(JSON.stringify(r))).catch(()=>{console.error('복사 DB의 재태깅을 완료하지 못했습니다.');process.exitCode=1;});
}
module.exports={retag};
