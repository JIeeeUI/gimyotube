const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createApp } = require('../server');
const { createRouter } = require('../src/http');
const { loadConfig } = require('../src/config');

let app, port, dir;
test('S5 authentication precedes malformed protected request bodies',async()=>{
  for(const path of ['/api/admin/refresh','/admin.html','/admin.js','/api/me/channels','/api/comments','/api/comments/1/report','/api/picks']) {
    const r=await request(path,{method:'POST',headers:{'X-Gimyo':'1','Content-Type':'application/json'},body:'{'});
    assert.equal(r.status,401,path);
  }
  const r=await request('/api/me',{method:'DELETE',headers:{'X-Gimyo':'1','Content-Type':'application/json','Content-Length':1},body:'{'});
  assert.equal(r.status,401);
});
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'gimyo-http-'));
  mkdirSync(join(dir, 'web'));
  writeFileSync(join(dir, 'outside.txt'), 'private');
  writeFileSync(join(dir, 'web', 'index.html'), '<p>test</p>');
  const router = createRouter();
  router.add('POST', '/api/echo/:id', async ctx => ctx.json(200, { params: ctx.params, query: ctx.query.get('q'), body: ctx.body, user: ctx.user, remoteAddress: ctx.remoteAddress }));
  router.add('GET', '/api/fail', async () => { throw new Error('private internal details'); });
  router.add('DELETE', '/api/empty', async ctx => ctx.noContent());
  app = createApp({ ...loadConfig({ DB_PATH: ':memory:', PORT: '0' }), webDir: join(dir, 'web') }, { router });
  await new Promise((resolve, reject) => { app.once('error', reject); app.listen(0, '127.0.0.1', resolve); });
  port = app.address().port;
});
after(async () => {
  if (app) await new Promise((resolve, reject) => app.close(err => err ? reject(err) : resolve()));
  if (dir) rmSync(dir, { recursive: true, force: true });
});
function request(path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path, method, headers }, res => {
      const chunks = []; res.on('data', c => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject); req.end(body);
  });
}
function error(result, status, code) {
  assert.equal(result.status, status);
  const data = JSON.parse(result.text);
  assert.equal(data.error.code, code); assert.match(data.error.message, /[가-힣]/);
}
const jsonHeaders = { 'X-Gimyo': '1', 'Content-Type': 'application/json' };
test('external and misleading hosts are denied', async () => {
  for (const host of ['evil.com', 'localhost.evil.com', 'localhost@evil.com', '127.0.0.1.evil.com']) error(await request('/', { headers: { Host: host } }), 403, 'bad_host');
});
test('every mutating method requires X-Gimyo', async () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) error(await request('/api/echo/id', { method }), 403, 'csrf');
});
test('foreign, null and different-port Origins fail CSRF', async () => {
  for (const Origin of ['https://evil.com', 'null', 'http://127.0.0.1:1']) error(await request('/api/echo/id', { method: 'POST', headers: { ...jsonHeaders, Origin }, body: '{}' }), 403, 'csrf');
});
test('valid local request exposes decoded params, query and JSON body', async () => {
  const r = await request('/api/echo/a%20b?q=hello', { method: 'POST', headers: { ...jsonHeaders, Origin: `http://127.0.0.1:${port}` }, body: '{"ok":true}' });
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(r.text), { params: { id: 'a b' }, query: 'hello', body: { ok: true }, user: null, remoteAddress: '127.0.0.1' });
});
test('17KB body rejected for both declared and chunked transfer', async () => {
  const body = JSON.stringify('x'.repeat(17 * 1024));
  for (const extra of [{ 'Content-Length': Buffer.byteLength(body) }, { 'Transfer-Encoding': 'chunked' }]) error(await request('/api/echo/id', { method: 'POST', headers: { ...jsonHeaders, ...extra }, body }), 413, 'too_large');
});
test('exactly 16KB JSON body is accepted', async () => {
  assert.equal((await request('/api/echo/id', { method: 'POST', headers: jsonHeaders, body: JSON.stringify('x'.repeat(16382)) })).status, 200);
});
for (const chunked of [true, false]) {
  test((chunked ? 'chunked' : 'declared') + ' oversized upload gets a complete 413 and prompt socket close', {timeout:5000}, async t => {
    const closed = Promise.withResolvers();
    let socket, atFinish, finishedAt;
    app.prependOnceListener('request', (req, res) => {
      socket = req.socket;
      res.once('finish', () => {
        atFinish = socket.bytesRead;
        finishedAt = performance.now();
      });
      socket.once('close', () => closed.resolve(performance.now()));
    });
    const agent = new http.Agent({keepAlive:true});
    const headers = chunked ? {'Transfer-Encoding':'chunked'} : {'Content-Length':'20000'};
    const req = http.request({hostname:'127.0.0.1', port, method:'POST', path:'/api/echo/id',
      headers:{...jsonHeaders,...headers}, agent});
    let interval, deadline;
    t.after(() => {
      clearInterval(interval);
      clearTimeout(deadline);
      req.destroy();
      agent.destroy();
      socket?.destroy();
    });
    const response = new Promise((resolve,reject) => {
      req.on('error',reject);
      req.on('response',res => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data',part => { text += part; });
        res.on('error',reject);
        res.on('end',() => resolve({status:res.statusCode,headers:res.headers,text}));
      });
    });
    const block = Buffer.alloc(64 * 1024, 32);
    if (chunked) {
      req.write(block);
      req.write(block);
    } else {
      req.end(Buffer.alloc(20000,32));
    }
    const result = await response;
    error(result,413,'too_large');
    if (chunked) {
      // Continue the unfinished upload after receiving the 413. Starting the
      // timer earlier can race the client's response parser on Windows.
      let sent = 2;
      interval = setInterval(() => {
        if (req.destroyed || sent >= 32) return clearInterval(interval);
        if (!req.writableNeedDrain) { req.write(block); sent++; }
      }, 5);
    }
    const end = await Promise.race([closed.promise,new Promise(resolve => {
      deadline = setTimeout(() => resolve(Infinity),1000);
    })]);
    const extra = socket.bytesRead - atFinish;
    t.diagnostic((chunked ? 'chunked' : 'declared') + ' bytes after 413: ' + extra + ', close ms: ' + (end - finishedAt));
    assert.equal(result.headers.connection,'close');
    assert.ok(end - finishedAt < 1000);
    assert.ok(extra >= 0 && extra < 1024 * 1024);
  });
}
test('malformed JSON and unsupported content type are safe client errors', async () => {
  error(await request('/api/echo/id', { method: 'POST', headers: jsonHeaders, body: '{' }), 400, 'bad_json');
  error(await request('/api/echo/id', { method: 'POST', headers: { 'X-Gimyo': '1', 'Content-Type': 'text/plain' }, body: '{}' }), 415, 'bad_content_type');
});
test('unknown routes and exceptions produce JSON without internal details', async () => {
  error(await request('/api/missing'), 404, 'not_found');
  const r = await request('/api/fail'); error(r, 500, 'internal'); assert.ok(!r.text.includes('private'));
});
test('static and error responses include security and no-store headers', async () => {
  for (const path of ['/', '/api/missing']) {
    const r = await request(path);
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.match(r.headers['content-security-policy'], /default-src 'self'/);
    assert.match(r.headers['content-security-policy'], /frame-src https:\/\/www.youtube.com https:\/\/accounts.google.com/);
    assert.equal(r.headers['referrer-policy'], 'strict-origin-when-cross-origin');
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
  }
  const r = await request('/'); assert.equal(r.status, 200); assert.equal(r.text, '<p>test</p>');
});
test('raw and encoded traversal and dotfiles cannot escape static root', async () => {
  for (const path of ['/../outside.txt', '/%2e%2e/outside.txt', '/..%5coutside.txt', '/%2e%2e%2foutside.txt', '/.env', '/C:/outside.txt']) error(await request(path), 404, 'not_found');
});
test('noContent sends an empty 204 with no-store', async () => {
  const r = await request('/api/empty', { method: 'DELETE', headers: { 'X-Gimyo': '1' } });
  assert.equal(r.status, 204); assert.equal(r.text, ''); assert.equal(r.headers['cache-control'], 'no-store');
});
