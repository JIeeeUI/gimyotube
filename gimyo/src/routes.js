const { HttpError } = require('./http');
const { parseCookie, sessionCookie } = require('./session');
const { adminGuard } = require('./admin');
const { normalizeTags } = require('./feed');
function hardMode(ctx) {
  const values=ctx.query.getAll('hard');
  if (values.length>1 || (values.length && !['0','1'].includes(values[0]))) throw new HttpError(400,'bad_hard');
  return values[0]==='1';
}

function registerAuthRoutes(router, { db, sessions, auth, deleteAccount, secureCookie = () => false }) {
  const cookieToken = ctx => parseCookie(ctx.req.headers.cookie, 'gimyo_sid');
  const clearCookie = ctx => ctx.res.setHeader('Set-Cookie', sessionCookie('', { clear: true, secure: secureCookie(ctx.req) }));
  async function login(ctx, authenticate) {
    const user = await authenticate();
    // Rotate only after successful authentication. Never return tokens in JSON.
    sessions.destroy(cookieToken(ctx));
    const isAdmin = auth.isAdminEmail(user.email);
    const token = sessions.create(user.id, isAdmin ? 12 * 3600000 : undefined);
    ctx.res.setHeader('Set-Cookie', sessionCookie(token, { secure: secureCookie(ctx.req), isAdmin }));
    ctx.json(200, { user });
  }
  router.add('GET', '/api/me', async ctx => ctx.json(200, { user: ctx.user }));
  router.add('POST', '/api/auth/google', ctx => login(ctx, () => auth.loginGoogle(ctx.body?.credential)));
  router.add('POST', '/api/auth/dev', ctx => login(ctx, () => auth.loginDev(ctx.body?.email)));
  router.add('POST', '/api/auth/logout', async ctx => {
    sessions.destroy(cookieToken(ctx)); clearCookie(ctx); ctx.noContent();
  });
  router.add('DELETE', '/api/me', async ctx => {
    if (!ctx.user) throw new HttpError(401, 'login_required');
    if (ctx.body?.confirm !== true) throw new HttpError(400, 'confirmation_required');
    await deleteAccount(ctx.user.id);
    clearCookie(ctx); ctx.noContent();
  });
}
function registerFeedRoutes(router, { config, collector, collection, feed }) {
  router.add('GET', '/api/config', async ctx => ctx.json(200, {
    googleClientId: config.googleClientId, devLogin: config.devLogin,
    mode: config.fixture ? 'fixture' : 'live', youtubeConnected: Boolean(config.youtubeKey),
    featuredTags: feed.featuredTags(undefined, {userId:ctx.user?.id ?? null,hard:hardMode(ctx)}),
  }));
  router.add('GET', '/api/feed', async ctx => {
    const hard=hardMode(ctx);
    const tags=normalizeTags(ctx.query.getAll('tag'));
    if(tags.length>14)throw new HttpError(400,'bad_tag');
    const q=(ctx.query.get('q') || '').trim().replace(/\s+/g,' ').toLowerCase();
    const shorts=ctx.query.getAll('noShorts');
    if([...q].length>50 || shorts.some(value=>value!=='1'))throw new HttpError(400,'bad_query');
    const noShorts=shorts.length>0;
    const seed = ctx.query.has('seed') ? ctx.query.get('seed') : undefined;
    if (seed !== undefined && !/^[A-Za-z0-9_-]{1,32}$/.test(seed)) throw new HttpError(400,'bad_seed');
    const offsets=ctx.query.getAll('offset');
    if (offsets.length>1 || (offsets.length && (!/^\d+$/.test(offsets[0]) || Number(offsets[0])>10000))) throw new HttpError(400,'bad_offset');
    const offset=offsets.length ? Number(offsets[0]) : 0;
    if (offset>0 && seed===undefined) throw new HttpError(400,'seed_required');
    let failed = false, notice;
    if (!config.fixture) {
      collection.start();
      if (collection.errorKind) {
        const error = {kind:collection.errorKind};
        failed = true;
        const notices = {
          quota: '유튜브 요청 한도에 도달해 새 자료를 가져오지 못했습니다.',
          auth: '유튜브 연결 설정을 확인해야 합니다.',
          offline: '유튜브에 연결할 수 없습니다.', timeout: '유튜브 응답 시간이 초과되었습니다.',
          schema: '유튜브 응답 형식을 확인할 수 없습니다.', channel_not_found: '수집할 채널을 찾을 수 없습니다.',
        };
        notice = Object.hasOwn(notices, error?.kind) ? notices[error.kind] : '자료를 가져오는 중 오류가 발생했습니다.';
      }
    }
    const result = feed.feedFor({ userId: ctx.user?.id ?? null, tag: tags, q, noShorts, limit: ctx.query.get('limit') || 60, shuffle: true, seed,hard,offset });
    result.collecting = !config.fixture && collection.collecting;
    if (!config.fixture && (failed || collector.needsRefresh)) result.stale = true;
    if (result.collecting && !result.videos.length) result.notice = '영상을 처음 불러오는 중이에요. 몇 분 걸릴 수 있어요.';
    if (failed) { result.stale = true; result.notice = notice; }
    ctx.json(200, result);
  });
  router.add('GET', '/api/video/:id', async ctx => {
    if (!/^[A-Za-z0-9_-]{6,20}$/.test(ctx.params.id)) throw new HttpError(400, 'bad_id');
    const result = feed.videoById(ctx.params.id);
    if (!result) throw new HttpError(404, 'not_found');
    ctx.json(200, result);
  });
}
function registerUserDataRoutes(router, { userdata }) {
  function route(method, path, action) {
    router.add(method,path,async ctx=>{
      if (!ctx.user) throw new HttpError(401,'login_required');
      await action(ctx,ctx.user.id);
    });
  }
  route('GET','/api/me/state',(ctx,id)=>ctx.json(200,userdata.state(id)));
  route('POST','/api/me/hidden-videos',(ctx,id)=>{userdata.hideVideo(id,ctx.body?.videoId);ctx.noContent();});
  route('DELETE','/api/me/hidden-videos/:videoId',(ctx,id)=>{userdata.unhideVideo(id,ctx.params.videoId);ctx.noContent();});
  route('POST','/api/me/video-reports',(ctx,id)=>{userdata.reportVideo(id,ctx.body?.videoId);ctx.noContent();});
  route('PUT','/api/me/bookmarks/:videoId',(ctx,id)=>{userdata.addBookmark(id,ctx.params.videoId);ctx.noContent();});
  route('DELETE','/api/me/bookmarks/:videoId',(ctx,id)=>{userdata.removeBookmark(id,ctx.params.videoId);ctx.noContent();});
  route('POST','/api/me/bookmarks/order',(ctx,id)=>{userdata.reorder(id,ctx.body?.videoIds);ctx.noContent();});
  route('POST','/api/me/channels',async(ctx,id)=>{
    const result = await userdata.addChannel(id,ctx.body?.input);
    ctx.json(result.created ? 201 : 200,{channel:result.channel});
  });
  route('DELETE','/api/me/channels/:key',(ctx,id)=>{userdata.removeChannel(id,ctx.params.key);ctx.noContent();});
  route('POST','/api/me/blocked',(ctx,id)=>{userdata.block(id,ctx.body?.channel);ctx.noContent();});
  route('DELETE','/api/me/blocked/:key',(ctx,id)=>{userdata.unblock(id,ctx.params.key);ctx.noContent();});
  route('POST','/api/me/channels/reset',(ctx,id)=>{userdata.resetChannels(id);ctx.noContent();});
}
function registerPickRoutes(router, { picks }) {
  router.add('GET','/api/picks/today',async ctx=>ctx.json(200,picks.today({userId:ctx.user?.id ?? null,hard:hardMode(ctx)})));
  router.add('POST','/api/picks',async ctx=>{
    if (!ctx.user) throw new HttpError(401,'login_required');
    ctx.json(200,picks.pick(ctx.user.id,ctx.body?.videoId));
  });
}
function registerCommentRoutes(router, { comments }) {
  function route(path, action) {
    router.add('POST',path,async ctx=>{
      if (!ctx.user) throw new HttpError(401,'login_required');
      action(ctx,ctx.user.id);
    });
  }
  route('/api/comments',(ctx,id)=>ctx.json(201,{comment:comments.create(id,ctx.body?.videoId,ctx.body?.text)}));
  route('/api/comments/:id/recommend',(ctx,id)=>ctx.json(200,comments.recommend(id,ctx.params.id)));
  route('/api/comments/:id/report',(ctx,id)=>{comments.report(id,ctx.params.id,ctx.body?.reason);ctx.noContent();});
}
function registerAdminRoutes(router, { admin }) {
  function route(method,path,handler) {
    router.add(method,path,async ctx=>{adminGuard(ctx);await handler(ctx);});
  }
  route('GET','/api/admin/videos',ctx=>ctx.json(200,{videos:admin.hiddenVideos()}));
  route('GET','/api/admin/video-reports',ctx=>ctx.json(200,{reports:admin.videoReports(ctx.query.get('status') || 'open')}));
  route('POST','/api/admin/video-reports/:videoId/dismiss',ctx=>{admin.dismissVideoReport(ctx.user.id,ctx.params.videoId);ctx.noContent();});
  route('POST','/api/admin/videos/:id/hide',ctx=>{admin.hideVideo(ctx.user.id,ctx.params.id);ctx.noContent();});
  route('POST','/api/admin/videos/:id/restore',ctx=>{admin.restoreVideo(ctx.user.id,ctx.params.id);ctx.noContent();});
  route('GET','/api/admin/reports',ctx=>ctx.json(200,{reports:admin.reports(ctx.query.get('status') || 'open')}));
  route('GET','/api/admin/comments',ctx=>ctx.json(200,{comments:admin.hiddenComments()}));
  route('GET','/api/admin/audit',ctx=>ctx.json(200,admin.audit(ctx.query.get('limit') || 50)));
  route('POST','/api/admin/comments/:id/hide',ctx=>{admin.hide(ctx.user.id,ctx.params.id,ctx.body?.reason);ctx.noContent();});
  route('POST','/api/admin/comments/:id/restore',ctx=>{admin.restore(ctx.user.id,ctx.params.id);ctx.noContent();});
  route('POST','/api/admin/reports/:id/dismiss',ctx=>{admin.dismiss(ctx.user.id,ctx.params.id);ctx.noContent();});
  route('POST','/api/admin/refresh',async ctx=>{await admin.refresh(ctx.user.id);ctx.noContent();});
}
module.exports = { registerAuthRoutes, registerFeedRoutes, registerUserDataRoutes, registerPickRoutes, registerCommentRoutes, registerAdminRoutes };
