const fs = require('node:fs');
const path = require('node:path');

const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' });
const kstDate = (now) => fmt.format(now);

function createStore(filePath) {
  const empty = () => ({ good: Object.create(null), daily: Object.create(null) });
  let db = empty();
  try {
    const d = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
    if (isObj(d) && isObj(d.good) && isObj(d.daily)) db = { good: Object.assign(Object.create(null), d.good), daily: Object.assign(Object.create(null), d.daily) };
  } catch { /* missing or corrupt file: start empty */ }

  return {
    saveGood(videoId, result, now) {
      db.good[videoId] = { result, savedAt: now.toISOString() };
      const rows = (db.daily[videoId] ||= []).filter((r) => r.date !== kstDate(now));
      rows.push({ date: kstDate(now), topScore: result.moments[0]?.score ?? 0, commentCount: result.video.commentCount });
      db.daily[videoId] = rows;
      // shortcut: 파일 저장은 인스턴스 하나에서만 안전, 배포가 다중 인스턴스가 되면 DB로 교체
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const tmp = `${filePath}.tmp`; // write-then-rename keeps the last good file if the write fails
      fs.writeFileSync(tmp, JSON.stringify(db));
      fs.renameSync(tmp, filePath);
    },
    getGood: (videoId) => db.good[videoId] || null,
    dailyRows: (videoId) => db.daily[videoId] || [],
  };
}

module.exports = { kstDate, createStore };
