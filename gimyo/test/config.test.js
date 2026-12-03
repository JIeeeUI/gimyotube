const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig } = require('../src/config');
test('P3 FEATURED_TAGS is ignored; chips come only from rules',()=>{assert.deepEqual(loadConfig({FEATURED_TAGS:'custom'}),loadConfig({}));});

test('admin emails normalize case, whitespace and empty entries', () => {
  assert.deepEqual(loadConfig({ ADMIN_EMAILS: ' A@x.com, ,b@x.com' }).adminEmails, ['a@x.com', 'b@x.com']);
  assert.deepEqual(loadConfig({}).adminEmails, []);
});
test('dev login requires the exact opt-in value', () => {
  for (const value of [undefined, '', '0', 'true', ' 1']) {
    assert.equal(loadConfig({ DEV_LOGIN: value }).devLogin, false);
  }
  assert.equal(loadConfig({ DEV_LOGIN: '1' }).devLogin, true);
});
test('defaults are local and fixture mode needs no credentials', () => {
  const c = loadConfig({});
  assert.equal(c.host, '127.0.0.1');
  assert.equal(c.port, 3000);
  assert.equal(c.youtubeKey, null);
  assert.equal(c.googleClientId, null);
  assert.equal(c.fixture, true);
  assert.deepEqual(c.defaultChannels, require('../default-channels').map(c=>c.input));
  assert.match(c.dbPath.replaceAll('\\', '/'), /data\/gimyo.db$/);
  assert.match(c.webDir.replaceAll('\\', '/'), /gimyo-web$/);
});
test('environment overrides are injected without reading files', () => {
  const c = loadConfig({ PORT: '0', DB_PATH: ':memory:', YOUTUBE_API_KEY: 'test-only', GOOGLE_CLIENT_ID: 'client', DEFAULT_CHANNELS: ' A, ,B ' });
  assert.equal(c.port, 0);
  assert.equal(c.dbPath, ':memory:');
  assert.equal(c.fixture, false);
  assert.equal(c.googleClientId, 'client');
  assert.deepEqual(c.defaultChannels, ['A', 'B']);
  assert.equal(loadConfig({ YOUTUBE_API_KEY: 'test-only', FIXTURE: '1' }).fixture, true);
});
test('invalid ports are rejected', () => {
  for (const PORT of ['-1', '65536', '3.5', 'abc']) assert.throws(() => loadConfig({ PORT }));
});
