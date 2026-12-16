const { randomBytes, createHash } = require('node:crypto');
const hash = token => createHash('sha256').update(token).digest('hex');
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

function createSessions(db, { now = Date.now, ttlMs = SESSION_TTL_SECONDS * 1000 } = {}) {
  function destroy(token) {
    if (typeof token === 'string') db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hash(token));
  }
  return {
    create(userId, lifetimeMs = ttlMs) {
      const token = randomBytes(32).toString('base64url');
      db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)')
        .run(hash(token), userId, new Date(Number(now()) + lifetimeMs).toISOString());
      return token;
    },
    resolve(token) {
      if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
      const row = db.prepare('SELECT user_id,expires_at FROM sessions WHERE token_hash=?').get(hash(token));
      if (!row) return null;
      if (!(Date.parse(row.expires_at) > Number(now()))) { destroy(token); return null; }
      return { userId: row.user_id };
    },
    destroy,
    destroyAllFor(userId) { db.prepare('DELETE FROM sessions WHERE user_id=?').run(userId); },
  };
}
function parseCookie(header, name) {
  if (typeof header !== 'string') return null;
  const matches = header.split(';').map(s => s.trim()).filter(s => s.slice(0, s.indexOf('=')) === name);
  if (matches.length !== 1) return null;
  try { return decodeURIComponent(matches[0].slice(matches[0].indexOf('=') + 1)); }
  catch { return null; }
}
function sessionCookie(token, { clear = false, secure = false, isAdmin = false } = {}) {
  return `gimyo_sid=${clear ? '' : encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/${clear ? '; Max-Age=0' : isAdmin ? '' : `; Max-Age=${SESSION_TTL_SECONDS}`}${secure ? '; Secure' : ''}`;
}
module.exports = { createSessions, parseCookie, sessionCookie };
