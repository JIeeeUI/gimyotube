const test = require('node:test');
const assert = require('node:assert');
const { explainMoments } = require('../src/ai');

const ms = [{ start: 10, comments: ['ㅋㅋ'] }, { start: 60, comments: ['굿'] }];
const reply = (text) => async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }) });

test('no key -> nulls, no call', async () => {
  const f = async () => assert.fail('called');
  assert.deepStrictEqual(await explainMoments(ms, undefined, f), [null, null]);
});
test('failures never throw', async () => {
  for (const f of [
    async () => ({ ok: false, status: 429, json: async () => ({}) }),
    async () => { throw new TypeError('fetch failed'); },
    reply('not json'),
    reply('["only one"]'),
    reply('[1, 2]'),
  ]) assert.deepStrictEqual(await explainMoments(ms, 'TESTKEY123', f), [null, null]);
});
test('success -> strings; key sent in header only', async () => {
  let seen;
  const f = async (url, init) => { seen = { url: String(url), init }; return reply('["웃김","감동"]')(); };
  assert.deepStrictEqual(await explainMoments(ms, 'TESTKEY123', f), ['웃김', '감동']);
  assert.ok(!seen.url.includes('TESTKEY123'));
  assert.strictEqual(seen.init.headers['x-goog-api-key'], 'TESTKEY123');
});
test('empty input', async () => assert.deepStrictEqual(await explainMoments([], 'K', async () => assert.fail()), []));
