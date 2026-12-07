const { test } = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync, sign } = require('node:crypto');
const http = require('node:http');
const { once } = require('node:events');
const { createApp } = require('../server');
const { loadConfig } = require('../src/config');
const { openDb } = require('../src/db');
const { createSessions } = require('../src/session');
const { adminGuard } = require('../src/admin');

// All credentials and upstream data are synthetic. Only loopback HTTP is real.
const API_KEY = 'e2e-youtube-key-must-never-leak';
const CLIENT_ID = 'e2e-google-client';
const CHANNEL_ID = 'UCabcdefghijklmnopqrstuv';
const SAFE_IDS = ['safevideo01', 'safevideo02'];
const EXCLUDED_IDS = ['kidsvideo01', 'unknownvid1'];
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'e2e-rsa', alg: 'RS256', use: 'sig' };

test('e2e: Google login, live collection, personal data, picks, auto-hide, admin restore and withdrawal', { timeout: 20000 }, async t => {
  let clock = Date.parse('2026-12-02T00:00:00Z');
  const now = () => clock;
  const db = openDb(':memory:');
  const sessions = createSessions(db, { now });
  const config = loadConfig({
    PORT: '0', DB_PATH: ':memory:', YOUTUBE_API_KEY: API_KEY,
    GOOGLE_CLIENT_ID: CLIENT_ID, DEV_LOGIN: '1',
    ADMIN_EMAILS: 'owner@e2e.test,legacy@e2e.test', DEFAULT_CHANNELS: CHANNEL_ID,
  });
  const upstreamCalls = [];
  let upstreamFailure = false;
  const fetchImpl = async input => {
    const url = new URL(input);
    // Never call global fetch here, including for unknown endpoints.
    if (url.origin === 'https://www.googleapis.com' && url.pathname === '/oauth2/v3/certs') {
      upstreamCalls.push('jwks');
      return Response.json({ keys: [jwk] }, { headers: { 'cache-control': 'max-age=3600' } });
    }
    assert.ok(url.origin === 'https://www.googleapis.com' && url.pathname.startsWith('/youtube/v3/'), 'unexpected upstream');
    assert.ok(url.searchParams.get('key') === API_KEY, 'key must reach only fake YouTube');
    const resource = url.pathname.split('/').at(-1);
    upstreamCalls.push(resource);
    if (upstreamFailure) throw new Error(`synthetic transport failure ${url}`, { cause: { key: API_KEY } });
    let items;
    if (resource === 'channels') {
      items = [{ id: CHANNEL_ID, snippet: { title: 'E2E channel' }, contentDetails: { relatedPlaylists: { uploads: 'UUe2e' } } }];
    } else if (resource === 'playlistItems') {
      items = [...SAFE_IDS, ...EXCLUDED_IDS].map(videoId => ({ contentDetails: { videoId } }));
    } else if (resource === 'videos') {
      items = url.searchParams.get('id').split(',').map(id => ({
        id, snippet: { title: `E2E ${id}`, channelId: CHANNEL_ID, channelTitle: 'E2E channel', publishedAt: '2026-12-01T00:00:00Z', tags: ['e2e'] },
        contentDetails: { duration: 'PT10M' },
        status: { embeddable: true, ...(id === EXCLUDED_IDS[1] ? {} : { madeForKids: id === EXCLUDED_IDS[0] }) },
      }));
    } else if (resource === 'commentThreads') {
      items = [{ snippet: { topLevelComment: { id: `yt-${url.searchParams.get('videoId')}`, snippet: { textOriginal: '00:30 test comment', likeCount: 7 } } } }];
    } else {
      assert.fail('unexpected YouTube resource; handles must not use search.list');
    }
    return Response.json({ items });
  };
  const app = createApp(config, { db, sessions, now, fetchImpl });
  const responses = [];
  const sessionTokens = [];
  const idTokens = [];
  t.after(async () => {
    try {
      if (app.listening) {
        const closed = once(app, 'close');
        app.close();
        app.closeAllConnections();
        await closed;
      }
      assert.equal(app.listening, false);
      // Scan again after all tokens are known, including responses preceding login.
      for (const r of responses) {
        assert.ok(!JSON.stringify([r.headers, r.text]).includes(API_KEY), `API key leak: ${r.method} ${r.path}`);
        const otherHeaders = Object.fromEntries(Object.entries(r.headers).filter(([name]) => name !== 'set-cookie'));
        const publicResponse = JSON.stringify([otherHeaders, r.text]);
        for (const token of [...sessionTokens, ...idTokens]) {
          assert.ok(!publicResponse.includes(token), `credential leak outside required Set-Cookie: ${r.method} ${r.path}`);
        }
      }
      t.diagnostic(`Scanned ${responses.length} responses; server closed; fake upstream calls: ${upstreamCalls.length}.`);
    } finally { db.close(); }
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const port = app.address().port;
  function request(path, { method = 'GET', cookie, body, csrf = true, headers = {} } = {}) {
    return new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const req = http.request({ hostname: '127.0.0.1', port, path, method, headers: {
        ...(csrf ? { 'X-Gimyo': '1' } : {}), ...(cookie ? { Cookie: cookie } : {}),
        ...(payload !== undefined ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}), ...headers,
      } }, res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('error', reject);
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          const r = { path, method, status: res.statusCode, headers: res.headers, text };
          responses.push(r);
          try {
            r.data = text && res.headers['content-type']?.includes('application/json') ? JSON.parse(text) : null;
            resolve(r);
          } catch (error) { reject(error); }
        });
      });
      req.on('error', reject);
      req.setTimeout(5000, () => req.destroy(new Error('loopback request timed out')));
      req.end(payload);
    });
  }
  async function expect(path, options, status, code) {
    const r = await request(path, options);
    assert.equal(r.status, status, `${options?.method || 'GET'} ${path}`);
    assert.equal(r.headers['cache-control'], 'no-store');
    if (code) assert.equal(r.data?.error?.code, code);
    return r;
  }
  async function login(name) {
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const signed = `${encode({ alg: 'RS256', kid: jwk.kid })}.${encode({
      sub: `google-${name}`, email: `${name}@e2e.test`, email_verified: true,
      aud: CLIENT_ID, iss: 'https://accounts.google.com', exp: Math.floor(clock / 1000) + 3600,
    })}`;
    const credential = `${signed}.${sign('RSA-SHA256', Buffer.from(signed), privateKey).toString('base64url')}`;
    idTokens.push(credential);
    const r = await expect('/api/auth/google', { method: 'POST', body: { credential } }, 200);
    const setCookie = r.headers['set-cookie'];
    assert.equal(setCookie?.length, 1);
    assert.match(setCookie[0], /HttpOnly/i);
    assert.match(setCookie[0], /SameSite=Lax/i);
    assert.match(setCookie[0], /Path=\//i);
    const cookie = setCookie[0].split(';')[0];
    const token = cookie.slice('gimyo_sid='.length);
    assert.ok(token.length >= 32);
    sessionTokens.push(token);
    assert.equal(db.prepare('SELECT count(*) AS n FROM sessions WHERE token_hash=?').get(token).n, 0);
    return { cookie, id: r.data.user.id, isAdmin: r.data.user.isAdmin };
  }
  const as = (user, method = 'GET', body) => ({ cookie: user.cookie, method, body });
  function assertPublicComments(value) {
    const text = JSON.stringify(value);
    assert.ok(!/"(?:user_id|email|author|likeCount|like_count)"\s*:/.test(text), 'comment identity or upstream counts leaked');
  }

  const cfg = await expect('/api/config', {}, 200);
  assert.equal(cfg.data.mode, 'live');
  assert.equal(cfg.data.youtubeConnected, true);
  await expect('/api/config', { headers: { Host: 'evil.com' } }, 403, 'bad_host');
  const writer = await login('writer');
  assert.equal(writer.isAdmin, false);
  await expect('/api/feed?hard=1', as(writer), 200);
  await app.collection.idle();
  const feed = await expect('/api/feed?hard=1', as(writer), 200);
  assert.deepEqual(feed.data.videos.map(v => v.id).sort(), SAFE_IDS);
  assertPublicComments(feed.data);
  assert.ok(upstreamCalls.includes('jwks') && upstreamCalls.includes('videos') && upstreamCalls.includes('commentThreads'));
  assert.ok(!upstreamCalls.includes('search'));
  for (const id of EXCLUDED_IDS) await expect(`/api/video/${id}`, as(writer), 404, 'not_found');
  assertPublicComments((await expect(`/api/video/${SAFE_IDS[0]}`, as(writer), 200)).data);
  await expect(`/api/me/bookmarks/${SAFE_IDS[0]}`, { ...as(writer, 'PUT'), csrf: false }, 403, 'csrf');
  await expect(`/api/me/bookmarks/${SAFE_IDS[0]}`, as(writer, 'PUT'), 204);
  await expect('/api/me/channels', as(writer, 'POST', { input: '@e2e' }), 200);
  const state = (await expect('/api/me/state', as(writer), 200)).data;
  assert.equal(state.bookmarks[0].videoId, SAFE_IDS[0]);
  const today = (await expect('/api/picks/today?hard=1', as(writer), 200)).data;
  assert.deepEqual(today.pair.map(v => v.id).sort(), SAFE_IDS);
  assert.deepEqual(JSON.parse(db.prepare('SELECT video_ids FROM daily_pair_sets WHERE date=?').get(today.date).video_ids).sort(), SAFE_IDS);
  const selected = today.pair[0].id;
  await expect('/api/picks', { method: 'POST', body: { videoId: selected } }, 401, 'login_required');
  await expect('/api/comments', { method: 'POST', body: { videoId: selected, text: 'anonymous' } }, 401, 'login_required');
  await expect('/api/picks', as(writer, 'POST', { videoId: selected }), 200);
  const created = await expect('/api/comments', as(writer, 'POST', { videoId: selected, text: 'E2E moderation comment' }), 201);
  assertPublicComments(created.data);
  const commentId = created.data.comment.id;
  const reporters = [];
  for (let i = 0; i < 5; i++) reporters.push(await login(`reporter${i}`));
  assert.equal(new Set(reporters.map(user => user.id)).size, 5);
  await expect(`/api/comments/${commentId}/recommend`, as(reporters[0], 'POST'), 200);
  const other = await expect('/api/comments', as(reporters[0], 'POST', { videoId: selected, text: 'Other user comment' }), 201);
  await expect(`/api/comments/${other.data.comment.id}/recommend`, as(writer, 'POST'), 200);
  await expect(`/api/comments/${other.data.comment.id}/report`, as(writer, 'POST', { reason: 'E2E own report' }), 204);

  const sameDay = (await expect('/api/picks/today?hard=1', as(writer), 200)).data;
  assert.ok(sameDay.featured[selected].some(c => c.id === commentId));
  const reportResults = await Promise.all(reporters.map(user => expect(`/api/comments/${commentId}/report`, as(user, 'POST', { reason: 'E2E review' }), 204)));
  assert.ok(reportResults.every(r => r.text === ''));
  const hidden = db.prepare('SELECT hidden,hidden_by FROM gimyo_comments WHERE id=?').get(commentId);
  assert.equal(hidden.hidden, 1);
  assert.equal(hidden.hidden_by, 'auto');
  assert.equal(db.prepare("SELECT count(*) AS n FROM reports WHERE comment_id=? AND status='open'").get(commentId).n, 5);
  assert.equal(db.prepare("SELECT count(*) AS n FROM audit_log WHERE action='auto_hide' AND target_id=?").get(String(commentId)).n, 1);
  const hiddenPublic = (await expect('/api/picks/today?hard=1', {}, 200)).data;
  assert.equal(hiddenPublic.myPick, null);
  assert.ok(!hiddenPublic.featured[selected].some(c => c.id === commentId));
  assert.ok(Object.values(hiddenPublic.featured).flat().every(c => c.iRecommended === false));
  assertPublicComments(hiddenPublic);
  await expect(`/api/comments/${commentId}/recommend`, as(writer, 'POST'), 404, 'not_found');

  const protectedRoutes = [
    ['/api/admin/reports', 'GET'], ['/api/admin/comments?hidden=1', 'GET'], ['/api/admin/audit', 'GET'],
    [`/api/admin/comments/${commentId}/hide`, 'POST'], [`/api/admin/comments/${commentId}/restore`, 'POST'],
    ['/api/admin/reports/1/dismiss', 'POST'], ['/api/admin/refresh', 'POST'], ['/admin.html', 'GET'], ['/admin.js', 'GET'],
  ];
  for (const [path, method] of protectedRoutes) {
    await expect(path, { method }, 401, 'login_required');
    await expect(path, as(writer, method), 403, 'admin_only');
  }
  // A real dev login made before Google was configured must not gain admin later.
  const { createAuth } = require('../src/auth');
  const legacyAuth = createAuth({ config: { ...config, googleClientId: null }, db, sessions, now, fetchImpl });
  const legacyUser = await legacyAuth.loginDev('legacy@e2e.test');
  assert.equal(db.prepare('SELECT google_sub FROM users WHERE id=?').get(legacyUser.id).google_sub, null);
  const legacyToken = sessions.create(legacyUser.id);
  sessionTokens.push(legacyToken);
  const legacy = { cookie: `gimyo_sid=${legacyToken}` };
  assert.equal((await expect('/api/me', as(legacy), 200)).data.user.isAdmin, false);
  for (const [path, method] of protectedRoutes) await expect(path, as(legacy, method), 403, 'admin_only');
  await expect('/api/auth/dev', { method: 'POST', body: { email: 'owner@e2e.test' } }, 403, 'admin_needs_google');

  const owner = await login('owner');
  assert.equal(owner.isAdmin, true);
  await expect('/admin.html', as(owner), 200);
  await expect('/admin.js', as(owner), 200);
  const reports = (await expect('/api/admin/reports?status=open', as(owner), 200)).data;
  assertPublicComments(reports);
  const group = reports.reports.find(r => r.comment.id === commentId);
  assert.equal(group.count, 5);
  assert.equal(group.comment.hiddenBy, 'auto');
  assert.equal(group.comment.hidden, true);
  await expect(`/api/admin/comments/${commentId}/restore`, as(owner, 'POST'), 204);
  assert.equal(db.prepare('SELECT hidden_by FROM gimyo_comments WHERE id=?').get(commentId).hidden_by, null);
  assert.equal(db.prepare("SELECT count(*) AS n FROM reports WHERE comment_id=? AND status='dismissed'").get(commentId).n, 5);
  assert.ok((await expect('/api/picks/today?hard=1', as(writer), 200)).data.featured[selected].some(c => c.id === commentId));
  assert.ok(!(await expect('/api/admin/comments?hidden=1', as(owner), 200)).data.comments.some(c => c.id === commentId));
  const audit = (await expect('/api/admin/audit', as(owner), 200)).data;
  assert.ok(audit.some(row => row.action === 'restore' && row.actorEmail === 'owner@e2e.test'));
  await expect(`/api/admin/comments/${commentId}`, as(owner, 'DELETE'), 404, 'not_found');
  upstreamFailure = true;
  const failedRefresh = await expect('/api/admin/refresh', as(owner, 'POST'), 502, 'youtube_refresh_failed');
  assert.match(failedRefresh.data.error.message, /[가-힣]/);
  assert.ok(!failedRefresh.text.includes('https://'));

  const personalTables = ['bookmarks', 'user_channels', 'picks', 'gimyo_comments', 'comment_recs', 'reports', 'sessions'];
  for (const table of personalTables) {
    assert.ok(db.prepare(`SELECT count(*) AS n FROM ${table} WHERE user_id=?`).get(writer.id).n > 0, `deletion precondition: ${table}`);
  }
  await expect('/api/me', as(writer, 'DELETE', { confirm: true }), 204);
  assert.equal((await expect('/api/me', as(writer), 200)).data.user, null);
  await expect('/api/me/state', as(writer), 401, 'login_required');
  for (const table of personalTables) {
    assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table} WHERE user_id=?`).get(writer.id).n, 0, table);
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM users WHERE id=?').get(writer.id).n, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM audit_log WHERE actor_id=?').get(writer.id).n, 0);
  for (const table of ['comment_recs', 'reports']) {
    assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table} WHERE comment_id=?`).get(commentId).n, 0, `deleted comment dependencies: ${table}`);
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM users WHERE id=?').get(reporters[0].id).n, 1);

});

test('e2e guard boundary: actual non-loopback socket overrides spoofed loopback and proxy headers', () => {
  const ctx = {
    user: { id: 1, isAdmin: true }, remoteAddress: '127.0.0.1',
    req: { socket: { remoteAddress: '203.0.113.24' }, headers: { 'x-forwarded-for': '127.0.0.1' } },
  };
  assert.throws(() => adminGuard(ctx), error => error.status === 403 && error.code === 'admin_only');
});

test('e2e regression: collected default @handle must remain visible in the feed', { timeout: 10000 }, async t => {
  const config = loadConfig({ DB_PATH: ':memory:', YOUTUBE_API_KEY: API_KEY, DEFAULT_CHANNELS: '@e2e' });
  const fetchImpl = async input => {
    const url = new URL(input);
    assert.ok(url.origin === 'https://www.googleapis.com' && url.searchParams.get('key') === API_KEY);
    const resource = url.pathname.split('/').at(-1);
    if (resource === 'channels') return Response.json({ items: [{ id: CHANNEL_ID, snippet: { title: 'E2E channel' }, contentDetails: { relatedPlaylists: { uploads: 'UUe2e' } } }] });
    if (resource === 'playlistItems') return Response.json({ items: SAFE_IDS.map(videoId => ({ contentDetails: { videoId } })) });
    if (resource === 'videos') return Response.json({ items: SAFE_IDS.map(id => ({ id,
      snippet: { title: id, channelId: CHANNEL_ID, channelTitle: 'E2E channel', publishedAt: '2026-12-01T00:00:00Z' },
      contentDetails: { duration: 'PT1M' }, status: { madeForKids: false, embeddable: true },
    })) });
    if (resource === 'commentThreads') return Response.json({ items: [] });
    assert.fail('unexpected fake upstream resource');
  };
  const app = createApp(config, { fetchImpl, now: () => Date.parse('2026-12-02T00:00:00Z') });
  t.after(async () => {
    if (app.listening) {
      const closed = once(app, 'close'); app.close(); app.closeAllConnections(); await closed;
    }
    assert.equal(app.listening, false);
  });
  app.listen(0, '127.0.0.1'); await once(app, 'listening');
  await app.collection.start();
  const response = await fetch(`http://127.0.0.1:${app.address().port}/api/feed?hard=1`);
  const text = await response.text();
  assert.ok(!JSON.stringify([Object.fromEntries(response.headers), text]).includes(API_KEY));
  assert.equal(response.status, 200);
  const result = JSON.parse(text);
  assert.equal(result.stale, false);
  assert.equal(result.notice, undefined);
  assert.equal(app.db.prepare('SELECT count(*) AS n FROM videos WHERE made_for_kids=0').get().n, 2);
  assert.deepEqual(result.videos.map(v => v.id).sort(), SAFE_IDS);
});
