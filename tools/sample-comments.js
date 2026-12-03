// 참고용 댓글 수집기 (읽기 전용, 공식 YouTube Data API v3).
// 사용: PowerShell에서 $env:YOUTUBE_API_KEY 를 설정한 뒤  node tools/sample-comments.js
// 결과: data/reference-comments.json (data/ 는 .gitignore 대상, 작성자 이름은 저장하지 않음)
// 정책: API로 받은 영상·댓글 정보는 30일 안에 갱신하거나 삭제해야 한다 (III.E.4.d).
// shortcut: 채널 이름 검색(search.list)은 정확히 일치하는 첫 결과만 쓴다. 틀리면 --channel-id=UC... 로 직접 지정.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

// 공백과 양쪽 따옴표를 걷어낸다(복사할 때 따라붙는 경우가 많다).
const KEY = (process.env.YOUTUBE_API_KEY || '').trim().replace(/^["'“”]+|["'“”]+$/g, '').trim();
if (!KEY) {
  console.error('YOUTUBE_API_KEY 환경변수가 없거나 비어 있어요. PowerShell에서 먼저 설정한 뒤 다시 실행하세요.');
  process.exit(1);
}
// 진단: 키 값은 출력하지 않고 길이와 모양만 알려 준다(보통 API 키는 39자이고 AIza 로 시작).
console.log(`키 확인: 길이 ${KEY.length}, 앞 4글자 ${KEY.startsWith('AIza') ? 'AIza(정상 모양)' : '다른 모양'}, 공백/따옴표 포함 ${/[\s"']/.test(KEY) ? '예' : '아니오'}`);
if (KEY.length !== 39 || !KEY.startsWith('AIza')) {
  console.error('주의: 일반적인 API 키 모양(39자, AIza로 시작)이 아니에요. 다른 종류의 값이 들어갔을 수 있어요.');
}

const NAMES = ['썸머썸머', '돌비공포라디오'];
const VIDEOS_PER_CHANNEL = 6;
// --channel-id=이름:UC... 형식 (예: --channel-id=썸머썸머:UCxxxx)
const OVERRIDE = Object.fromEntries(
  process.argv.slice(2)
    .filter((a) => a.startsWith('--channel-id=') && a.includes(':'))
    .map((a) => { const [n, ...rest] = a.slice('--channel-id='.length).split(':'); return [n, rest.join(':')]; })
);

async function api(endpoint, params) {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${endpoint}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  url.searchParams.set('key', KEY); // 헤더 방식은 401(required)이라 쿼리로 보낸다. 오류 메시지에는 URL을 쓰지 않는다.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const reason = body?.error?.errors?.[0]?.reason || body?.error?.status || 'unknown';
      const err = new Error(`${endpoint} 실패: HTTP ${res.status} (${reason})`);
      err.reason = reason;
      throw err;
    }
    return body;
  } finally {
    clearTimeout(timer);
  }
}

const TS = /(?:\d{1,2}:)?\d{1,2}:\d{2}/;
const LINK = /https?:\/\/|www\./i;

function shape(item) {
  const s = item.snippet.topLevelComment.snippet;
  const text = s.textOriginal ?? s.textDisplay ?? '';
  return {
    text,
    likeCount: s.likeCount ?? 0,
    replyCount: item.snippet.totalReplyCount ?? 0,
    publishedAt: s.publishedAt,
    hasTimestamp: TS.test(text),
    hasLink: LINK.test(text),
  };
}

async function comments(videoId, order, max) {
  try {
    const r = await api('commentThreads', {
      part: 'snippet', videoId, order, maxResults: max, textFormat: 'plainText',
    });
    return { list: (r.items || []).map(shape), disabled: false };
  } catch (e) {
    if (e.reason === 'commentsDisabled') return { list: [], disabled: true };
    return { list: [], disabled: false, error: e.message };
  }
}

async function findChannel(name) {
  if (OVERRIDE[name]) return { id: OVERRIDE[name], title: name, note: '직접 지정' };
  const r = await api('search', { part: 'snippet', type: 'channel', q: name, maxResults: 5, regionCode: 'KR' });
  const norm = (s) => s.replace(/\s+/g, '').toLowerCase();
  const cands = (r.items || []).map((i) => ({ id: i.snippet.channelId, title: i.snippet.channelTitle }));
  const hit = cands.find((c) => norm(c.title) === norm(name));
  if (!hit) {
    console.error(`'${name}' 와 이름이 정확히 같은 채널을 못 찾았어요. 후보:`);
    cands.forEach((c) => console.error(`  - ${c.title}  ${c.id}`));
    console.error(`맞는 채널이 있으면 --channel-id=${name}:UC... 로 지정해서 다시 실행하세요.`);
    return null;
  }
  return { ...hit, note: '이름 일치' };
}

async function main() {
  const out = { fetchedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 28 * 864e5).toISOString(), channels: [] };
  for (const name of NAMES) {
    const ch = await findChannel(name);
    if (!ch) continue;
    const info = await api('channels', { part: 'contentDetails', id: ch.id });
    const uploads = info.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
    if (!uploads) { console.error(`${name}: 업로드 목록을 못 찾았어요.`); continue; }
    const pl = await api('playlistItems', { part: 'contentDetails', playlistId: uploads, maxResults: VIDEOS_PER_CHANNEL });
    const ids = (pl.items || []).map((i) => i.contentDetails.videoId);
    const vids = ids.length
      ? await api('videos', { part: 'snippet,contentDetails,status', id: ids.join(',') })
      : { items: [] };
    const entry = { name, channelId: ch.id, matched: ch.note, videos: [] };
    for (const v of vids.items || []) {
      if (v.status?.madeForKids) { entry.videos.push({ id: v.id, skipped: 'madeForKids' }); continue; }
      const rel = await comments(v.id, 'relevance', 50);
      const rec = await comments(v.id, 'time', 30);
      entry.videos.push({
        id: v.id,
        title: v.snippet.title,
        duration: v.contentDetails.duration,
        publishedAt: v.snippet.publishedAt,
        tags: v.snippet.tags || [],
        commentsDisabled: rel.disabled,
        error: rel.error || rec.error,
        relevance: rel.list,
        recent: rec.list,
      });
    }
    out.channels.push(entry);
  }
  fs.mkdirSync('data', { recursive: true });
  const file = path.join('data', 'reference-comments.json');
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(`저장: ${file}  (30일 안에 지우거나 다시 받으세요: ${out.expiresAt.slice(0, 10)} 까지 권장)`);
  for (const c of out.channels) {
    console.log(`\n[${c.name}] ${c.channelId} (${c.matched})`);
    for (const v of c.videos) {
      if (v.skipped) { console.log(`  - ${v.id}: 제외(${v.skipped})`); continue; }
      const n = v.relevance.length;
      const ts = v.relevance.filter((x) => x.hasTimestamp).length;
      console.log(`  - ${v.title.slice(0, 30)} | 댓글 ${v.commentsDisabled ? '닫힘' : n + '개'} | 시각 포함 ${ts}`);
    }
  }
}

main().catch((e) => { console.error('실패:', e.message); process.exit(1); });
