const { HttpError, isProxied } = require('./http');
const { isNaverSub, isNaverAdmin } = require('./naver');

function adminGuard(ctx) {
  if (!ctx.publicAdmin && isProxied(ctx.req)) throw new HttpError(403,'admin_only');
  if (!ctx.user) throw new HttpError(401,'login_required');
  const address = ctx.req?.socket ? ctx.req.socket.remoteAddress : ctx.remoteAddress;
  if (ctx.user.isAdmin !== true || !['127.0.0.1','::1','::ffff:127.0.0.1'].includes(address)) throw new HttpError(403,'admin_only');
}
function createAdmin({ db, collector, config, now = Date.now }) {
  const commentFields = `SELECT c.id,c.video_id,c.text,c.created_at,c.hidden,c.hidden_by,
    (SELECT count(*) FROM comment_recs WHERE comment_id=c.id) AS recommend_count FROM gimyo_comments c`;
  const publicComment = row => ({ id:row.id,videoId:row.video_id,text:row.text,createdAt:row.created_at,
    hidden:Boolean(row.hidden),hiddenBy:row.hidden_by,recommendCount:row.recommend_count });
  function numericId(value) {
    if (!/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value))) throw new HttpError(404,'not_found');
    return Number(value);
  }
  function actor(id) {
    const row = db.prepare('SELECT id,email,google_sub FROM users WHERE id=?').get(id);
    if (!row || !(isNaverSub(row.google_sub) ? isNaverAdmin(config, row.google_sub) : config.adminEmails.includes(row.email.trim().toLowerCase()) && !(config.googleClientId && row.google_sub === null))) throw new HttpError(403,'admin_only');
    return row;
  }
  function log(user, action, target, detail = '') {
    db.prepare('INSERT INTO audit_log(actor_id,actor_email,action,target_id,detail,at) VALUES(?,?,?,?,?,?)')
      .run(user.id,user.email,action,target === null ? null : String(target),detail,new Date(Number(now())).toISOString());
  }
  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try { const result = work(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  function reports(status = 'open') {
    if (!['open','all'].includes(status)) throw new HttpError(400,'bad_status');
    const rows = db.prepare(`SELECT id,comment_id,status,reason,created_at FROM reports ${status === 'open' ? "WHERE status='open'" : ''} ORDER BY created_at,id`).all();
    const groups = new Map();
    for (const row of rows) {
      let group = groups.get(row.comment_id);
      if (!group) {
        const comment = db.prepare(`${commentFields} WHERE c.id=?`).get(row.comment_id);
        if (!comment) continue;
        group = {id:row.id,status:row.status,count:0,reasons:[],firstReportedAt:row.created_at,comment:publicComment(comment)};
        groups.set(row.comment_id,group);
      }
      group.count++;
      if (row.reason && !group.reasons.includes(row.reason)) group.reasons.push(row.reason);
      if (row.status === 'open') group.status = 'open';
      else if (row.status === 'actioned' && group.status !== 'open') group.status = 'actioned';
    }
    return [...groups.values()].sort((a,b)=>b.count-a.count || a.firstReportedAt.localeCompare(b.firstReportedAt) || a.id-b.id);
  }
  function hide(adminId, commentId, reason = '') {
    const user = actor(adminId), id = numericId(commentId);
    if (typeof reason !== 'string' || [...reason].length > 100) throw new HttpError(400,'bad_reason');
    transaction(()=>{
      if (!db.prepare("UPDATE gimyo_comments SET hidden=1,hidden_by='admin' WHERE id=?").run(id).changes) throw new HttpError(404,'not_found');
      db.prepare("UPDATE reports SET status='actioned' WHERE comment_id=? AND status='open'").run(id);
      log(user,'hide',id,reason);
    });
  }
  function restore(adminId, commentId) {
    const user = actor(adminId), id = numericId(commentId);
    transaction(()=>{
      if (!db.prepare('UPDATE gimyo_comments SET hidden=0,hidden_by=NULL WHERE id=?').run(id).changes) throw new HttpError(404,'not_found');
      db.prepare("UPDATE reports SET status='dismissed' WHERE comment_id=? AND status='open'").run(id);
      log(user,'restore',id);
    });
  }
  function dismiss(adminId, reportId) {
    const user = actor(adminId), id = numericId(reportId);
    transaction(()=>{
      const row = db.prepare('SELECT comment_id FROM reports WHERE id=?').get(id);
      if (!row) throw new HttpError(404,'not_found');
      db.prepare("UPDATE reports SET status='dismissed' WHERE comment_id=? AND status='open'").run(row.comment_id);
      log(user,'dismiss',id);
    });
  }
  function hiddenComments() {
    return db.prepare(`${commentFields} WHERE c.hidden=1 ORDER BY c.created_at DESC,c.id DESC`).all().map(publicComment);
  }
  function audit(limit = 50) {
    const cap = Number.isInteger(Number(limit)) && Number(limit)>0 ? Math.min(Number(limit),200) : 50;
    return db.prepare('SELECT at,actor_email,action,target_id,detail FROM audit_log ORDER BY at DESC,id DESC LIMIT ?').all(cap)
      .map(r=>({at:r.at,actorEmail:r.actor_email,action:r.action,targetId:r.target_id,detail:r.detail}));
  }
  async function refresh(adminId) {
    const user = actor(adminId);
    if (!config.youtubeKey || config.fixture) throw new HttpError(409,'youtube_not_connected');
    let result;
    try { result = await collector.refresh(); }
    catch (error) {
      log(user,'refresh',null,`수집 실패 · 건너뜀 ${Number.isInteger(error?.skipped) ? error.skipped : 0}`);
      throw new HttpError(502,'youtube_refresh_failed');
    }
    log(user,'refresh',null,`수집 완료 · 건너뜀 ${result?.skipped || 0}`);
  }
  function videoId(id) {
    if (typeof id !== 'string' || !(config?.fixture?/^[A-Za-z0-9_-]{6,20}$/:/^[A-Za-z0-9_-]{11}$/).test(id)) throw new HttpError(400,'bad_video_id');
    return id;
  }
  function hideVideo(adminId, value) {
    const user=actor(adminId),id=videoId(value);
    transaction(()=>{
      const video=db.prepare('SELECT title,channel_name FROM videos WHERE id=?').get(id);
      db.prepare(`INSERT INTO hidden_videos(video_id,title,channel_name,hidden_at,hidden_by,hidden) VALUES(?,?,?,?,?,1)
        ON CONFLICT(video_id) DO UPDATE SET title=excluded.title,channel_name=excluded.channel_name,
        hidden_at=excluded.hidden_at,hidden_by=excluded.hidden_by,hidden=1 WHERE hidden_videos.hidden=0`)
        .run(id,video?.title||'',video?.channel_name||'',new Date(Number(now())).toISOString(),user.id);
      log(user,'video_hide',id);
      db.prepare("UPDATE video_reports SET status='actioned' WHERE video_id=? AND status='open'").run(id);
    });
  }
  function restoreVideo(adminId,value) {
    const user=actor(adminId),id=videoId(value);
    transaction(()=>{db.prepare('UPDATE hidden_videos SET hidden=0 WHERE video_id=?').run(id);log(user,'video_restore',id);});
  }
  function hiddenVideos() {
    return db.prepare('SELECT video_id AS id,title,channel_name AS channelName,hidden_at AS hiddenAt FROM hidden_videos WHERE hidden=1 ORDER BY hidden_at DESC,video_id').all();
  }
  function videoReports(status='open') {
    if(!['open','all'].includes(status))throw new HttpError(400,'bad_status');
    return db.prepare(`SELECT r.video_id AS videoId,coalesce(v.title,'') AS title,coalesce(v.channel_name,'') AS channelName,
      count(*) AS count,min(r.created_at) AS firstReportedAt,coalesce(h.hidden,0) AS hidden
      FROM video_reports r LEFT JOIN videos v ON v.id=r.video_id LEFT JOIN hidden_videos h ON h.video_id=r.video_id
      ${status==='open'?"WHERE r.status='open'":''} GROUP BY r.video_id ORDER BY count DESC,firstReportedAt,r.video_id`).all().map(r=>({...r,hidden:Boolean(r.hidden)}));
  }
  function dismissVideoReport(adminId,value) {
    const user=actor(adminId),id=videoId(value);
    transaction(()=>{db.prepare("UPDATE video_reports SET status='dismissed' WHERE video_id=? AND status='open'").run(id);log(user,'video_report_dismiss',id);});
  }
  return { reports,hide,restore,dismiss,hiddenComments,audit,refresh,hideVideo,restoreVideo,hiddenVideos,videoReports,dismissVideoReport };
}
module.exports = { adminGuard,createAdmin };
