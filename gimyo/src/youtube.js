const errors = {
  quota: [503, '유튜브 요청 한도에 도달했습니다.'], auth: [502, '유튜브 연결 설정을 확인해 주세요.'],
  offline: [503, '유튜브에 연결할 수 없습니다.'], timeout: [504, '유튜브 응답 시간이 초과되었습니다.'],
  schema: [502, '유튜브 응답을 확인할 수 없습니다.'], channel_not_found: [422, '채널을 찾을 수 없습니다.'],
  comments_disabled: [403, '댓글이 비활성화되어 있습니다.'], internal: [500, '자료를 수집하지 못했습니다.'],
};
class AppError extends Error {
  constructor(kind, status) {
    const safe = Object.hasOwn(errors, kind) ? kind : 'internal';
    super(errors[safe][1]);
    this.name = 'AppError'; this.kind = safe; this.status = status ?? errors[safe][0];
  }
}
function durationSeconds(value) {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(value || '');
  if (!match || !match.slice(1).some(v => v !== undefined)) throw new AppError('schema');
  return Number(match[1] || 0) * 86400 + Number(match[2] || 0) * 3600 + Number(match[3] || 0) * 60 + Number(match[4] || 0);
}
function timeLinks(text) {
  const found = [];
  for (const m of text.matchAll(/(?<![\d:])(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?![\d:])/g)) {
    if (Number(m[2]) < 60 && Number(m[3]) < 60) found.push(Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]));
  }
  return [...new Set(found)];
}
function createYoutube({ key, fetchImpl = fetch, timeoutMs = 10000 }) {
  let calls = 0;
  async function call(resource, params) {
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const url = new URL(`https://www.googleapis.com/youtube/v3/${resource}`);
      for (const [name, value] of Object.entries({ ...params, key })) if (value !== undefined) url.searchParams.set(name, value);
      calls++;
      const response = await fetchImpl(url.toString(), { signal });
      let data;
      try { data = await response.json(); }
      catch { throw new AppError(signal.aborted ? 'timeout' : 'schema'); }
      if (!response.ok) {
        const reason = data?.error?.errors?.[0]?.reason;
        if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') throw new AppError('quota');
        if (response.status === 401 || reason === 'keyInvalid' || reason === 'accessNotConfigured') throw new AppError('auth');
        if (reason === 'commentsDisabled') throw new AppError('comments_disabled');
        throw new AppError('offline');
      }
      if (!Array.isArray(data?.items)) throw new AppError('schema');
      return data;
    } catch (error) {
      // Never retain a fetch exception, URL, response body or nested cause.
      throw new AppError(signal.aborted ? 'timeout' : error instanceof AppError ? error.kind : 'offline');
    }
  }
  async function pages(resource, params, max, extract, strict = false) {
    const rows = [], ids = new Set(), seenTokens = new Set();
    let pageToken;
    while (rows.length < max) {
      const data = await call(resource, { ...params, maxResults: Math.min(max - rows.length, 50), pageToken });
      for (const item of data.items) {
        const row = extract(item);
        const id = typeof row === 'string' ? row : row.id;
        if (!ids.has(id)) { ids.add(id); rows.push(row); }
        if (rows.length === max) break;
      }
      if (strict && data.nextPageToken && seenTokens.has(data.nextPageToken)) throw new AppError('schema');
      if (!data.nextPageToken || seenTokens.has(data.nextPageToken)) break;
      seenTokens.add(data.nextPageToken); pageToken = data.nextPageToken;
    }
    return rows;
  }
  const result = {
    stats: Object.freeze({ get calls() { return calls; } }),
    async resolveChannel(input) {
      let value = String(input ?? '').trim();
      if (!value) throw new AppError('channel_not_found');
      if (/^(?:https?:\/\/)?(?:www\.)?youtube\.com\//i.test(value)) {
        let url;
        try { url = new URL(/^https?:/i.test(value) ? value : `https://${value}`); } catch { throw new AppError('channel_not_found'); }
        const parts = url.pathname.split('/').filter(Boolean);
        try { value = decodeURIComponent(parts[0] === 'channel' ? parts[1] || '' : parts[0] || ''); }
        catch { throw new AppError('channel_not_found'); }
        if (!value.startsWith('@') && !/^UC[A-Za-z0-9_-]{22}$/.test(value)) throw new AppError('channel_not_found');
      }
      let params;
      if (value.startsWith('@')) params = { forHandle: value };
      else if (/^UC[A-Za-z0-9_-]{22}$/.test(value)) params = { id: value };
      else {
        if (/https?:\/\//i.test(value)) throw new AppError('channel_not_found');
        const data = await call('search', { part: 'snippet', type: 'channel', q: value, maxResults: 5 });
        const exact = data.items.find(item => item.snippet?.title === value);
        if (!exact?.id?.channelId) throw new AppError('channel_not_found');
        params = { id: exact.id.channelId };
      }
      const data = await call('channels', { part: 'snippet,contentDetails', ...params });
      const row = data.items[0];
      if (!row) throw new AppError('channel_not_found');
      if (!row.id || !row.snippet?.title || !row.contentDetails?.relatedPlaylists?.uploads) throw new AppError('schema');
      return { channelId: row.id, title: row.snippet.title, uploadsPlaylistId: row.contentDetails.relatedPlaylists.uploads };
    },
    listUploadIds(uploadsPlaylistId, max = 30) {
      return pages('playlistItems', { part: 'contentDetails', playlistId: uploadsPlaylistId }, max, item => {
        if (typeof item.contentDetails?.videoId !== 'string') throw new AppError('schema');
        return item.contentDetails.videoId;
      });
    },
    listPlaylistIds(playlistId) {
      return pages('playlistItems', { part:'contentDetails',playlistId }, Infinity, item=>{
        if (typeof item.contentDetails?.videoId !== 'string') throw new AppError('schema');
        return item.contentDetails.videoId;
      }, true);
    },
    async getVideos(ids) {
      const unique = [...new Set(ids)], rows = [];
      for (let i = 0; i < unique.length; i += 50) {
        const data = await call('videos', { part: 'snippet,contentDetails,status,statistics', id: unique.slice(i, i + 50).join(',') });
        for (const item of data.items) {
          const s = item.snippet;
          const rawCount=item.statistics?.viewCount;
          const count=typeof rawCount==='number'||(typeof rawCount==='string'&&/^\d+$/.test(rawCount))?Number(rawCount):null;
          if (typeof item.id !== 'string' || !s || typeof s.title !== 'string' || !s.channelId || !s.channelTitle || !Number.isFinite(Date.parse(s.publishedAt))) throw new AppError('schema');
          rows.push({ id: item.id, title: s.title, channelId: s.channelId, channelName: s.channelTitle,
            viewCount:Number.isSafeInteger(count)&&count>=0?count:null,
            durationSec: durationSeconds(item.contentDetails?.duration), publishedAt: s.publishedAt,
            tags: Array.isArray(s.tags) ? s.tags.filter(t => typeof t === 'string') : [],
            madeForKids: typeof item.status?.madeForKids === 'boolean' ? item.status.madeForKids : null,
            embeddable: typeof item.status?.embeddable === 'boolean' ? item.status.embeddable : null });
        }
      }
      return rows;
    },
    async getComments(videoId, { order = 'relevance', max = 50 } = {}) {
      try {
        return await pages('commentThreads', { part: 'snippet', videoId, order, textFormat: 'plainText' }, max, item => {
          const comment = item.snippet?.topLevelComment, s = comment?.snippet;
          const text = s?.textOriginal ?? s?.textDisplay;
          if (!comment?.id || typeof text !== 'string') throw new AppError('schema');
          return { id: comment.id, videoId, text, likeCount: Number.isFinite(s.likeCount) ? s.likeCount : 0, timeLinks: timeLinks(text) };
        });
      } catch (error) {
        if (error instanceof AppError && error.kind === 'comments_disabled') return [];
        throw new AppError(error instanceof AppError ? error.kind : 'internal');
      }
    },
  };
  return result;
}
module.exports = { AppError, createYoutube };
