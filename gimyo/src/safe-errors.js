const {readdirSync}=require('node:fs');
const {join}=require('node:path');
const files=new Set(['server.js',...['src','test','test-support'].flatMap(dir=>readdirSync(join(__dirname,'..',dir)).filter(name=>name.endsWith('.js')))]);
const codes=new Set(['SQLITE_BUSY','SQLITE_LOCKED','ERR_SQLITE_ERROR','EACCES','EPERM','ENOENT','EADDRINUSE','ENOSPC','ECONNRESET','ETIMEDOUT']);
const names=new Set(['Error','TypeError','RangeError','SyntaxError','ReferenceError','AggregateError']);
// Free-form messages can contain arbitrary short tokens: redact them entirely.
// Keep only known error classes/codes and project stack locations, never paths,
// request bodies/headers, function names, URLs, or arbitrary error properties.
function formatError(error) {
 const lines=[],seen=new Set();let current=error;
 for(let depth=0;current&&depth<5&&!seen.has(current);depth++){
  seen.add(current);
  lines.push(`${depth?'cause: ':''}${names.has(current.name)?current.name:'Error'}${codes.has(current.code)?' ['+current.code+']':''}: [메시지 숨김]`);
  for(const line of String(current.stack||'').split('\n').slice(1)){
   const match=line.match(/[\\/]([A-Za-z0-9_.-]+\.js):(\d+):(\d+)\)?$/);
   if(match&&files.has(match[1]))lines.push(`    at ${match[1]}:${match[2]}:${match[3]}`);
  }
  current=current.cause;
 }
 return lines.join('\n')||'Error: [메시지 숨김]';
}
function logError(error){console.error(formatError(error));}
module.exports={formatError,logError};
