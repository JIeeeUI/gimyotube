const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { extractVideoId, parseTimestamps } = require('./src/parse');
const { scoreSegments, topMoments, clipCandidates } = require('./src/score');
const { fetchVideo, AppError } = require('./src/youtube');
const { createStore } = require('./src/store');
const { explainMoments } = require('./src/ai');

const MAX_COMMENTS = 1000;
const TOP_N = 5;
const CLIP_N = 3;
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

const ERRORS = {
  timeout: { message: '유튜브 응답이 너무 늦어요.', action: '잠시 후 다시 시도해 주세요.' },
  quota: { message: '오늘 쓸 수 있는 유튜브 호출 한도를 다 썼어요.', action: '내일 다시 시도하거나 다른 프로젝트의 키를 사용해 주세요.' },
  auth: { message: '유튜브가 API 키를 거부했어요.', action: '서버의 YOUTUBE_API_KEY 값과 키 제한 설정을 확인해 주세요.' },
  rate_limit: { message: '요청이 너무 잦아 유튜브가 잠시 막았어요.', action: '1분쯤 기다렸다가 다시 시도해 주세요.' },
  offline: { message: '유튜브에 연결할 수 없어요.', action: '인터넷 연결을 확인하고 다시 시도해 주세요.' },
  schema: { message: '유튜브 응답 형식이 예상과 달라요.', action: '잠시 후 다시 시도하고, 계속되면 개발자에게 알려 주세요.' },
  comments_disabled: { message: '댓글이 꺼진 영상이에요.', action: '댓글이 열려 있는 다른 영상을 넣어 주세요.' },
  not_found: { message: '영상을 찾을 수 없어요.', action: '링크가 맞는지, 비공개 영상이 아닌지 확인해 주세요.' },
};

const send = (res, status, body, type = 'application/json; charset=utf-8') => {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};

function createServer({ youtubeKey, geminiKey, store, fetchImpl = fetch, now = () => new Date() }) {
  async function analyze(url) {
    const id = extractVideoId(url);
    if (!id) return [400, { status: 'error', error: { kind: 'bad_link', message: '유튜브 링크가 아니에요.', action: 'youtu.be 또는 youtube.com 영상 링크를 붙여 넣어 주세요.' }, last: null }];
    try {
      const v = await fetchVideo(id, youtubeKey, { fetchImpl, maxComments: MAX_COMMENTS });
      const segs = scoreSegments(v.comments, v.durationSec);
      const top = topMoments(segs, TOP_N);
      // evidence: comments whose timestamp falls in [start, end); shown instead of the raw score
      const evidence = (m) => v.comments.filter((c) => parseTimestamps(c.text, v.durationSec).some((t) => t >= m.start && t < m.end));
      const withEvidence = (m) => {
        const ev = evidence(m);
        const best = ev.reduce((a, c) => (c.likes > a.likes ? c : a), ev[0]);
        return { count: ev.length, sample: best ? best.text.slice(0, 80) : '' };
      };
      const why = await explainMoments(top.map((m) => ({ start: m.start, comments: evidence(m).map((c) => c.text) })), geminiKey, fetchImpl);
      const result = {
        status: 'ok',
        video: { id, title: v.title, durationSec: v.durationSec, commentCount: v.commentCount },
        moments: top.map((m, i) => ({ ...m, why: why[i], ...withEvidence(m) })),
        clips: clipCandidates(segs, v.durationSec, CLIP_N).map((c) => ({ ...c, ...withEvidence(c) })),
        fetchedAt: now().toISOString(),
        stale: false,
      };
      if (!top.length) result.notice = '근거 댓글이 부족해요. 시각이 적힌 댓글이 없어서 구간을 고를 수 없었어요.';
      store.saveGood(id, result, now());
      return [200, result];
    } catch (e) {
      const kind = e instanceof AppError && ERRORS[e.kind] ? e.kind : 'schema';
      const good = store.getGood(id);
      return [200, { status: 'error', error: { kind, ...ERRORS[kind] }, last: good ? { ...good.result, stale: true } : null }];
    }
  }

  return http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://localhost');
    if (req.method !== 'GET') return send(res, 405, { error: 'method' });
    if (u.pathname === '/api/analyze') {
      const [status, body] = await analyze(u.searchParams.get('url') || '');
      return send(res, status, body);
    }
    let rel;
    try { rel = decodeURIComponent(u.pathname); } catch { return send(res, 404, 'not found', 'text/plain'); }
    const file = path.resolve(PUBLIC, '.' + (rel === '/' ? '/index.html' : rel));
    if (!file.startsWith(PUBLIC + path.sep) || !MIME[path.extname(file)]) return send(res, 404, 'not found', 'text/plain');
    fs.readFile(file, (err, data) => err ? send(res, 404, 'not found', 'text/plain') : send(res, 200, data, MIME[path.extname(file)]));
  });
}

if (require.main === module) {
  const youtubeKey = process.env.YOUTUBE_API_KEY;
  if (!youtubeKey) { console.error('YOUTUBE_API_KEY 환경변수가 필요해요.'); process.exit(1); }
  const port = process.env.PORT || 3000;
  createServer({ youtubeKey, geminiKey: process.env.GEMINI_API_KEY, store: createStore(path.join(__dirname, 'data', 'store.json')) })
    .listen(port, () => console.log(`http://localhost:${port}`));
}

module.exports = { createServer, ERRORS };
