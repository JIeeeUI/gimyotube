const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { kstDate, createStore } = require('../src/store');

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'st-')), 'sub', 'store.json');
const res = (n) => ({ video: { commentCount: n }, moments: [{ score: n * 1.5 }] });

test('kstDate differs from UTC date near midnight', () => {
  assert.strictEqual(kstDate(new Date('2026-11-23T15:30:00Z')), '2026-11-24');
});
test('same day overwrites, next day appends, persists across reopen', () => {
  const f = tmp();
  const s = createStore(f);
  assert.strictEqual(s.getGood('v'), null);
  for (const n of [1, 2, 3]) s.saveGood('v', res(n), new Date('2026-11-23T01:00:00Z'));
  assert.deepStrictEqual(s.dailyRows('v'), [{ date: '2026-11-23', topScore: 4.5, commentCount: 3 }]);
  s.saveGood('v', res(4), new Date('2026-11-24T01:00:00Z'));
  const s2 = createStore(f);
  assert.strictEqual(s2.dailyRows('v').length, 2);
  assert.strictEqual(s2.getGood('v').result.video.commentCount, 4);
  assert.ok(s2.getGood('v').savedAt);
});
test('corrupt file -> empty state', () => {
  const f = tmp();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, '{broken');
  const s = createStore(f);
  assert.strictEqual(s.getGood('v'), null);
  s.saveGood('v', res(1), new Date());
  assert.ok(s.getGood('v'));
});
test('prototype-named videoId is safe', () => {
  const s = createStore(tmp());
  assert.deepStrictEqual(s.dailyRows('constructor'), []);
  assert.strictEqual(s.getGood('constructor'), null);
  s.saveGood('constructor', res(1), new Date());
  assert.strictEqual(s.dailyRows('constructor').length, 1);
  assert.strictEqual(s.getGood('__proto__'), null);
});
test('failed write keeps the previous file intact', () => {
  const f = tmp();
  const s = createStore(f);
  s.saveGood('v', res(1), new Date('2026-11-23T01:00:00Z'));
  const before = fs.readFileSync(f, 'utf8');
  const orig = fs.writeFileSync;
  fs.writeFileSync = (p, d, ...r) => { orig(p, String(d).slice(0, 5), ...r); throw new Error('disk full'); };
  try { assert.throws(() => s.saveGood('v', res(2), new Date('2026-11-24T01:00:00Z'))); } finally { fs.writeFileSync = orig; }
  assert.strictEqual(fs.readFileSync(f, 'utf8'), before);
});
test('structurally invalid file (good:null) -> empty state', () => {
  const f = tmp();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, '{"good":null,"daily":{}}');
  assert.strictEqual(createStore(f).getGood('v'), null);
});
