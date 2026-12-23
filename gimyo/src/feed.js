const samples = require('../fixtures/videos.json');
const {isVlog} = require('./content-filter');
const {isShortVideo}=require('./short-video');
const {forRow,loadRules} = require('./tag-pipeline');
const channelProfiles = require('../default-channels');
const { createHash, randomInt } = require('node:crypto');
const DAY = 864e5;
const normalized = value => String(value).trim().toLowerCase();
const searchText = value => normalized(value).replace(/\s/g, '');
const normalizeTags = value => [...new Set((Array.isArray(value) ? value : [value]).map(tag=>searchText(tag).replace(/^#+/, '')).filter(Boolean))];
const matchesTag = (row, tag) => forRow(row).tags.some(t => searchText(t).replace(/^#/, '') === tag);
function array(value) {
  try { const result = JSON.parse(value); return Array.isArray(result) ? result : []; }
  catch { return []; }
}
function loadFixtures(db, { now = Date.now } = {}) {
  const fetchedAt = new Date(Number(now())).toISOString();
  db.exec('BEGIN');
  try {
    const save = db.prepare(`INSERT INTO videos(id,title,channel_id,channel_name,duration_sec,published_at,tags,made_for_kids,embeddable,fetched_at,fixture)
      VALUES(?,?,?,?,?,?,?,?,1,?,1) ON CONFLICT(id) DO UPDATE SET title=excluded.title,channel_id=excluded.channel_id,channel_name=excluded.channel_name,
      duration_sec=excluded.duration_sec,published_at=excluded.published_at,tags=excluded.tags,made_for_kids=excluded.made_for_kids,fetched_at=excluded.fetched_at WHERE videos.fixture=1`);
    for (const source of samples.videos) {
      const id = source.youtubeId || source.id;
      const duration = source.duration.split(':').reduce((sum, value) => sum * 60 + Number(value), 0);
      // The source has no publication date; null is represented by the fixed
      // sample snapshot date here, never by a fabricated live publication date.
      save.run(id, source.title, source.channel, source.channel, duration, '2026-11-30T00:00:00.000Z', JSON.stringify(source.tags),
        source.madeForKids === false ? 0 : source.madeForKids === true ? 1 : null, fetchedAt);
      if (db.prepare('SELECT fixture FROM videos WHERE id=?').get(id).fixture !== 1) continue;
      db.prepare('DELETE FROM yt_comments WHERE video_id=?').run(id);
      for (const [index, c] of source.comments.entries()) {
        const links = [];
        for (const m of c.text.matchAll(/(?<![\d:])(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?![\d:])/g)) {
          if (Number(m[2]) < 60 && Number(m[3]) < 60) links.push(Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]));
        }
        db.prepare('INSERT INTO yt_comments(id,video_id,text,like_count,time_links,fetched_at) VALUES(?,?,?,?,?,?)')
          .run(`fixture-${source.id}-${index}`, id, c.text, c.likeCount, JSON.stringify([...new Set(links)]), fetchedAt);
      }
    }
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  return [...samples.defaultChannels];
}
function createFeed({ db, defaultChannels = channelProfiles.map(c=>c.input), now = Date.now, fixture } = {}) {
  const source=row=>row.channel_name!==undefined?row:db.prepare('SELECT * FROM videos WHERE id=?').get(row.id)||row;
  const exclusions=()=>({
    hidden:new Set(db.prepare('SELECT video_id FROM hidden_videos WHERE hidden=1').all().map(r=>r.video_id)),
    playlist:new Set(db.prepare('SELECT video_id FROM excluded_playlist_videos WHERE fetched_at>=?').all(new Date(Number(now())-30*DAY).toISOString()).map(r=>r.video_id)),
  });
  const discoveryEligible=(row,excluded=exclusions())=>{
    const raw=source(row),result=forRow(raw);
    return !result.excluded&&!result.hidden&&!isVlog(raw.title)&&!excluded.hidden.has(row.id)&&!excluded.playlist.has(row.id);
  };
  const offVisible=row=>discoveryEligible(row)&&!forRow(source(row)).hardOnly;
  const eligible = row => row.made_for_kids === 0 && row.embeddable === 1
    && (fixture === undefined || row.fixture === Number(fixture))
    && (row.fixture === 1 || Date.parse(row.fetched_at) >= Number(now()) - 30 * DAY);
  function commentsFor(row, cached) {
    return (cached || db.prepare('SELECT id,text,time_links,like_count,fetched_at FROM yt_comments WHERE video_id=?').all(row.id))
      .filter(c => row.fixture === 1 || Date.parse(c.fetched_at) >= Number(now()) - 30 * DAY)
      .map(c => ({ ...c, links: array(c.time_links).filter(n => typeof n === 'number' && Number.isFinite(n) && n >= 0) }))
      .sort((a,b) => Number(b.links.length > 0) - Number(a.links.length > 0) || b.like_count - a.like_count || a.id.localeCompare(b.id))
      .map(c => ({ id: c.id, text: c.text, timeLinks: c.links }));
  }
  function video(row, comments) {
    const candidates = comments.filter(c => [...c.text].length <= 200);
    const selected = candidates.filter(c => c.timeLinks.length < 5).slice(0,2);
    if (selected.length < 2) selected.push(...candidates.filter(c => c.timeLinks.length >= 5).slice(0,1));
    return { id: row.id, title: row.title, channelId: row.channel_id, channelName: row.channel_name, durationSec: row.duration_sec,
      viewCount:Number.isSafeInteger(row.view_count)&&row.view_count>=0?row.view_count:null,
      publishedAt: row.published_at, tags: forRow(row).tags, comments: selected,
      noTimestampNote: !selected.some(c => c.timeLinks.length > 0) };
  }
  function visibleRows(userId = null, hard) {
    const excluded=exclusions();
    const own = userId === null ? [] : db.prepare('SELECT key,name,blocked,removed FROM user_channels WHERE user_id=?').all(userId);
    const hidden=new Set(userId===null?[]:db.prepare('SELECT video_id FROM user_hidden_videos WHERE user_id=?').all(userId).map(r=>r.video_id));
    const defaults = new Set(defaultChannels.map(normalized));
    if (!fixture) for (const input of defaultChannels) {
      const mapped = db.prepare('SELECT channel_id FROM default_channels WHERE input=?').get(input);
      if (mapped) defaults.add(normalized(mapped.channel_id));
    }
    const matches = (setting, row) => [setting.key, setting.name].some(value => normalized(value) === normalized(row.channel_id) || normalized(value) === normalized(row.channel_name));
    return db.prepare('SELECT * FROM videos WHERE made_for_kids=0 ORDER BY published_at DESC,id').all().filter(row => {
      if(hidden.has(row.id))return false;
      if (!discoveryEligible(row,excluded)) return false;
      if (hard === false && forRow(row).hardOnly) return false;
      if (!eligible(row) || own.some(s => (s.blocked || s.removed) && matches(s, row))) return false;
      if (!defaults.has(normalized(row.channel_id)) && !defaults.has(normalized(row.channel_name)) && !own.some(s => !s.blocked && !s.removed && matches(s, row))) return false;
      return true;
    });
  }
  function featuredTags(_unused, {userId = null,hard} = {}) {
    const rows = visibleRows(userId,hard);
    return loadRules().hard_mode_config[hard === false ? 'off' : 'on'].ui_filter_chips.filter(tag => rows.some(row => matchesTag(row,searchText(tag))));
  }
  function feedFor({ userId = null, tag = '', q = '', noShorts = false, limit = 60, shuffle = false, seed, hard, offset = 0 } = {}) {
    const selected = new Set(normalizeTags(tag));
    const keyword=searchText(q);
    const cap = Number.isInteger(Number(limit)) && Number(limit) > 0 ? Math.min(Number(limit), 100) : 60;
    const rows = visibleRows(userId,hard).filter(row => {
      if(selected.size && !forRow(row).tags.some(t=>selected.has(searchText(t).replace(/^#/, ''))))return false;
      if(keyword && ![row.title,row.channel_name].some(value=>searchText(value).includes(keyword)))return false;
      if(noShorts && isShortVideo(row))return false;
      return true;
    });
    if (shuffle) {
      if (seed !== undefined) {
        const ranks = new Map(rows.map(row => [row.id, createHash('sha256').update(seed + ':' + row.id).digest('hex')]));
        rows.sort((a,b) => ranks.get(a.id).localeCompare(ranks.get(b.id)) || a.id.localeCompare(b.id));
      } else {
        for (let i=rows.length-1;i>0;i--) { const j=randomInt(i+1); [rows[i],rows[j]]=[rows[j],rows[i]]; }
      }
    }
    const hasMore=offset+cap<rows.length;
    rows.splice(0,offset);
    rows.splice(cap);
    const byVideo=new Map(rows.map(row=>[row.id,[]]));
    if(rows.length)for(const c of db.prepare(`SELECT video_id,id,text,time_links,like_count,fetched_at FROM yt_comments WHERE video_id IN (${rows.map(()=>'?').join(',')})`).all(...rows.map(r=>r.id)))byVideo.get(c.video_id).push(c);
    const fetchedAt = fixture
      ? rows.map(r => r.fetched_at).sort()[0] ?? null
      : db.prepare("SELECT value FROM app_state WHERE key='full_collection_at'").get()?.value ?? null;
    const stale = !fixture && !(Date.parse(fetchedAt) > Number(now()) - 30 * 36e5); // daily 15:00 KST collection + margin for retries
    return { videos: rows.map(row => video(row, commentsFor(row,byVideo.get(row.id)))), hasMore, fetchedAt, stale };
  }
  function videoById(id) {
    const row = db.prepare('SELECT * FROM videos WHERE id=?').get(id);
    if (!row || !eligible(row)) return null;
    const comments = commentsFor(row);
    return { video: video(row, comments), comments: comments.slice(0,100) };
  }
  return { feedFor, videoById, featuredTags, offVisible, discoveryEligible };
}
module.exports = { createFeed, loadFixtures, normalizeTags };

