const { createPublicKey, verify } = require('node:crypto');
const { HttpError } = require('./http');

function decode(part) {
  if (!/^[A-Za-z0-9_-]+$/.test(part)) throw new Error();
  const bytes = Buffer.from(part, 'base64url');
  // Reject alternate encodings, including mutations to unused signature bits.
  if (bytes.toString('base64url') !== part) throw new Error();
  return bytes;
}
function createAuth({ config, db, sessions, fetchImpl = fetch, now = Date.now }) {
  let keys = null, expires = 0, pending = null;
  let nextRetryAt = 0, lastAttemptFailed = false;
  async function refresh(unknownKid) {
    if (pending) return pending;
    const started = Number(now());
    if ((unknownKid || lastAttemptFailed) && started < nextRetryAt) throw new Error();
    nextRetryAt = started + 60000;
    pending = (async () => {
      const response = await fetchImpl('https://www.googleapis.com/oauth2/v3/certs', { signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!Array.isArray(data.keys)) throw new Error();
      const age = /(?:^|,)\s*max-age=(\d+)/i.exec(response.headers.get('cache-control') || '');
      expires = Number(now()) + (age ? Number(age[1]) * 1000 : 0);
      keys = data.keys;
    })();
    try {
      await pending;
      lastAttemptFailed = false;
    } catch (error) {
      lastAttemptFailed = true;
      throw error;
    } finally { pending = null; }
  }
  async function verifyGoogleToken(idToken) {
    if (!config.googleClientId) throw new HttpError(404, 'google_disabled');
    try {
      if (typeof idToken !== 'string' || idToken.length > 16000) throw new Error();
      const parts = idToken.split('.');
      if (parts.length !== 3) throw new Error();
      const header = JSON.parse(decode(parts[0]).toString('utf8'));
      const claims = JSON.parse(decode(parts[1]).toString('utf8'));
      const signature = decode(parts[2]);
      if (header?.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) throw new Error();
      if (!claims || claims.aud !== config.googleClientId || !['accounts.google.com','https://accounts.google.com'].includes(claims.iss)
        || typeof claims.exp !== 'number' || !Number.isFinite(claims.exp) || claims.exp <= Number(now()) / 1000
        || claims.email_verified !== true || typeof claims.sub !== 'string' || !claims.sub.trim()
        || typeof claims.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(claims.email)) throw new Error();
      const cached = keys !== null && Number(now()) < expires;
      let jwk = cached && keys.find(k => k.kid === header.kid);
      if (!jwk) {
        await refresh(cached);
        jwk = keys.find(k => k.kid === header.kid);
      }
      if (!jwk || jwk.kty !== 'RSA' || (jwk.alg && jwk.alg !== 'RS256') || (jwk.use && jwk.use !== 'sig')) throw new Error();
      const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
      if (!verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), publicKey, signature)) throw new Error();
      return { sub: claims.sub, email: claims.email.trim().toLowerCase() };
    } catch { throw new HttpError(401, 'bad_token'); }
  }
  function isAdminEmail(email) {
    return typeof email === 'string' && config.adminEmails.includes(email.trim().toLowerCase());
  }
  const user = row => ({ id: row.id, email: row.email, isAdmin: isAdminEmail(row.email) });
  return {
    verifyGoogleToken, isAdminEmail,
    async loginGoogle(idToken) {
      const { sub, email } = await verifyGoogleToken(idToken);
      const row = db.prepare('INSERT INTO users(google_sub,email) VALUES(?,?) ON CONFLICT(google_sub) DO UPDATE SET email=excluded.email RETURNING id,email').get(sub, email);
      return user(row);
    },
    loginDev(email) {
      if (!config.devLogin) throw new HttpError(404, 'dev_disabled');
      if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw new HttpError(400, 'bad_email');
      email = email.trim().toLowerCase();
      if (config.googleClientId && isAdminEmail(email)) throw new HttpError(403, 'admin_needs_google');
      // Dev identities must never overwrite a verified Google identity.
      const row = db.prepare('SELECT id,email FROM users WHERE google_sub IS NULL AND email=?').get(email)
        || db.prepare('INSERT INTO users(email) VALUES(?) RETURNING id,email').get(email);
      return user(row);
    },
  };
}
module.exports = { createAuth };
