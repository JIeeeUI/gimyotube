const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer, ERRORS } = require('../server');
const { createStore } = require('../src/store');

const URL_OK = 'https://youtu.be/abc123XYZ_-';
const video = { items: [{ snippet: { title: 'T' }, contentDetails: { duration: 'PT2M' }, statistics: { commentCount: '3' } }] };
const th = (t, l) => ({ snippet: { topLevelComment: { snippet: { textOriginal: t, likeCount: l } } } });
const okFetch = async (url) => ({
  status: 200, ok: true,
  json: async () => String(url).includes('/videos') ? video : { items: [th('0:25 ㅋㅋㅋ', 5), th('1:10', 0), th('아무 말', 9)] },
});
const failFetch = (status, reason) => async () => ({ status, ok: false, json: async () => ({ error: { errors: [{ reason }] } }) });

async function start(fetchImpl, extra = {}) {
  const store = createStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sv-')), 's.json'));
  const mk = (f) => new Promise((r) => { const s = createServer({ youtubeKey: 'TESTKEY123', store, fetchImpl: f, ...extra }); s.listen(0, () => r(s)); });
  const servers = [];
  const get = async (f, q) => {
    const s = await mk(f); servers.push(s);
    const res = await fetch(`http://127.0.0.1:${s.address().port}${q}`);
    return { status: res.status, text: await res.text() };
  };
  return { get, close: () => servers.forEach((s) => s.close()) };
}
const api = (u) => `/api/analyze?url=${encodeURIComponent(u)}`;

test('(a)(b)(e)(f) ok, then quota error returns stale last; no key leaks; why null w/o gemini', async () => {
  const { get, close } = await start();
  const a = await get(okFetch, api(URL_OK));
  const ja = JSON.parse(a.text);
  assert.strictEqual(ja.status, 'ok');
  assert.strictEqual(ja.stale, false);
  assert.ok(ja.moments.length >= 2);
  assert.ok(ja.moments.every((m) => m.why === null));
  assert.ok(ja.clips.length >= 1);
  assert.strictEqual(ja.moments[0].count, 1);
  assert.strictEqual(ja.moments[0].sample, '0:25 ㅋㅋㅋ');
  assert.ok(ja.clips.every((c) => c.count >= 1 && typeof c.sample === 'string'));
  assert.ok(!a.text.includes('TESTKEY123'));
  const b = await get(failFetch(403, 'quotaExceeded'), api(URL_OK));
  const jb = JSON.parse(b.text);
  assert.strictEqual(jb.status, 'error');
  assert.strictEqual(jb.error.kind, 'quota');
  assert.strictEqual(jb.last.stale, true);
  assert.deepStrictEqual(jb.last.moments, ja.moments);
  assert.ok(!b.text.includes('TESTKEY123'));
  close();
});
test('(c) distinct message/action for each error kind', () => {
  const kinds = ['timeout', 'quota', 'auth', 'rate_limit', 'offline', 'schema', 'comments_disabled', 'not_found'];
  assert.deepStrictEqual(Object.keys(ERRORS).sort(), [...kinds].sort());
  assert.strictEqual(new Set(kinds.map((k) => ERRORS[k].message)).size, kinds.length);
  assert.strictEqual(new Set(kinds.map((k) => ERRORS[k].action)).size, kinds.length);
});
test('(d) non-youtube link -> 400; missing last is null', async () => {
  const { get, close } = await start();
  assert.strictEqual((await get(okFetch, api('https://example.com/watch?v=abc123XYZ_-'))).status, 400);
  const r = JSON.parse((await get(failFetch(429, 'x'), api(URL_OK))).text);
  assert.strictEqual(r.error.kind, 'rate_limit');
  assert.strictEqual(r.last, null);
  close();
});
test('zero timestamp comments -> empty moments with notice', async () => {
  const { get, close } = await start();
  const f = async (url) => ({ status: 200, ok: true, json: async () => String(url).includes('/videos') ? video : { items: [th('ㅋㅋ', 1)] } });
  const j = JSON.parse((await get(f, api(URL_OK))).text);
  assert.strictEqual(j.status, 'ok');
  assert.deepStrictEqual(j.moments, []);
  assert.ok(j.notice);
  close();
});
test('gemini why is filled when key given, ranking unchanged', async () => {
  const f = async (url, init) => String(url).includes('generativelanguage')
    ? { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '["a","b"]' }] } }] }) }
    : okFetch(url, init);
  const { get, close } = await start(f, { geminiKey: 'GKEY' });
  const j = JSON.parse((await get(f, api(URL_OK))).text);
  assert.deepStrictEqual(j.moments.map((m) => m.why), ['a', 'b']);
  assert.ok(!JSON.stringify(j).includes('GKEY'));
  close();
});
test('static: index served, path traversal blocked', async () => {
  const { get, close } = await start();
  const index = await get(okFetch, '/');
  assert.strictEqual(index.status, 200);
  assert.ok(index.text.startsWith('<!doctype html>'), 'index must be raw HTML, not a JSON-encoded Buffer');
  assert.ok((await get(okFetch, '/app.js')).text.startsWith('// All dynamic text'), 'app.js must be served as raw JS');
  assert.strictEqual((await get(okFetch, '/..%2Fpackage.json')).status, 404);
  assert.strictEqual((await get(okFetch, '/../package.json')).status, 404);
  close();
});
