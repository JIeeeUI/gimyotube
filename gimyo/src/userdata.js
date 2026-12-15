const { HttpError } = require('./http');
const norm = value => String(value).trim().toLowerCase();

function createUserData({ db, youtube, feed, collector, config = { defaultChannels: [], fixture: false }, now = Date.now }) {
  const attempts = new Map(), channelQueues = new Map();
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
  function strictVideoId(id) {
    if (typeof id !== 'string' || !(config.fixture?/^[A-Za-z0-9_-]{6,20}$/:/^[A-Za-z0-9_-]{11}$/).test(id)) throw new HttpError(400,'bad_video_id');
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
    const hiddenVideos=db.prepare(`SELECT h.video_id AS videoId,coalesce(v.title,'') AS title,
      coalesce(v.channel_name,'') AS channelName,h.hidden_at AS hiddenAt
      FROM user_hidden_videos h LEFT JOIN videos v ON v.id=h.video_id WHERE h.user_id=? ORDER BY h.hidden_at DESC,h.video_id`).all(id);
    return { bookmarks, hiddenVideos, ...channelState(id) };
  }
  function hideVideo(id,video) {
    requireUser(id);strictVideoId(video);
    const { changes } = db.prepare(`INSERT INTO user_hidden_videos(user_id,video_id,hidden_at)
      SELECT ?,?,? WHERE (SELECT count(*) FROM user_hidden_videos WHERE user_id=?) < 1000
      ON CONFLICT(user_id,video_id) DO NOTHING`).run(id,video,new Date(Number(now())).toISOString(),id);
    if (!changes && !db.prepare('SELECT 1 FROM user_hidden_videos WHERE user_id=? AND video_id=?').get(id,video)) {
      throw new HttpError(409,'hidden_limit');
    }
  }
  function unhideVideo(id,video) {
    requireUser(id);strictVideoId(video);db.prepare('DELETE FROM user_hidden_videos WHERE user_id=? AND video_id=?').run(id,video);
  }
  function reportVideo(id,video) {
    requireUser(id);strictVideoId(video);
    const time=Number(now()),day=864e5,start=Math.floor((time+9*3600e3)/day)*day-9*3600e3;
    db.exec('BEGIN IMMEDIATE');
    try {
      if(!db.prepare('SELECT 1 FROM video_reports WHERE user_id=? AND video_id=?').get(id,video)) {
        const count=db.prepare('SELECT count(*) n FROM video_reports WHERE user_id=? AND created_at>=? AND created_at<?').get(id,new Date(start).toISOString(),new Date(start+day).toISOString()).n;
        if(count>=30)throw new HttpError(429,'rate_limited');
        db.prepare('INSERT INTO video_reports(user_id,video_id,created_at) VALUES(?,?,?)').run(id,video,new Date(time).toISOString());
      }
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
  }
  function addBookmark(id, video) {
    requireUser(id); videoId(video);
    const { changes } = db.prepare(`INSERT INTO bookmarks(user_id,video_id,position,saved_at)
      SELECT ?,?,coalesce(max(position),-1)+1,? FROM bookmarks WHERE user_id=? HAVING count(*) < 500
      ON CONFLICT(user_id,video_id) DO NOTHING`).run(id,video,new Date(Number(now())).toISOString(),id);
    if (!changes && !db.prepare('SELECT 1 FROM bookmarks WHERE user_id=? AND video_id=?').get(id,video)) {
      throw new HttpError(409,'bookmark_limit');
    }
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
    const deadline = Number(now()) + 20000;
    const job=(channelQueues.get(id)||Promise.resolve()).then(()=>addChannelOnce(id,input));
    const tail=job.catch(()=>{}).finally(()=>{if(channelQueues.get(id)===tail)channelQueues.delete(id);});
    channelQueues.set(id,tail);
    const result = await job;
    if (result.created) {
      // Only the response wait expires. The collector keeps its queued job.
      let timer;
      try {
        await Promise.race([
          collector.collectChannel(result.channel.key),
          new Promise(resolve => { timer = setTimeout(resolve, Math.max(0, deadline - Number(now()))); }),
        ]);
      } catch { /* Keep the channel: the next full collection will retry it. */ }
      finally { clearTimeout(timer); }
    }
    return result;
  }
  async function addChannelOnce(id, input) {
    requireUser(id); input = inputText(input);
    const current=channelState(id).myChannels;
    const alias=db.prepare('SELECT channel_id FROM channel_aliases WHERE input=?').get(norm(input));
    const existingInput=current.find(c=>same(c,{key:alias?.channel_id||input,name:input}));
    if(existingInput){
      const channel={key:existingInput.key,name:existingInput.name};
      writeSetting(id,channel,{blocked:0,removed:0});return {channel,created:false};
    }
    const defaultInput=defaultList(settings(id)).find(c=>same(c,{key:alias?.channel_id||input,name:input}));
    if(defaultInput){
      const channel={key:defaultInput.key,name:defaultInput.name};
      writeSetting(id,channel,{blocked:0,removed:0});return {channel,created:false};
    }
    if(current.filter(c=>!c.isDefault).length>=30)throw new HttpError(409,'channel_limit');
    const time=Number(now()),day=Math.floor((time+9*3600e3)/864e5);
    const recent=(attempts.get(id)||[]).filter(at=>Math.floor((at+9*3600e3)/864e5)===day||at>time-60000);
    if(recent.filter(at=>at>time-60000).length>=5||recent.filter(at=>Math.floor((at+9*3600e3)/864e5)===day).length>=30)throw new HttpError(429,'rate_limited');
    recent.push(time);attempts.set(id,recent);
    let channel;
    if (config.fixture) channel = {key:norm(input),name:input};
    else {
      try { const found = await youtube.resolveChannel(input); channel = {key:found.channelId,name:found.title}; }
      catch { throw new HttpError(422,'channel_not_found'); }
    }
    requireUser(id);
    if(!config.fixture)db.prepare('INSERT INTO channel_aliases(input,channel_id) VALUES(?,?) ON CONFLICT(input) DO UPDATE SET channel_id=excluded.channel_id').run(norm(input),channel.key);
    const existing = channelState(id).myChannels.some(c=>same(c,channel));
    transaction(()=>{
      // Replace a name-based tombstone when a resolved canonical ID is added.
      for (const row of settings(id)) if (row.key !== channel.key && same(row,channel)) db.prepare('DELETE FROM user_channels WHERE user_id=? AND key=?').run(id,row.key);
      writeSetting(id,channel,{blocked:0,removed:0});
    });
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
      for (const table of ['user_hidden_videos','video_reports','bookmarks','user_channels','picks','comment_recs','reports','gimyo_comments','sessions']) db.prepare(`DELETE FROM ${table} WHERE user_id=?`).run(id);
      db.prepare('DELETE FROM users WHERE id=?').run(id);
    });
    attempts.delete(id);
  }
  return { state, addBookmark, removeBookmark, reorder, addChannel, removeChannel, block, unblock, resetChannels, deleteAccount,hideVideo,unhideVideo,reportVideo };
}
module.exports = { createUserData };
