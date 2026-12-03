const { HttpError } = require('./http');
const norm = value => String(value).trim().toLowerCase();

function createUserData({ db, youtube, feed, collector, config = { defaultChannels: [], fixture: false }, now = Date.now }) {
  function requireUser(id) {
    if (!Number.isInteger(id) || !db.prepare('SELECT id FROM users WHERE id=?').get(id)) throw new HttpError(401, 'login_required');
  }
  function inputText(value) {
    if (typeof value !== 'string' || !value.trim() || value.length > 500) throw new HttpError(400, 'bad_channel');
    return value.trim();
  }
  function videoId(id) {
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{6,20}$/.test(id)) throw new HttpError(400, 'bad_id');
  }
  function transaction(work) {
    db.exec('BEGIN');
    try { const result = work(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  const settings = id => db.prepare('SELECT * FROM user_channels WHERE user_id=? ORDER BY rowid').all(id);
  function info(input, own) {
    if (!config.fixture) {
      const mapped = db.prepare('SELECT d.channel_id AS key,c.name FROM default_channels d LEFT JOIN channels c ON c.id=d.channel_id WHERE d.input=?').get(input);
      if (mapped) return {key:mapped.key,name:mapped.name || input};
    }
    const found = own.find(c => norm(c.key) === norm(input) || norm(c.name) === norm(input));
    if (found) return { key: found.key, name: found.name };
    const cached = db.prepare('SELECT id,name FROM channels WHERE id=? OR lower(name)=?').get(input, norm(input));
    if (cached) return { key: cached.id, name: cached.name };
    const name = config.defaultChannels.find(c => norm(c) === norm(input)) || input;
    return { key: /^UC[A-Za-z0-9_-]+$/.test(name) ? name : norm(name), name:config.defaultChannelNames?.[name] || name };
  }
  function defaultList(own) {
    return config.defaultChannels.map(name => ({ ...info(name, own), isDefault: true }));
  }
  const same = (a,b) => norm(a.key) === norm(b.key) || norm(a.name) === norm(b.name);
  function channelState(id) {
    const own = settings(id), defaults = defaultList(own), channels = new Map();
    for (const c of defaults) if (!own.some(s => same(s,c) && (s.blocked || s.removed))) channels.set(c.key,c);
    for (const c of own) if (!c.blocked && !c.removed) channels.set(c.key, { key:c.key, name:c.name, isDefault:defaults.some(d=>same(d,c)) });
    return { myChannels: [...channels.values()], blockedChannels: own.filter(c=>c.blocked).map(c=>({key:c.key,name:c.name})) };
  }
  function writeSetting(id, channel, { blocked, removed }) {
    const isDefault = defaultList(settings(id)).some(d=>same(d,channel));
    db.prepare(`INSERT INTO user_channels(user_id,key,name,is_default,blocked,removed) VALUES(?,?,?,?,?,?)
      ON CONFLICT(user_id,key) DO UPDATE SET name=excluded.name,is_default=excluded.is_default,blocked=excluded.blocked,removed=excluded.removed`)
      .run(id,channel.key,channel.name,Number(isDefault),blocked,removed);
  }
  function state(id) {
    requireUser(id);
    const bookmarks = db.prepare('SELECT video_id,saved_at FROM bookmarks WHERE user_id=? ORDER BY position,video_id').all(id)
      .map(row=>({videoId:row.video_id,savedAt:row.saved_at,video:feed.videoById(row.video_id)?.video ?? null}));
    return { bookmarks, ...channelState(id) };
  }
  function addBookmark(id, video) {
    requireUser(id); videoId(video);
    db.prepare(`INSERT INTO bookmarks(user_id,video_id,position,saved_at)
      SELECT ?,?,coalesce(max(position),-1)+1,? FROM bookmarks WHERE user_id=?
      ON CONFLICT(user_id,video_id) DO NOTHING`).run(id,video,new Date(Number(now())).toISOString(),id);
  }
  function removeBookmark(id, video) {
    requireUser(id); videoId(video); db.prepare('DELETE FROM bookmarks WHERE user_id=? AND video_id=?').run(id,video);
  }
  function reorder(id, ids) {
    requireUser(id);
    const current = db.prepare('SELECT video_id FROM bookmarks WHERE user_id=?').all(id).map(r=>r.video_id);
    if (!Array.isArray(ids) || ids.length !== current.length || new Set(ids).size !== ids.length || ids.some(v=>!current.includes(v))) throw new HttpError(400,'bad_order');
    transaction(()=>{ const set = db.prepare('UPDATE bookmarks SET position=? WHERE user_id=? AND video_id=?'); ids.forEach((v,i)=>set.run(i,id,v)); });
  }
  async function addChannel(id, input) {
    requireUser(id); input = inputText(input);
    let channel;
    if (config.fixture) channel = {key:norm(input),name:input};
    else {
      try { const found = await youtube.resolveChannel(input); channel = {key:found.channelId,name:found.title}; }
      catch { throw new HttpError(422,'channel_not_found'); }
    }
    requireUser(id);
    const existing = channelState(id).myChannels.some(c=>same(c,channel));
    transaction(()=>{
      // Replace a name-based tombstone when a resolved canonical ID is added.
      for (const row of settings(id)) if (row.key !== channel.key && same(row,channel)) db.prepare('DELETE FROM user_channels WHERE user_id=? AND key=?').run(id,row.key);
      writeSetting(id,channel,{blocked:0,removed:0});
    });
    if (!config.fixture) {
      try { await collector.collectChannel(channel.key); }
      catch { /* Keep the channel: the next full collection will retry it. */ }
    }
    return { channel, created: !existing && !config.fixture };
  }
  function removeChannel(id, key) {
    requireUser(id); const own = settings(id), c = info(inputText(key),own);
    const row = own.find(r=>same(r,c)); writeSetting(id,c,{blocked:row?.blocked || 0,removed:1});
  }
  function block(id, channel) {
    requireUser(id); const c = info(inputText(channel),settings(id)); writeSetting(id,c,{blocked:1,removed:1});
  }
  function unblock(id, key) {
    requireUser(id); const own = settings(id), c = info(inputText(key),own);
    const row = own.find(r=>same(r,c));
    if (row?.blocked) writeSetting(id,c,{blocked:0,removed:1});
  }
  function resetChannels(id) {
    requireUser(id); db.prepare('DELETE FROM user_channels WHERE user_id=?').run(id);
  }
  function deleteAccount(id) {
    requireUser(id);
    transaction(()=>{
      for (const table of ['bookmarks','user_channels','picks','comment_recs','reports','gimyo_comments','sessions']) db.prepare(`DELETE FROM ${table} WHERE user_id=?`).run(id);
      db.prepare('DELETE FROM users WHERE id=?').run(id);
    });
  }
  return { state, addBookmark, removeBookmark, reorder, addChannel, removeChannel, block, unblock, resetChannels, deleteAccount };
}
module.exports = { createUserData };
