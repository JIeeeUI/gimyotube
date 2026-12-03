const { HttpError } = require('./http');
const duplicate = error => [1555,2067].includes(error.errcode);
const AUTO_HIDE_REPORTS = 5;

function createComments({ db, picks, now = Date.now, rateLimit = { max:5, windowMs:60000 } }) {
  const writes = new Map();
  function requireUser(id) {
    if (!Number.isInteger(id) || !db.prepare('SELECT id FROM users WHERE id=?').get(id)) throw new HttpError(401,'login_required');
  }
  function commentId(value) {
    if (!/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value))) throw new HttpError(404,'not_found');
    return Number(value);
  }
  function create(userId, videoId, text) {
    requireUser(userId);
    if (typeof text !== 'string') throw new HttpError(400,'bad_text');
    text = text.trim();
    if (!text || [...text].length > 200 || /https?:\/\/|www\./i.test(text)) throw new HttpError(400,'bad_text');
    if (!picks.isCandidate(videoId)) throw new HttpError(400,'not_candidate');
    const time = Number(now());
    const recent = (writes.get(userId) || []).filter(at=>at > time - rateLimit.windowMs);
    if (recent.length >= rateLimit.max) throw new HttpError(429,'rate_limited');
    const createdAt = new Date(time).toISOString();
    const row = db.prepare('INSERT INTO gimyo_comments(user_id,video_id,text,created_at) VALUES(?,?,?,?) RETURNING id').get(userId,videoId,text,createdAt);
    recent.push(time); writes.set(userId,recent);
    return { id:row.id,text,createdAt };
  }
  function recommend(userId, id) {
    requireUser(userId); id = commentId(id);
    try {
      // The insert checks visibility and relies on the unique constraint for
      // duplicates; there is no pre-check of the recommendations table.
      const result = db.prepare(`INSERT INTO comment_recs(comment_id,user_id,created_at)
        SELECT id,?,? FROM gimyo_comments WHERE id=? AND hidden=0`).run(userId,new Date(Number(now())).toISOString(),id);
      if (!result.changes) throw new HttpError(404,'not_found');
    } catch (error) { if (duplicate(error)) throw new HttpError(409,'already_recommended'); throw error; }
    return { recommendCount:db.prepare('SELECT count(*) AS n FROM comment_recs WHERE comment_id=?').get(id).n };
  }
  function report(userId, id, reason = '') {
    requireUser(userId); id = commentId(id);
    if (typeof reason !== 'string' || [...reason].length > 100) throw new HttpError(400,'bad_reason');
    reason = reason.trim();
    db.exec('BEGIN IMMEDIATE');
    try {
      try {
        const result = db.prepare(`INSERT INTO reports(comment_id,user_id,reason,created_at)
          SELECT id,?,?,? FROM gimyo_comments WHERE id=? AND hidden=0`).run(userId,reason,new Date(Number(now())).toISOString(),id);
        if (!result.changes) throw new HttpError(404,'not_found');
      } catch (error) {
        if (!duplicate(error)) throw error;
        db.exec('COMMIT'); return;
      }
      const count = db.prepare("SELECT count(DISTINCT user_id) AS n FROM reports WHERE comment_id=? AND status='open'").get(id).n;
      if (count >= AUTO_HIDE_REPORTS) {
        const hidden = db.prepare("UPDATE gimyo_comments SET hidden=1,hidden_by='auto' WHERE id=? AND hidden=0").run(id);
        if (hidden.changes) db.prepare("INSERT INTO audit_log(actor_id,actor_email,action,target_id,detail,at) VALUES(NULL,'system','auto_hide',?,?,?)")
          .run(String(id),`신고 ${count}건`,new Date(Number(now())).toISOString());
      }
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  return { create, recommend, report, forget: userId => writes.delete(userId) };
}
module.exports = { createComments };
