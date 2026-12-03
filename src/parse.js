const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);
const ID = /^[\w-]{11}$/;

function extractVideoId(input) {
  let u;
  try { u = new URL(String(input).trim()); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol) || !HOSTS.has(u.hostname)) return null;
  let id = null;
  if (u.hostname === 'youtu.be') id = u.pathname.split('/')[1];
  else if (u.pathname === '/watch') id = u.searchParams.get('v');
  else {
    const m = u.pathname.match(/^\/(shorts|live)\/([^/]+)/);
    id = m && m[2];
  }
  return id && ID.test(id) ? id : null;
}

function parseTimestamps(text, durationSec) {
  const out = [];
  for (const m of String(text).matchAll(/(?<![\d:])(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?![\d:])/g)) {
    const h = m[1] ? +m[1] : 0, min = +m[2], s = +m[3];
    if (s >= 60 || min >= 60) continue;
    const t = h * 3600 + min * 60 + s;
    if (t < durationSec) out.push(t);
  }
  return out;
}

module.exports = { extractVideoId, parseTimestamps };
