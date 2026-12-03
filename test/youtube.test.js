const test = require('node:test');
const assert = require('node:assert');
const { fetchVideo, AppError } = require('../src/youtube');

const json = (status, body) => async () => ({ status, ok: status < 400, json: async () => body });
const err = (status, reason) => json(status, { error: { errors: [{ reason }] } });
const video = { items: [{ snippet: { title: 'T' }, contentDetails: { duration: 'PT1H2M3S' }, statistics: { commentCount: '5' } }] };
const thread = (t, l) => ({ snippet: { topLevelComment: { snippet: { textOriginal: t, likeCount: l } } } });

async function kind(fetchImpl, opts = {}) {
  try { await fetchVideo('abc123XYZ_-', 'TESTKEY123', { fetchImpl, ...opts }); } catch (e) {
    assert.ok(e instanceof AppError, String(e));
    assert.ok(!e.message.includes('TESTKEY123'));
    return e.kind;
  }
  assert.fail('no throw');
}

test('happy path: pages concatenated, duration parsed', async () => {
  const calls = [];
  const f = async (url) => {
    calls.push(String(url));
    if (url.includes('/videos')) return { status: 200, ok: true, json: async () => video };
    const second = url.includes('pageToken=P2');
    return { status: 200, ok: true, json: async () => second
      ? { items: [thread('c', 3)] } : { items: [thread('a', 1), thread('b', 2)], nextPageToken: 'P2' } };
  };
  const r = await fetchVideo('abc123XYZ_-', 'K', { fetchImpl: f });
  assert.strictEqual(r.durationSec, 3723);
  assert.strictEqual(r.title, 'T');
  assert.strictEqual(r.commentCount, 5);
  assert.deepStrictEqual(r.comments.map((c) => c.text), ['a', 'b', 'c']);
  assert.strictEqual(r.comments[1].likes, 2);
});
test('stops at maxComments', async () => {
  const f = async (url) => url.includes('/videos')
    ? { status: 200, ok: true, json: async () => video }
    : { status: 200, ok: true, json: async () => ({ items: [thread('a', 1), thread('b', 2)], nextPageToken: 'X' }) };
  const r = await fetchVideo('abc123XYZ_-', 'K', { fetchImpl: f, maxComments: 3 });
  assert.strictEqual(r.comments.length, 3);
});
test('offline', async () => assert.strictEqual(await kind(async () => { throw new TypeError('fetch failed'); }), 'offline'));
test('timeout', async () => assert.strictEqual(await kind(
  (url, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(signal.reason))), { timeoutMs: 10 }), 'timeout'));
test('quota', async () => assert.strictEqual(await kind(err(403, 'quotaExceeded')), 'quota'));
test('auth: keyInvalid 400', async () => assert.strictEqual(await kind(err(400, 'keyInvalid')), 'auth'));
test('auth: other 403', async () => assert.strictEqual(await kind(err(403, 'forbidden')), 'auth'));
test('rate_limit', async () => assert.strictEqual(await kind(err(429, 'rateLimitExceeded')), 'rate_limit'));
test('not_found', async () => assert.strictEqual(await kind(json(200, { items: [] })), 'not_found'));
test('schema', async () => assert.strictEqual(await kind(json(200, { items: [{ snippet: {} }] })), 'schema'));
test('comments_disabled', async () => {
  const f = async (url) => url.includes('/videos')
    ? { status: 200, ok: true, json: async () => video }
    : err(403, 'commentsDisabled')();
  assert.strictEqual(await kind(f), 'comments_disabled');
});

const okVideo = async (url, then) => String(url).includes('/videos') ? { status: 200, ok: true, json: async () => video } : then(url);
test('textDisplay fallback when textOriginal missing', async () => {
  const f = (url) => okVideo(url, async () => ({ status: 200, ok: true, json: async () => ({ items: [{ snippet: { topLevelComment: { snippet: { textDisplay: '0:25 ㅋㅋ', likeCount: 3 } } } }] }) }));
  const r = await fetchVideo('abc123XYZ_-', 'K', { fetchImpl: f });
  assert.deepStrictEqual(r.comments, [{ text: '0:25 ㅋㅋ', likes: 3 }]);
});
test('repeating empty page with nextPageToken terminates', async () => {
  let n = 0;
  const f = (url) => okVideo(url, async () => { n++; if (n > 50) throw new Error('runaway'); return { status: 200, ok: true, json: async () => ({ items: [], nextPageToken: 'P2' }) }; });
  const r = await fetchVideo('abc123XYZ_-', 'K', { fetchImpl: f });
  assert.deepStrictEqual(r.comments, []);
  assert.ok(n <= 21);
});
test('same token repeated with items terminates', async () => {
  let n = 0;
  const f = (url) => okVideo(url, async () => { n++; if (n > 50) throw new Error('runaway'); return { status: 200, ok: true, json: async () => ({ items: [thread('a', 1)], nextPageToken: 'SAME' }) }; });
  await fetchVideo('abc123XYZ_-', 'K', { fetchImpl: f, maxComments: 1000 });
  assert.ok(n <= 21);
});
test('timeout while reading error body stays timeout', async () => {
  const f = async (url, { signal }) => ({ status: 403, ok: false, json: () => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('aborted')))) });
  assert.strictEqual(await kind(f, { timeoutMs: 10 }), 'timeout');
});
test('bad commentCount / empty duration -> schema', async () => {
  const mk = (stats, dur) => async (url) => ({ status: 200, ok: true, json: async () => String(url).includes('/videos') ? { items: [{ snippet: { title: 'T' }, contentDetails: { duration: dur }, statistics: stats }] } : { items: [] } });
  assert.strictEqual(await kind(mk({ commentCount: 'abc' }, 'PT1M')), 'schema');
  assert.strictEqual(await kind(mk({ commentCount: '1' }, 'PT')), 'schema');
});
