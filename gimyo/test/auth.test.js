const { test } = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync, sign } = require('node:crypto');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const { openDb } = require('../src/db');
const { loadConfig } = require('../src/config');
const { createSessions } = require('../src/session');
const { createAuth } = require('../src/auth');
const { createApp } = require('../server');

const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
const key = { ...pair.publicKey.export({ format: 'jwk' }), kid: 'known', alg: 'RS256', use: 'sig' };
const time = Date.parse('2026-12-01T00:00:00Z');
function token(claims = {}, header = {}) {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const input = `${encode({ alg: 'RS256', kid: 'known', ...header })}.${encode({ sub: 'google-sub', email: 'me@x.com', email_verified: true, aud: 'client', iss: 'https://accounts.google.com', exp: time / 1000 + 60, name: 'private-claim', ...claims })}`;
  return `${input}.${sign('RSA-SHA256', Buffer.from(input), pair.privateKey).toString('base64url')}`;
}
function fixture(t, env = {}, fetchImpl) {
  const db = openDb(':memory:'); t.after(() => db.close());
  const config = loadConfig({ GOOGLE_CLIENT_ID: 'client', DEV_LOGIN: '1', ADMIN_EMAILS: ' Me@X.com', DB_PATH: ':memory:', ...env });
  let calls = 0, current = time;
  const fetcher = fetchImpl || (async url => {
    calls++; assert.equal(url, 'https://www.googleapis.com/oauth2/v3/certs');
    return new Response(JSON.stringify({ keys: [key] }), { headers: { 'Cache-Control': 'public, max-age=60' } });
  });
  const now = () => current;
  const sessions = createSessions(db, { now });
  const auth = createAuth({ config, db, sessions, fetchImpl: fetcher, now });
  return { config, db, sessions, auth, now, calls: () => calls, advance: ms => { current += ms; } };
}
const bad = err => err.status === 401 && err.code === 'bad_token' && !err.message.includes('private');
test('valid Google identities use sub for upsert and expose only public user fields', async t => {
  const { auth, db } = fixture(t);
  const user = await auth.loginGoogle(token());
  assert.deepEqual(user, { id: 1, email: 'me@x.com', isAdmin: true });
  const updated = await auth.loginGoogle(token({ email: 'new@x.com', iss: 'accounts.google.com' }));
  assert.equal(updated.id, user.id); assert.equal(updated.email, 'new@x.com');
  assert.equal(db.prepare('SELECT count(*) AS n FROM users').get().n, 1);
  assert.deepEqual(await auth.verifyGoogleToken(token()), { sub: 'google-sub', email: 'me@x.com' });
});
for (const [name, claims, header] of [
  ['wrong aud', { aud: 'other' }], ['wrong iss', { iss: 'https://evil.test' }],
  ['issuer suffix', { iss: 'https://accounts.google.com/' }], ['expired', { exp: time / 1000 }],
  ['unverified email', { email_verified: false }], ['string verification', { email_verified: 'true' }],
  ['missing subject', { sub: '' }], ['none algorithm', {}, { alg: 'none' }],
  ['HS256 algorithm', {}, { alg: 'HS256' }], ['RS512 algorithm', {}, { alg: 'RS512' }],
]) test(`rejects ${name}`, async t => { const { auth } = fixture(t); await assert.rejects(auth.verifyGoogleToken(token(claims, header)), bad); });
test('rejects a changed final signature character and malformed tokens', async t => {
  const { auth } = fixture(t); const good = token();
  const tampered = good.slice(0, -1) + (good.endsWith('A') ? 'B' : 'A');
  for (const value of [tampered, 'bad.jwt', null, 'a.b.c']) await assert.rejects(auth.verifyGoogleToken(value), bad);
});
test('unknown kid gets exactly one JWKS refresh before rejection', async t => {
  let calls = 0;
  const f = fixture(t, {}, async () => {
    calls++;
    return Response.json({ keys: [key] }, { headers: { 'Cache-Control': 'max-age=600' } });
  });
  await f.auth.verifyGoogleToken(token());
  f.advance(60000);
  const missing = token({ exp: time / 1000 + 180 }, { kid: 'missing' });
  await assert.rejects(f.auth.verifyGoogleToken(missing), bad);
  assert.equal(calls, 2);
  await assert.rejects(f.auth.verifyGoogleToken(missing), bad);
  assert.equal(calls, 2);
});
test('200 distinct unknown kids share the JWKS cooldown', async t => {
  const f = fixture(t);
  const [,payload,signature] = token().split('.');
  for (let i = 0; i < 200; i++) {
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'missing-' + i })).toString('base64url');
    await assert.rejects(f.auth.verifyGoogleToken([header,payload,signature].join('.')), bad);
  }
  t.diagnostic('JWKS requests for 200 tokens: ' + f.calls());
  assert.ok(f.calls() >= 1 && f.calls() <= 2);
});
test('rotated kid is accepted after 60 seconds with a single concurrent refresh', async t => {
  const old = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const oldKey = { ...old.publicKey.export({ format: 'jwk' }), kid: 'old' };
  let calls = 0;
  const f = fixture(t, {}, async () => {
    calls++;
    return Response.json({ keys: [calls === 1 ? oldKey : key] }, { headers: { 'Cache-Control': 'max-age=600' } });
  });
  const signed = token({ exp: time / 1000 + 120 });
  await assert.rejects(f.auth.verifyGoogleToken(signed), bad);
  f.advance(59999);
  await assert.rejects(f.auth.verifyGoogleToken(signed), bad);
  assert.equal(calls, 1);
  f.advance(1);
  const users = await Promise.all(Array.from({length: 8}, () => f.auth.verifyGoogleToken(signed)));
  for (const user of users) assert.equal(user.sub, 'google-sub');
  assert.equal(calls, 2);
});
for (const failure of ['HTTP', 'invalid JSON']) {
  test('JWKS ' + failure + ' failure blocks retries for 60 seconds even without cached keys', async t => {
    let calls = 0;
    const f = fixture(t, {}, async () => {
      if (++calls === 1) return failure === 'HTTP' ? new Response(null,{status:503}) : new Response('{');
      return Response.json({keys:[key]}, {headers:{'Cache-Control':'max-age=600'}});
    });
    const signed = token({exp:time/1000+120});
    await assert.rejects(f.auth.verifyGoogleToken(signed),bad);
    for (const ms of [0, 59999]) {
      f.advance(ms);
      await assert.rejects(f.auth.verifyGoogleToken(signed),bad);
      assert.equal(calls,1);
    }
    f.advance(1);
    assert.equal((await f.auth.verifyGoogleToken(signed)).sub,'google-sub');
    assert.equal(calls,2);
  });
}
test('failed refresh for a new kid preserves unexpired keys and blocks further refreshes', async t => {
  let calls = 0;
  const f = fixture(t, {}, async () => ++calls === 1
    ? Response.json({keys:[key]}, {headers:{'Cache-Control':'max-age=90'}})
    : new Response(null,{status:503}));
  await f.auth.verifyGoogleToken(token());
  f.advance(60000);
  const claims = {exp:time/1000+180};
  for (const kid of ['new','other']) await assert.rejects(f.auth.verifyGoogleToken(token(claims,{kid})),bad);
  assert.equal((await f.auth.verifyGoogleToken(token(claims))).sub,'google-sub');
  f.advance(30000);
  await assert.rejects(f.auth.verifyGoogleToken(token(claims)),bad);
  assert.equal(calls,2);
});
test('JWKS cache obeys max-age', async t => {
  const f = fixture(t);
  await f.auth.verifyGoogleToken(token()); await f.auth.verifyGoogleToken(token()); assert.equal(f.calls(), 1);
  f.advance(60000); await f.auth.verifyGoogleToken(token({ exp: time / 1000 + 120 })); assert.equal(f.calls(), 2);
});
test('JWKS network errors do not expose upstream details', async t => {
  const f = fixture(t, {}, async () => { throw new Error('private upstream token'); });
  await assert.rejects(f.auth.verifyGoogleToken(token()), bad);
});
test('disabled auth methods and empty admin list fail closed', async t => {
  const { auth } = fixture(t, { GOOGLE_CLIENT_ID: '', DEV_LOGIN: '', ADMIN_EMAILS: '' });
  await assert.rejects(auth.loginGoogle(token()), e => e.status === 404 && e.code === 'google_disabled');
  await assert.rejects(async () => auth.loginDev('me@x.com'), e => e.status === 404 && e.code === 'dev_disabled');
  assert.equal(auth.isAdminEmail('me@x.com'), false);
});
async function server(t, env = {}, extra = {}) {
  const f = fixture(t, env);
  const app = createApp(f.config, { ...f, ...extra });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => app.close(err => err ? reject(err) : resolve())));
  const url = `http://127.0.0.1:${app.address().port}`;
  async function request(path, method = 'GET', body, cookie) {
    const r = await fetch(url + path, { method, headers: { 'X-Gimyo': '1', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    return { status: r.status, data: text ? JSON.parse(text) : null, text, cookie: r.headers.get('set-cookie')?.split(';')[0], setCookie: r.headers.get('set-cookie') };
  }
  return { ...f, request };
}
test('S3 Google and dev ordinary logins persist seven days, ADMIN_EMAILS logins do not',async t=>{
  const f=await server(t);
  const dev=await f.request('/api/auth/dev','POST',{email:'ordinary@x.com'});
  const google=await f.request('/api/auth/google','POST',{credential:token({email:'ordinary@x.com'})});
  const admin=await f.request('/api/auth/google','POST',{credential:token()});
  for(const response of [dev,google]){assert.equal(response.status,200);assert.match(response.setCookie,/Max-Age=604800(?:;|$)/);}
  assert.equal(admin.status,200);assert.doesNotMatch(admin.setCookie,/Max-Age=/);
  const logout=await f.request('/api/auth/logout','POST',undefined,google.cookie);
  assert.match(logout.setCookie,/Max-Age=0/);assert.equal((await f.request('/api/me','GET',undefined,google.cookie)).data.user,null);
});
test('HTTP login rotates old session, resolves me and logout revokes cookie', async t => {
  const f = await server(t);
  assert.deepEqual((await f.request('/api/me')).data, { user: null });
  const first = await f.request('/api/auth/dev', 'POST', { email: ' ordinary@x.com ' });
  assert.equal(first.status, 200); assert.equal(first.data.user.isAdmin, false);
  const second = await f.request('/api/auth/google', 'POST', { credential: token() }, first.cookie);
  assert.equal(second.status, 200); assert.notEqual(second.cookie, first.cookie);
  assert.deepEqual((await f.request('/api/me', 'GET', undefined, first.cookie)).data, { user: null });
  assert.deepEqual((await f.request('/api/me', 'GET', undefined, second.cookie)).data, second.data);
  const raw = second.cookie.slice('gimyo_sid='.length);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM sessions WHERE token_hash=?').get(raw).n, 0);
  assert.ok(!second.text.includes(raw)); assert.ok(!second.text.includes('private-claim')); assert.ok(!second.text.includes('google-sub'));
  assert.deepEqual(Object.keys(second.data.user).sort(), ['email', 'id', 'isAdmin']);
  const logout = await f.request('/api/auth/logout', 'POST', undefined, second.cookie);
  assert.equal(logout.status, 204); assert.match(logout.setCookie, /Max-Age=0/);
  assert.deepEqual((await f.request('/api/me', 'GET', undefined, second.cookie)).data, { user: null });
});
test('HTTP disabled methods, bad token and delete validation use contract errors', async t => {
  const f = await server(t, { DEV_LOGIN: '', GOOGLE_CLIENT_ID: '' });
  for (const [path, body, code] of [['/api/auth/dev', { email: 'x@test.test' }, 'dev_disabled'], ['/api/auth/google', { credential: 'sensitive-input' }, 'google_disabled']]) {
    const r = await f.request(path, 'POST', body); assert.equal(r.status, 404); assert.equal(r.data.error.code, code); assert.ok(!r.text.includes('sensitive-input'));
  }
  const r = await f.request('/api/me', 'DELETE', { confirm: true }); assert.equal(r.status, 401); assert.equal(r.data.error.code, 'login_required');
  const enabled = await server(t);
  const badToken = await enabled.request('/api/auth/google', 'POST', { credential: 'sensitive-input' });
  assert.equal(badToken.status, 401); assert.equal(badToken.data.error.code, 'bad_token'); assert.ok(!badToken.text.includes('sensitive-input'));
});
test('account deletion requires confirmation and revokes all sessions', async t => {
  const f = await server(t, { GOOGLE_CLIENT_ID: '' });
  const login = await f.request('/api/auth/dev', 'POST', { email: 'me@x.com' });
  const another = f.sessions.create(login.data.user.id);
  assert.equal((await f.request('/api/me', 'DELETE', { confirm: false }, login.cookie)).status, 400);
  assert.equal((await f.request('/api/me', 'DELETE', { confirm: true }, login.cookie)).status, 204);
  assert.equal(f.sessions.resolve(another), null);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM users').get().n, 0);
  assert.deepEqual((await f.request('/api/me', 'GET', undefined, login.cookie)).data, { user: null });
});
test('account deletion can delegate to Task 5 service', async t => {
  let deleted;
  const f = await server(t, { GOOGLE_CLIENT_ID: '' }, { deleteAccount: async id => { deleted = id; } });
  const login = await f.request('/api/auth/dev', 'POST', { email: 'me@x.com' });
  assert.equal((await f.request('/api/me', 'DELETE', { confirm: true }, login.cookie)).status, 204);
  assert.equal(deleted, login.data.user.id);
});
test('configured Google login blocks admin dev login without issuing a session', async t => {
  const f = await server(t);
  const r = await f.request('/api/auth/dev', 'POST', { email: ' Me@X.com ' });
  assert.equal(r.status, 403); assert.equal(r.data.error.code, 'admin_needs_google');
  assert.equal(r.setCookie, null);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM sessions').get().n, 0);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM users').get().n, 0);
});
test('test server without Google client ID permits admin dev login', async t => {
  const f = await server(t, { GOOGLE_CLIENT_ID: '' });
  const r = await f.request('/api/auth/dev', 'POST', { email: ' Me@X.com ' });
  assert.equal(r.status, 200); assert.equal(r.data.user.isAdmin, true); assert.ok(r.setCookie);
});
test('CLI prints only its loopback URL on successful start', async t => {
  const child = spawn(process.execPath, ['gimyo/server.js'], { env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, PORT: '0', DB_PATH: ':memory:' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  const exited = once(child, 'exit');
  t.after(async () => { if (child.exitCode === null) child.kill(); await exited; });
  let output = '', errors = '';
  child.stderr.on('data', data => { errors += data; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('startup timeout')), 5000);
    child.stdout.on('data', data => { output += data; if (output.includes('\n')) { clearTimeout(timer); resolve(); } });
    child.once('error', err => { clearTimeout(timer); reject(err); });
  });
  assert.match(output, /^http:\/\/127\.0\.0\.1:\d+ 에서 실행 중\r?\n$/); assert.equal(errors, '');
});
