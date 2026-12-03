const MAX_PAGES = 20;
const API = 'https://www.googleapis.com/youtube/v3';

class AppError extends Error {
  constructor(kind, message) { super(message || kind); this.kind = kind; }
}

function parseDuration(iso) {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso || '');
  if (!m || !(m[1] || m[2] || m[3])) throw new AppError('schema');
  return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
}

async function call(fetchImpl, path, params, timeoutMs) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  const url = `${API}/${path}?${new URLSearchParams(params)}`;
  let res;
  try {
    res = await fetchImpl(url, { signal: ctl.signal });
    if (res.status >= 400) {
      const body = await res.json().catch(() => ({}));
      if (ctl.signal.aborted) throw new AppError('timeout');
      const reason = body?.error?.errors?.[0]?.reason;
      if (res.status === 429) throw new AppError('rate_limit');
      if (reason === 'quotaExceeded') throw new AppError('quota');
      if (reason === 'commentsDisabled') throw new AppError('comments_disabled');
      if (res.status === 404) throw new AppError('not_found');
      if (res.status === 400 || res.status === 403 || res.status === 401) throw new AppError('auth');
      throw new AppError('schema');
    }
    return await res.json();
  } catch (e) {
    if (e instanceof AppError) throw e;
    if (ctl.signal.aborted) throw new AppError('timeout');
    if (e instanceof SyntaxError) throw new AppError('schema');
    throw new AppError('offline'); // message intentionally generic: the URL carries the key
  } finally {
    clearTimeout(timer);
  }
}

async function fetchVideo(id, key, { fetchImpl = fetch, maxComments = 1000, timeoutMs = 10000 } = {}) {
  const v = await call(fetchImpl, 'videos', { part: 'snippet,contentDetails,statistics', id, key }, timeoutMs);
  if (!Array.isArray(v?.items)) throw new AppError('schema');
  if (v.items.length === 0) throw new AppError('not_found');
  const it = v.items[0];
  if (typeof it?.snippet?.title !== 'string' || typeof it?.contentDetails?.duration !== 'string') throw new AppError('schema');
  const durationSec = parseDuration(it.contentDetails.duration);
  const rawCount = it.statistics?.commentCount; // absent when comments are disabled
  const commentCount = rawCount === undefined ? 0 : Number(rawCount);
  if (!Number.isInteger(commentCount) || commentCount < 0) throw new AppError('schema');

  const comments = [];
  let pageToken;
  const seen = new Set();
  for (let pages = 0; pages < MAX_PAGES && comments.length < maxComments; pages++) {
    const params = { part: 'snippet', videoId: id, maxResults: 100, order: 'relevance', textFormat: 'plainText', key };
    if (pageToken) params.pageToken = pageToken;
    const page = await call(fetchImpl, 'commentThreads', params, timeoutMs);
    if (!Array.isArray(page?.items)) throw new AppError('schema');
    for (const t of page.items) {
      const s = t?.snippet?.topLevelComment?.snippet;
      const text = s?.textOriginal ?? s?.textDisplay;
      if (typeof text !== 'string') throw new AppError('schema');
      comments.push({ text, likes: Number(s.likeCount) || 0 });
    }
    pageToken = page.nextPageToken;
    if (!page.items.length || !pageToken || seen.has(pageToken)) break; // guards runaway paging
    seen.add(pageToken);
  }
  return { title: it.snippet.title, durationSec, commentCount, comments: comments.slice(0, maxComments) };
}

module.exports = { fetchVideo, AppError };
