const http = require('node:http');
const {logError}=require('./src/safe-errors');
const {createCollection}=require('./src/collection');
const { loadConfig } = require('./src/config');
const { createRouter, HttpError } = require('./src/http');
const { openDb } = require('./src/db');
const { createSessions, parseCookie } = require('./src/session');
const { createAuth } = require('./src/auth');
const { registerAuthRoutes, registerFeedRoutes, registerUserDataRoutes, registerPickRoutes, registerCommentRoutes, registerAdminRoutes } = require('./src/routes');
const { createYoutube } = require('./src/youtube');
const { createCollector } = require('./src/collector');
const { createFeed, loadFixtures } = require('./src/feed');
const { createUserData } = require('./src/userdata');
const { createPicks } = require('./src/picks');
const { createComments } = require('./src/comments');
const { createAdmin, adminGuard } = require('./src/admin');
const { registerNaverRoutes, isNaverSub, isNaverAdmin } = require('./src/naver');

// Returns an unbound HTTP server. An injected database remains caller-owned.
function createApp(config, deps = {}) {
  if (config.tunnelMode && !config.googleClientId && config.adminEmails.length) throw new HttpError(500,'tunnel_needs_google_for_admin');
  const db = deps.db || openDb(config.dbPath);
  const router = deps.router || createRouter();
  const sessions = deps.sessions || createSessions(db, { now: deps.now });
  const auth = deps.auth || createAuth({ config, db, sessions, fetchImpl: deps.fetchImpl, now: deps.now });
  const defaultChannels = config.fixture ? loadFixtures(db, { now: deps.now }) : config.defaultChannels;
  const youtube = deps.youtube || createYoutube({ key: config.youtubeKey, fetchImpl: deps.fetchImpl });
  const collector = deps.collector || createCollector({ db, youtube, config, now: deps.now });
  const collection = createCollection(collector,{now:deps.now});
  const feed = deps.feed || createFeed({ db, defaultChannels, fixture: config.fixture, now: deps.now });
  const userdata = createUserData({ db, youtube, feed, collector, config: { ...config, defaultChannels }, now: deps.now });
  const picks = createPicks({ db, feed, now: deps.now });
  registerPickRoutes(router, { picks });
  const comments = createComments({ db, picks, now: deps.now });
  registerCommentRoutes(router, { comments });
  async function deleteAccount(userId) {
    await (deps.deleteAccount || userdata.deleteAccount)(userId);
    comments.forget(userId);
  }
  registerAuthRoutes(router, { db, sessions, auth, deleteAccount, secureCookie: req => (config.tunnelMode || (config.allowedHosts || []).includes(req.headers.host)) && req.headers['x-forwarded-proto']==='https' });
  registerNaverRoutes(router, { config, db, sessions, fetchImpl: deps.fetchImpl });
  registerUserDataRoutes(router, { userdata });
  registerFeedRoutes(router, { config, collector, collection, feed });
  const admin = createAdmin({ db, collector:{refresh:collection.refresh}, config, now: deps.now });
  registerAdminRoutes(router, { admin });
  function resolveUser(req) {
    const session = sessions.resolve(parseCookie(req.headers.cookie, 'gimyo_sid'));
    if (!session) return null;
    const row = db.prepare('SELECT id,email,google_sub FROM users WHERE id=?').get(session.userId);
    return row ? { id: row.id, email: row.email, isAdmin: isNaverSub(row.google_sub) ? isNaverAdmin(config, row.google_sub) : auth.isAdminEmail(row.email) && (!config.googleClientId || row.google_sub !== null) } : null;
  }
  const server = http.createServer((req, res) => router.handle(req, res, { webDir: config.webDir, resolveUser, guardAdmin: adminGuard, tunnelMode: config.tunnelMode, allowedHosts: config.allowedHosts, adminPublic: config.adminPublic }));
  if (config.tunnelMode) server.once('listening',()=>console.warn('터널 모드에서는 시험용 로그인을 사용할 수 없어 껐습니다.'));
  server.db = db;
  server.router = router;
  server.collector = collector;
  server.collection = collection;
  server.feed = feed;
  if (!deps.db) server.once('close', () => db.close());
  return server;
}
function startSessionCleanup(app,{now=Date.now,setInterval:schedule=setInterval,clearInterval:cancel=clearInterval}={}) {
  const cleanup=()=>{try{app.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date(Number(now())).toISOString());}catch{/* Retry on the next tick; cleanup must not stop serving requests. */}};
  cleanup();const timer=schedule(cleanup,3600000);timer.unref();
  app.once('close',()=>cancel(timer));return timer;
}
function startCollection(app,config,{setInterval:schedule=setInterval,clearInterval:cancel=clearInterval}={}) {
  if(config.fixture || !config.youtubeKey)return null;
  // A collection failure must never become an uncaught exception that stops the server.
  const collect=()=>{try{Promise.resolve(app.collection.start()).catch(logError);}catch(error){logError(error);}};
  collect();
  const timer=schedule(collect,3600000);timer.unref();
  app.once('close',()=>cancel(timer));return timer;
}
if (require.main === module) {
  try {
    const config = loadConfig();
    const app = createApp(config);
    startSessionCleanup(app);
    startCollection(app,config);
    app.once('error', error => {
      logError(error);
      app.db.close();
      console.error('서버를 시작할 수 없습니다.');
      process.exitCode = 1;
    });
    app.listen(config.port, '127.0.0.1', () => console.log(`http://127.0.0.1:${app.address().port} 에서 실행 중`));
    const stop = () => app.close();
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  } catch (error) {
    logError(error);
    console.error('서버 설정을 확인해 주세요.');
    process.exitCode = 1;
  }
}
module.exports = { createApp, startCollection, startSessionCleanup };
