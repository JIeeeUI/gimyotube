const { randomBytes, timingSafeEqual } = require('node:crypto');
const { HttpError } = require('./http');
const { parseCookie, sessionCookie } = require('./session');

// Naver accounts are stored as google_sub='naver:<id>' (Google subs are numeric).
// Their profile email is user-editable, so admin is decided by id only.
const prefix = 'naver:';
const isNaverSub = sub => typeof sub === 'string' && sub.startsWith(prefix);
const isNaverAdmin = (config, sub) => (config.naverAdminIds || []).includes(sub.slice(prefix.length));

function registerNaverRoutes(router, { config, db, sessions, fetchImpl = fetch }) {
  if (!config.adminPublic || !config.naverClientId || !config.naverClientSecret) return;
  const stateCookie = (value, maxAge) => `gimyo_naver_state=${value}; HttpOnly; Secure; SameSite=Lax; Path=/api/auth/naver; Max-Age=${maxAge}`;
  function requirePublicHttps(req) {
    if (!config.allowedHosts.includes(req.headers.host) || req.headers['x-forwarded-proto'] !== 'https') throw new HttpError(404, 'not_found');
  }
  function redirect(res, location, cookies) {
    res.statusCode = 302;
    res.setHeader('Set-Cookie', cookies);
    res.setHeader('Location', location);
    res.end();
  }
  router.add('GET', '/api/auth/naver', async ({ req, res }) => {
    requirePublicHttps(req);
    const state = randomBytes(32).toString('base64url');
    const query = new URLSearchParams({ response_type: 'code', client_id: config.naverClientId, state,
      redirect_uri: `https://${req.headers.host}/api/auth/naver/callback` });
    redirect(res, `https://nid.naver.com/oauth2.0/authorize?${query}`, stateCookie(state, 600));
  });
  router.add('GET', '/api/auth/naver/callback', async ({ req, res, query }) => {
    requirePublicHttps(req);
    const expected = Buffer.from(parseCookie(req.headers.cookie, 'gimyo_naver_state') || '');
    const state = Buffer.from(query.get('state') || ''), code = query.get('code');
    if (expected.length !== 43 || state.length !== 43 || !timingSafeEqual(expected, state) || !code) throw new HttpError(403, 'admin_only');
    let profile;
    try {
      const tokenResponse = await fetchImpl('https://nid.naver.com/oauth2.0/token', { method: 'POST', signal: AbortSignal.timeout(10000),
        body: new URLSearchParams({ grant_type: 'authorization_code', client_id: config.naverClientId, client_secret: config.naverClientSecret, code, state: state.toString() }) });
      const token = (await tokenResponse.json()).access_token;
      if (!tokenResponse.ok || typeof token !== 'string' || !token) throw new Error();
      const me = await fetchImpl('https://openapi.naver.com/v1/nid/me', { signal: AbortSignal.timeout(10000), headers: { Authorization: `Bearer ${token}` } });
      const data = await me.json();
      if (!me.ok || data.resultcode !== '00') throw new Error();
      profile = data.response;
    } catch { throw new HttpError(401, 'bad_token'); }
    if (typeof profile?.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(profile.id)) throw new HttpError(401, 'bad_token');
    const sub = prefix + profile.id;
    if (!isNaverAdmin(config, sub)) {
      // The id is logged so the owner can add it to NAVER_ADMIN_IDS on first use.
      console.warn(`naver admin login refused: id=${profile.id}`);
      throw new HttpError(403, 'admin_only');
    }
    const email = typeof profile.email === 'string' ? profile.email.trim().toLowerCase().slice(0, 254) : '';
    const user = db.prepare('INSERT INTO users(google_sub,email) VALUES(?,?) ON CONFLICT(google_sub) DO UPDATE SET email=excluded.email RETURNING id').get(sub, email);
    sessions.destroy(parseCookie(req.headers.cookie, 'gimyo_sid'));
    redirect(res, '/admin.html', [stateCookie('', 0), sessionCookie(sessions.create(user.id, 12 * 3600000), { secure: true, isAdmin: true })]);
  });
}
module.exports = { registerNaverRoutes, isNaverSub, isNaverAdmin };
