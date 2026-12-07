const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { openDb } = require('../src/db');
const { createSessions, parseCookie, sessionCookie } = require('../src/session');
test('S3 ordinary cookie lifetime equals default server expiry; admins remain session cookies',t=>{
  const db=openDb(':memory:');t.after(()=>db.close());db.exec("INSERT INTO users(id,email) VALUES(1,'ordinary@test.test')");
  const now=()=>Date.parse('2026-12-07T00:00:00Z');createSessions(db,{now}).create(1);
  const age=Number(/Max-Age=(\d+)/.exec(sessionCookie('token'))?.[1]);
  assert.equal(age,604800);assert.equal(Date.parse(db.prepare('SELECT expires_at FROM sessions').get().expires_at)-now(),age*1000);
  assert.doesNotMatch(sessionCookie('token',{isAdmin:true}),/Max-Age=/);
  assert.match(sessionCookie('token',{secure:true}),/Max-Age=604800.*Secure/);
  assert.match(sessionCookie('',{clear:true,isAdmin:true,secure:true}),/Max-Age=0.*Secure/);
});

test('sessions store only hashes, expire at the boundary and revoke independently', t => {
  const db = openDb(':memory:'); t.after(() => db.close());
  db.exec("INSERT INTO users(id,email) VALUES(1,'a@test.test'),(2,'b@test.test')");
  let time = Date.parse('2026-12-01T00:00:00Z');
  const sessions = createSessions(db, { now: () => time, ttlMs: 1000 });
  const first = sessions.create(1), second = sessions.create(1), other = sessions.create(2);
  assert.notEqual(first, second);
  const hashes = db.prepare('SELECT token_hash FROM sessions').all().map(r => r.token_hash);
  assert.ok(!hashes.includes(first));
  assert.ok(hashes.includes(createHash('sha256').update(first).digest('hex')));
  assert.deepEqual(sessions.resolve(first), { userId: 1 });
  sessions.destroy(first); assert.equal(sessions.resolve(first), null);
  sessions.destroyAllFor(1); assert.equal(sessions.resolve(second), null);
  assert.deepEqual(sessions.resolve(other), { userId: 2 });
  time += 1000; assert.equal(sessions.resolve(other), null);
  assert.equal(sessions.resolve(undefined), null);
  assert.equal(sessions.resolve('invalid'), null);
});
test('cookies are HttpOnly, SameSite=Lax and scoped to root; clearing expires them', () => {
  const cookie = sessionCookie('safe-token');
  for (const part of ['gimyo_sid=safe-token', 'HttpOnly', 'SameSite=Lax', 'Path=/']) assert.ok(cookie.includes(part));
  assert.match(sessionCookie('', { clear: true }), /Max-Age=0/);
  assert.equal(parseCookie('other=x; gimyo_sid=safe-token', 'gimyo_sid'), 'safe-token');
  assert.equal(parseCookie(undefined, 'gimyo_sid'), null);
  assert.equal(parseCookie('gimyo_sid=%ZZ', 'gimyo_sid'), null);
  assert.equal(parseCookie('gimyo_sid=a; gimyo_sid=b', 'gimyo_sid'), null);
});
