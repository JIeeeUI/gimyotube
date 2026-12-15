const {test}=require('node:test');const assert=require('node:assert/strict');
test('T5 startup failure logs a sanitized stack without opening a database or listener',()=>{
 const {spawnSync}=require('node:child_process');const {join}=require('node:path');
 const result=spawnSync(process.execPath,[join(__dirname,'../server.js')],{env:{PORT:'invalid-secret',DB_PATH:':memory:'},encoding:'utf8'});
 assert.equal(result.status,1);assert.match(result.stderr,/config.js:\d+:\d+/);assert.match(result.stderr,/server.js:\d+:\d+/);assert.ok(!result.stderr.includes('invalid-secret'));
});
test('T5 error diagnostics retain safe cause codes and stack locations, discard arbitrary secret text',()=>{
 const {formatError}=require('../src/safe-errors');
 const secret=['owner@example.test','short-token','API-KEY-private','cookie-private','Bearer private-auth'];
 const cause=Object.assign(new Error(secret.join(' ')),{code:'SQLITE_BUSY'});
 const error=new Error(secret.join(' '),{cause});error.stack+= '\n    at '+secret.join(' ')+' (https://private.test/?key=API-KEY-private:1:2)';
 const text=formatError(error);assert.match(text,/SQLITE_BUSY/);assert.match(text,/safe-errors.test.js:\d+:\d+/);assert.match(text,/cause/);
 for(const value of secret)assert.ok(!text.includes(value));assert.ok(!text.includes('https://'));
});
test('T5 HTTP internal failures emit redacted stderr without changing the client error',async t=>{
 const {setup}=require('../test-support/user-video-helper');const f=await setup(t);let logged='';
 t.mock.method(console,'error',text=>logged+=text);
 f.app.router.add('GET','/api/crash',()=>{throw new Error('test@test.test Cookie=raw Authorization=secret key=private-token');});
 const r=await f.req('/api/crash');assert.equal(r.status,500);assert.equal(r.data.error.code,'internal');
 assert.match(logged,/Error/);assert.match(logged,/safe-errors.test.js/);assert.ok(!/test@test|raw|secret|private-token/.test(logged));
});
test('T13-3 project file list skips folders that cannot be read (deploy without test folders)',()=>{
 const {listProjectFiles}=require('../src/safe-errors');
 const read=dir=>{if(dir.endsWith('src'))return ['a.js','b.txt'];throw Object.assign(new Error('missing'),{code:'ENOENT'});};
 assert.deepEqual([...listProjectFiles(read)].sort(),['a.js','server.js']);
 assert.deepEqual([...listProjectFiles(()=>{throw new Error('all gone');})],['server.js']);
});
