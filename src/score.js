const { parseTimestamps } = require('./parse');

const SEG_SEC = 10;
const CLIP_SEC = 30;
const REACTION = /ㅋ{2,}|ㄷ{2,}|😂|🤣|ㅎ{2,}/;

function scoreSegments(comments, durationSec) {
  const segs = [];
  for (let s = 0; s < durationSec; s += SEG_SEC) {
    segs.push({ start: s, end: Math.min(s + SEG_SEC, durationSec), score: 0 });
  }
  for (const c of comments) {
    const w = 1 + Math.log1p(c.likes || 0) + (REACTION.test(c.text) ? 0.5 : 0);
    // shortcut: 타임스탬프 없는 댓글은 위치를 몰라 제외, 영상 자막 분석이 필요해지면 확장
    for (const t of parseTimestamps(c.text, durationSec)) segs[Math.floor(t / SEG_SEC)].score += w;
  }
  return segs;
}

function topMoments(segs, n) {
  return segs.filter((s) => s.score > 0).sort((a, b) => b.score - a.score || a.start - b.start).slice(0, n);
}

function clipCandidates(segs, durationSec, n) {
  const clips = [];
  for (const s of topMoments(segs, segs.length)) {
    if (clips.length >= n) break;
    const len = Math.min(CLIP_SEC, durationSec);
    const start = Math.max(0, Math.min(Math.round((s.start + s.end) / 2 - len / 2), durationSec - len));
    const end = start + len;
    if (clips.some((c) => start < c.end && c.start < end)) continue;
    clips.push({ start, end, score: s.score });
  }
  return clips;
}

module.exports = { scoreSegments, topMoments, clipCandidates, SEG_SEC, CLIP_SEC };
