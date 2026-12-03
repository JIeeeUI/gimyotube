const test = require('node:test');
const assert = require('node:assert');
const { extractVideoId, parseTimestamps } = require('../src/parse');

test('extractVideoId accepts supported link forms', () => {
  for (const u of [
    'https://youtu.be/abc123XYZ_-?t=5',
    'https://www.youtube.com/watch?v=abc123XYZ_-&list=x',
    'https://www.youtube.com/shorts/abc123XYZ_-',
    'https://m.youtube.com/live/abc123XYZ_-',
  ]) assert.strictEqual(extractVideoId(u), 'abc123XYZ_-');
});
test('extractVideoId rejects others', () => {
  assert.strictEqual(extractVideoId('https://example.com/watch?v=abc123XYZ_-'), null);
  assert.strictEqual(extractVideoId(''), null);
  assert.strictEqual(extractVideoId('not a url'), null);
});
test('parseTimestamps', () => {
  assert.deepStrictEqual(parseTimestamps('3:42 ㅋㅋ 그리고 1:05:10', 4000), [222, 3910]);
  assert.deepStrictEqual(parseTimestamps('1:75 와 99:99', 4000), []);
  assert.deepStrictEqual(parseTimestamps('2:00', 100), []);
});
test('minutes >= 60 are rejected even without an hour field', () => {
  assert.deepStrictEqual(parseTimestamps('99:30', 6000), []);
});
