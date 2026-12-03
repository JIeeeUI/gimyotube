// Owns only safe status and retry timing; upstream exceptions are never retained.
function createCollection(collector,{now=Date.now}={}) {
 let pending=null,lastFailure=null,errorKind=null;
 function run(force=false) {
  if(pending)return force ? pending.then(result=>{if(errorKind)throw new (require('./youtube').AppError)(errorKind);return result;}) : pending;
  if(!force && collector.needsRefresh===false)return Promise.resolve();
  if(!force && lastFailure!==null && Number(now())-lastFailure<600000)return Promise.resolve();
  pending=Promise.resolve().then(()=>force?collector.refresh():collector.ensureFresh()).then(result=>{
   lastFailure=result?.incomplete?Number(now()):null;errorKind=result?.incomplete?'internal':null;return result;
  },error=>{lastFailure=Number(now());errorKind=['quota','auth','offline','timeout','schema','channel_not_found'].includes(error?.kind)?error.kind:'internal';if(force)throw error;
  }).finally(()=>{pending=null;});
  return pending;
 }
 return {start:()=>run(),refresh:()=>run(true),idle:()=>pending||Promise.resolve(),get collecting(){return Boolean(pending);},get errorKind(){return errorKind;}};
}
module.exports={createCollection};
