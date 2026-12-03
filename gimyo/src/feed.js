const samples = require('../fixtures/videos.json');
const {classifyContent,visibleInOff,isHardTagText} = require('./content-filter');
const channelProfiles = require('../default-channels');
const { createHash, randomInt } = require('node:crypto');
const DAY = 864e5;
const normalized = value => String(value).trim().toLowerCase();
const searchText = value => normalized(value).replace(/\s/g, '');
const matchesTag = (row, tag) => searchText(row.title).includes(tag) || array(row.tags).some(t => searchText(t).replace(/^#/, '') === tag);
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
function createFeed({ db, defaultChannels = ['돌비공포라디오','썸머썸머','기묘한 밤'], now = Date.now, fixture } = {}) {
  const channelKey=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/\s/g,'');
  const names=new Map(channelProfiles.map(c=>[channelKey(c.name),c.tone]));
  const inputs=new Map(channelProfiles.map(c=>[c.input,c.tone]));
  function channelTone(row) {
    const name=names.get(channelKey(row.channel_name??row.channelName));
    if(name)return name;
    const id=row.channel_id??row.channelId;
    if(inputs.has(id))return inputs.get(id);
    const mappings=db.prepare('SELECT input FROM default_channels WHERE channel_id=?').all(id);
    return mappings.map(m=>inputs.get(m.input)).find(Boolean);
  }
  const discoveryEligible=row=>!db.prepare('SELECT 1 FROM hidden_videos WHERE video_id=? AND hidden=1').get(row.id)&&classifyContent(row)!=='non_horror'&&!db.prepare('SELECT 1 FROM excluded_playlist_videos WHERE video_id=? AND fetched_at>=? LIMIT 1').get(row.id,new Date(Number(now())-30*DAY).toISOString());
  const offVisible=row=>discoveryEligible(row)&&visibleInOff(row,channelTone(row));
  const eligible = row => row.made_for_kids === 0 && row.embeddable === 1
    && (fixture === undefined || row.fixture === Number(fixture))
    && (row.fixture === 1 || Date.parse(row.fetched_at) >= Number(now()) - 30 * DAY);
  function commentsFor(row) {
    return db.prepare('SELECT id,text,time_links,like_count,fetched_at FROM yt_comments WHERE video_id=?').all(row.id)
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
      publishedAt: row.published_at, tags: array(row.tags).filter(t => typeof t === 'string'), comments: selected,
      noTimestampNote: !selected.some(c => c.timeLinks.length > 0) };
  }
  function visibleRows(userId = null, hard) {
    const own = userId === null ? [] : db.prepare('SELECT key,name,blocked,removed FROM user_channels WHERE user_id=?').all(userId);
    const defaults = new Set(defaultChannels.map(normalized));
    if (!fixture) for (const input of defaultChannels) {
      const mapped = db.prepare('SELECT channel_id FROM default_channels WHERE input=?').get(input);
      if (mapped) defaults.add(normalized(mapped.channel_id));
    }
    const matches = (setting, row) => [setting.key, setting.name].some(value => normalized(value) === normalized(row.channel_id) || normalized(value) === normalized(row.channel_name));
    return db.prepare('SELECT * FROM videos WHERE made_for_kids=0 ORDER BY published_at DESC,id').all().filter(row => {
      if (!discoveryEligible(row)) return false;
      if (hard === false && !offVisible(row)) return false;
      if (!eligible(row) || own.some(s => (s.blocked || s.removed) && matches(s, row))) return false;
      if (!defaults.has(normalized(row.channel_id)) && !defaults.has(normalized(row.channel_name)) && !own.some(s => !s.blocked && !s.removed && matches(s, row))) return false;
      return true;
    });
  }
  function featuredTags(tags, {userId = null,hard} = {}) {
    const rows = visibleRows(userId,hard);
    return tags.filter(tag => (hard !== false || !isHardTagText(tag)) && rows.some(row => matchesTag(row,searchText(tag).replace(/^#/,''))));
  }
  function feedFor({ userId = null, tag = '', limit = 60, shuffle = false, seed, hard, offset = 0 } = {}) {
    const needle = searchText(tag).replace(/^#/, '');
    const cap = Number.isInteger(Number(limit)) && Number(limit) > 0 ? Math.min(Number(limit), 100) : 60;
    const rows = visibleRows(userId,hard).filter(row => !needle || matchesTag(row,needle));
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
    return { videos: rows.map(row => video(row, commentsFor(row))), hasMore,
      fetchedAt: rows.length ? rows.map(r => r.fetched_at).sort()[0] : null,
      stale: rows.some(r => r.fixture === 0 && Date.parse(r.fetched_at) <= Number(now()) - DAY) };
  }
  function videoById(id) {
    const row = db.prepare('SELECT * FROM videos WHERE id=?').get(id);
    if (!row || !eligible(row)) return null;
    const comments = commentsFor(row);
    return { video: video(row, comments), comments: comments.slice(0,100) };
  }
  return { feedFor, videoById, featuredTags, offVisible, discoveryEligible };
}
module.exports = { createFeed, loadFixtures };

