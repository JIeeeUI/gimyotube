const { AppError } = require('./youtube');
const { logError } = require('./safe-errors');
const { createHash } = require('node:crypto');
const {runPipeline,loadRules}=require('./tag-pipeline');
const exclusionProfiles = require('../default-channels').filter(c=>c.excludedPlaylistId);
const DAY = 864e5;
// Full collection is due once per day at 15:00 KST (06:00 UTC), shortly before the YouTube quota resets (16-17h KST),
// so a quota failure is retried successfully soon after.
const lastDueTime = ms => Math.floor((ms - 6 * 36e5) / DAY) * DAY + 6 * 36e5;
class LoggedStorageError extends AppError {}
const flag = value => value === true ? 1 : value === false ? 0 : null;

function createCollector({ db, youtube, config, now = Date.now, defaultChannels = config.defaultChannels }) {
  const signature = inputs => createHash('sha256').update(JSON.stringify({
    channels:[...inputs].sort(),
    excludedPlaylists:exclusionProfiles.map(c=>[c.input,c.excludedPlaylistId]).sort(),
  })).digest('hex');
  const state = key => db.prepare('SELECT value FROM app_state WHERE key=?').get(key)?.value;
  function needsRefresh() {
    const at = state('full_collection_at');
    const previous=state('default_channels_signature'),current=signature(defaultChannels);
    let known;try{known=JSON.parse(state('collection_inputs'));}catch{}
    const playlistState=JSON.stringify(exclusionProfiles.map(c=>[c.input,c.excludedPlaylistId]).sort());
    const compatible=previous===current || previous===signature([...defaultChannels,...require('../default-channels').retiredInputs]) ||
      (Array.isArray(known)&&defaultChannels.every(input=>known.includes(input))&&state('collection_playlists')===playlistState);
    if(compatible){
      const save=db.prepare('INSERT INTO app_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
      if(previous!==current)save.run('default_channels_signature',current);
      if(!known||previous!==current) { save.run('collection_inputs',JSON.stringify(defaultChannels));save.run('collection_playlists',playlistState); }
    }
    return !compatible ||
      !at || !Number.isFinite(Date.parse(at)) || Date.parse(at) < lastDueTime(Number(now()));
  }
  let pending = null;
  let queue = Promise.resolve();
  const channelJobs = new Map();
  function rollback(error) {
    logError(error);
    if (db.isTransaction) db.exec('ROLLBACK');
    throw new LoggedStorageError('internal');
  }
  function purgeExpired() {
    const cutoff = new Date(Number(now()) - 30 * DAY).toISOString();
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM yt_comments WHERE fetched_at < ? AND video_id IN (SELECT id FROM videos WHERE fixture=0)').run(cutoff);
      db.prepare('DELETE FROM videos WHERE fetched_at < ? AND fixture=0').run(cutoff);
      db.prepare('DELETE FROM channels WHERE fetched_at < ?').run(cutoff);
      db.prepare('DELETE FROM excluded_playlist_videos WHERE fetched_at < ?').run(cutoff);
      db.exec('COMMIT');
    } catch (error) {
      rollback(error);
    }
  }
  async function collect(inputs, fullRefresh) {
    const collectedSignature = fullRefresh ? signature(defaultChannels) : null;
    const start = youtube.stats.calls;
    let skipped = 0;
    try {
      purgeExpired();
      const channels = new Map(), ids = new Set(), comments = new Map();
      const mappings = new Map();
      for (const input of new Set(inputs)) {
        try {
        if(require('../default-channels').retiredInputs.includes(input)||runPipeline({channelName:input,title:'',tags:[]}).excluded)continue;
        const mapped=db.prepare('SELECT d.channel_id,c.name,c.uploads_playlist_id FROM default_channels d LEFT JOIN channels c ON c.id=d.channel_id WHERE d.input=?').get(input);
        const channel = mapped?.uploads_playlist_id
          ? {channelId:mapped.channel_id,title:mapped.name,uploadsPlaylistId:mapped.uploads_playlist_id}
          : await youtube.resolveChannel(mapped?.channel_id || input);
        if(runPipeline({channelName:channel.title,title:'',tags:[]}).excluded)continue;
        if (defaultChannels.includes(input)) mappings.set(input, channel.channelId);
        if (channels.has(channel.channelId)) continue;
        const uploads = await youtube.listUploadIds(channel.uploadsPlaylistId, 30);
        channels.set(channel.channelId, channel);
        for (const id of uploads) ids.add(id);
        } catch (error) {
          if (error instanceof AppError && ['channel_not_found','schema'].includes(error.kind)) { skipped++; continue; }
          throw error;
        }
      }
      if (!channels.size && skipped) { const error = new AppError('channel_not_found'); throw error; }
      const exclusions=new Map();let incomplete=false;
      if (!config.fixture) for(const profile of exclusionProfiles) {
        const mapped=db.prepare('SELECT channel_id FROM default_channels WHERE input=?').get(profile.input)?.channel_id;
        const normalize=s=>String(s).normalize('NFKC').toLowerCase().replace(/\s/g,'');
        const included=inputs.includes(profile.input)||[...channels.values()].some(c=>normalize(c.title)===normalize(profile.name)||c.channelId===profile.input||c.channelId===mapped);
        if (!included) continue;
        try { exclusions.set(profile.excludedPlaylistId,await youtube.listPlaylistIds(profile.excludedPlaylistId)); }
        catch (error) {
          const kind=new AppError(error instanceof AppError?error.kind:'internal').kind;
          console.error(`재생목록 제외 목록 조회 실패(${kind})`);
          if (!db.prepare('SELECT 1 FROM excluded_playlist_videos WHERE playlist_id=? LIMIT 1').get(profile.excludedPlaylistId)) incomplete=true;
        }
      }
      const videos = (await youtube.getVideos([...ids])).filter(v=>!runPipeline(v).excluded);
      const recent=new Set(db.prepare(`SELECT v.id FROM videos v LEFT JOIN comment_fetches f ON f.video_id=v.id
        WHERE coalesce(f.fetched_at,(SELECT max(c.fetched_at) FROM yt_comments c WHERE c.video_id=v.id)) > ?`).all(new Date(Number(now())-DAY).toISOString()).map(r=>r.id));
      const jobs=videos.filter(v=>!recent.has(v.id)),completed=new Set();let cursor=0,fatal;
      async function worker(){
        while(!fatal&&cursor<jobs.length){
          const video=jobs[cursor++];
          try {
            const staged=[];
            for(const [order,max] of [['relevance',50],['time',30]]){
              if(fatal)return;
              staged.push(...await youtube.getComments(video.id,{order,max}));
            }
            for(const comment of staged)comments.set(comment.id,comment);
            completed.add(video.id);
          }catch(error){
            if(error instanceof AppError&&['quota','auth'].includes(error.kind))fatal=error;
            // Incomplete fetches keep both the cached comments and their old timestamp.
          }
        }
      }
      await Promise.all(Array.from({length:Math.min(3,jobs.length)},()=>worker()));
      if(fatal)throw fatal;
      // Stage the whole fetch first: a late upstream failure preserves live cache.
      const fetchedAt = new Date(Number(now())).toISOString();
      db.exec('BEGIN');
      try {
        const saveChannel = db.prepare('INSERT INTO channels(id,name,uploads_playlist_id,fetched_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,uploads_playlist_id=excluded.uploads_playlist_id,fetched_at=excluded.fetched_at');
        for (const c of channels.values()) saveChannel.run(c.channelId, c.title, c.uploadsPlaylistId, fetchedAt);
        for (const [input,id] of mappings) if (channels.has(id)) db.prepare('INSERT INTO default_channels(input,channel_id) VALUES(?,?) ON CONFLICT(input) DO UPDATE SET channel_id=excluded.channel_id').run(input,id);
        const saveVideo = db.prepare(`INSERT INTO videos(id,channel_id,channel_name,title,duration_sec,published_at,tags,made_for_kids,embeddable,fetched_at,view_count,fixture)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,0) ON CONFLICT(id) DO UPDATE SET channel_id=excluded.channel_id,channel_name=excluded.channel_name,title=excluded.title,
          duration_sec=excluded.duration_sec,published_at=excluded.published_at,tags=excluded.tags,made_for_kids=excluded.made_for_kids,embeddable=excluded.embeddable,fetched_at=excluded.fetched_at,view_count=excluded.view_count,fixture=0`);
        const returned = new Set(videos.map(v => v.id));
        for (const id of ids) if (!returned.has(id)) db.prepare('DELETE FROM videos WHERE id=? AND fixture=0').run(id);
        for (const v of videos) {
          saveVideo.run(v.id,v.channelId,v.channelName,v.title,v.durationSec,v.publishedAt,JSON.stringify(v.tags),flag(v.madeForKids),flag(v.embeddable),fetchedAt,Number.isSafeInteger(v.viewCount)&&v.viewCount>=0?v.viewCount:null);
          const result=runPipeline(v);
          db.prepare('UPDATE videos SET standard_tags=?,hard_only=?,pipeline_hidden=?,rules_version=? WHERE id=?')
            .run(JSON.stringify(result.tags),Number(result.hardOnly),Number(result.hidden),loadRules().meta.version,v.id);
          if (completed.has(v.id)) {
            db.prepare('DELETE FROM yt_comments WHERE video_id=?').run(v.id);
            db.prepare('INSERT INTO comment_fetches(video_id,fetched_at) VALUES(?,?) ON CONFLICT(video_id) DO UPDATE SET fetched_at=excluded.fetched_at').run(v.id,fetchedAt);
          }
        }
        const saveComment = db.prepare('INSERT INTO yt_comments(id,video_id,text,like_count,time_links,fetched_at) VALUES(?,?,?,?,?,?)');
        for (const c of comments.values()) saveComment.run(c.id,c.videoId,c.text,c.likeCount,JSON.stringify(c.timeLinks),fetchedAt);
        for (const [playlistId,videoIds] of exclusions) {
          db.prepare('DELETE FROM excluded_playlist_videos WHERE playlist_id=?').run(playlistId);
          const save=db.prepare('INSERT INTO excluded_playlist_videos(playlist_id,video_id,fetched_at) VALUES(?,?,?)');
          for(const id of new Set(videoIds))save.run(playlistId,id,fetchedAt);
        }
        if (fullRefresh && !incomplete) {
          // Save the full-run marker atomically with the cache. Skipped channels
          // must not make a completed run stale again on process restart.
          const saveState = db.prepare('INSERT INTO app_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
          saveState.run('default_channels_signature',collectedSignature);
          saveState.run('full_collection_at',fetchedAt);
          saveState.run('collection_inputs',JSON.stringify(defaultChannels));
          saveState.run('collection_playlists',JSON.stringify(exclusionProfiles.map(c=>[c.input,c.excludedPlaylistId]).sort()));
        }
        db.exec('COMMIT');
      } catch (error) {
        rollback(error);
      }
      return { skipped, videos: videos.length, comments: comments.size, stats: { calls: youtube.stats.calls - start },...(incomplete?{incomplete:true}:{}) };
    } catch (error) {
      if (!(error instanceof LoggedStorageError)) logError(error);
      const safe = new AppError(error instanceof AppError ? error.kind : 'internal');
      safe.skipped = skipped;
      safe.stats = { calls: youtube.stats.calls - start };
      throw safe;
    }
  }
  function enqueue(job) {
    const next = queue.then(job);
    queue = next.catch(() => {});
    return next;
  }
  function refresh() {
    if (!pending) pending = enqueue(() => {
      const personal = db.prepare('SELECT DISTINCT key FROM user_channels WHERE removed=0 AND blocked=0').all().map(row => row.key);
      return collect([...defaultChannels, ...personal], true);
    }).finally(() => { pending = null; });
    return pending;
  }
  function collectChannel(input) {
    if (!channelJobs.has(input)) channelJobs.set(input, enqueue(() => collect([input], false)).finally(() => channelJobs.delete(input)));
    return channelJobs.get(input);
  }
  async function ensureFresh() {
    purgeExpired();
    if (!needsRefresh()) return { videos: 0, comments: 0, stats: { calls: 0 } };
    return refresh();
  }
  return { refresh, collectChannel, purgeExpired, ensureFresh, get needsRefresh(){return needsRefresh();} };
}
module.exports = { createCollector };
