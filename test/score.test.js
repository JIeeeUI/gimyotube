const test = require('node:test');
const assert = require('node:assert');
const { scoreSegments, topMoments, clipCandidates } = require('../src/score');

const seg = (segs, start) => segs.find((s) => s.start === start);

test('(a) liked comments raise their segment above a lone one', () => {
  const segs = scoreSegments([
    { text: '0:25', likes: 0 }, { text: '0:25', likes: 3 }, { text: '1:00', likes: 0 },
  ], 90);
  assert.ok(seg(segs, 20).score > seg(segs, 60).score);
});
test('(b) reaction pattern adds exactly 0.5', () => {
  const a = scoreSegments([{ text: 'ㅋㅋㅋ 0:25', likes: 0 }], 90);
  const b = scoreSegments([{ text: '0:25', likes: 0 }], 90);
  assert.ok(Math.abs(seg(a, 20).score - seg(b, 20).score - 0.5) < 1e-9);
});
test('(c) deterministic', () => {
  const c = [{ text: '0:25 ㅋㅋ', likes: 2 }, { text: '0:45', likes: 2 }, { text: '1:05', likes: 2 }];
  assert.deepStrictEqual(topMoments(scoreSegments(c, 90), 5), topMoments(scoreSegments(c, 90), 5));
});
test('(d) no timestamps -> empty', () => {
  assert.deepStrictEqual(topMoments(scoreSegments([{ text: 'ㅋㅋㅋ 재밌다', likes: 5 }], 90), 5), []);
});
test('ties break by start ascending', () => {
  const top = topMoments(scoreSegments([{ text: '0:55', likes: 0 }, { text: '0:15', likes: 0 }], 90), 5);
  assert.deepStrictEqual(top.map((s) => s.start), [10, 50]);
});
test('(e) clips are 30s, non-overlapping, within video', () => {
  const c = [{ text: '0:25', likes: 9 }, { text: '0:35', likes: 8 }, { text: '4:00', likes: 1 }];
  const clips = clipCandidates(scoreSegments(c, 600), 600, 2);
  assert.strictEqual(clips.length, 2);
  for (const k of clips) { assert.strictEqual(k.end - k.start, 30); assert.ok(k.end <= 600 && k.start >= 0); }
  assert.ok(clips[0].end <= clips[1].start || clips[1].end <= clips[0].start);
});
test('(e) short video clamps window', () => {
  const clips = clipCandidates(scoreSegments([{ text: '0:05', likes: 0 }], 20), 20, 1);
  assert.deepStrictEqual(clips.map(({ start, end }) => ({ start, end })), [{ start: 0, end: 20 }]);
});
