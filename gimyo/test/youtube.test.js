const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createYoutube, AppError } = require('../src/youtube');
const secret = 'synthetic-secret';
const channelId = 'UC' + 'a'.repeat(22);
const channel = { id: channelId, snippet: { title: 'Exact Name' }, contentDetails: { relatedPlaylists: { uploads: 'uploads' } } };
const response = (data, status = 200) => new Response(JSON.stringify(data), { status });
const apiError = (reason, status) => response({ error: { message: `https://example.test/?key=${secret}`, errors: [{ reason }] } }, status);
function client(fn, options = {}) {
  return createYoutube({ key: secret, fetchImpl: async (raw, init) => {
    const url = new URL(raw); assert.ok(url.searchParams.get('key') === secret);
    return fn(url, init);
  }, ...options });
}
test('handles, channel URLs and IDs use only channels.list', async () => {
  const y = client(url => {
    assert.equal(url.pathname, '/youtube/v3/channels');
    assert.ok(url.searchParams.has('id') || url.searchParams.has('forHandle'));
    return response({ items: [channel] });
  });
  for (const input of ['@handle', 'youtube.com/@handle', 'https://www.youtube.com/@handle', `https://youtube.com/channel/${channelId}`, channelId]) {
    assert.deepEqual(await y.resolveChannel(input), { channelId, title: 'Exact Name', uploadsPlaylistId: 'uploads' });
  }
  assert.equal(y.stats.calls, 5);
});
test('names search once with maxResults <= 5 and require exact title', async () => {
  let calls = 0;
  const y = client(url => {
    calls++;
    if (url.pathname.endsWith('/search')) {
      assert.equal(url.searchParams.get('type'), 'channel'); assert.ok(Number(url.searchParams.get('maxResults')) <= 5);
      return response({ items: [{ id: { channelId }, snippet: { title: 'Exact Name' } }] });
    }
    return response({ items: [channel] });
  });
  assert.equal((await y.resolveChannel('Exact Name')).channelId, channelId); assert.equal(calls, 2);
  await assert.rejects(y.resolveChannel('Not Exact'), e => e.kind === 'channel_not_found' && e.status === 422);
  assert.equal(calls, 3);
});
for (const [status, reason, kind] of [[403, 'quotaExceeded', 'quota'], [401, 'invalidCredentials', 'auth'], [400, 'keyInvalid', 'auth']]) {
  test(`HTTP ${status} ${reason} becomes sanitized ${kind}`, async () => {
    const y = client(() => apiError(reason, status));
    await assert.rejects(y.getVideos(['video01']), e => {
      assert.ok(e instanceof AppError); assert.equal(e.kind, kind);
      assert.ok(!e.message.includes(secret)); assert.ok(!JSON.stringify(e).includes(secret));
      assert.ok(!e.message.includes('key=')); assert.ok(!JSON.stringify(e).includes('https://'));
      assert.equal(e.cause, undefined); return true;
    });
  });
}
test('network failures discard nested causes and secrets', async () => {
  const y = client(() => { throw new Error(`https://example.test/?key=${secret}`, { cause: { key: secret } }); });
  await assert.rejects(y.getVideos(['video01']), e => {
    assert.equal(e.kind, 'offline'); assert.equal(e.cause, undefined);
    assert.ok(!e.message.includes(secret)); assert.ok(!JSON.stringify(e).includes(secret));
    assert.ok(!JSON.stringify(e).includes('https://')); return true;
  });
});
test('51 videos are requested in two batches and unknown kids status stays unknown', async () => {
  const sizes = [];
  const y = client(url => {
    assert.equal(url.searchParams.get('part'), 'snippet,contentDetails,status,statistics');
    const ids = url.searchParams.get('id').split(','); sizes.push(ids.length);
    return response({ items: ids.map(id => ({ id, snippet: { title: id, channelId, channelTitle: 'channel', publishedAt: '2026-11-30T00:00:00Z' }, contentDetails: { duration: 'PT1H2M3S' }, status: id === 'v0' ? {} : { madeForKids: false, embeddable: true } })) });
  });
  const rows = await y.getVideos(Array.from({ length: 51 }, (_, i) => `v${i}`));
  assert.deepEqual(sizes, [50, 1]); assert.equal(rows.length, 51);
  assert.equal(rows[0].madeForKids, null); assert.equal(rows[1].madeForKids, false);
  assert.equal(rows[1].embeddable, true); assert.equal(rows[1].durationSec, 3723);
  assert.deepEqual(rows[1].tags, []);
});
test('upload pagination respects max and duplicate/repeated tokens terminate', async () => {
  let calls = 0;
  const y = client(() => response({ items: [{ contentDetails: { videoId: `v${++calls}` } }], nextPageToken: 'same' }));
  assert.deepEqual(await y.listUploadIds('uploads', 30), ['v1','v2']); assert.equal(calls, 2);
  assert.deepEqual(await y.listUploadIds('uploads', 0), []); assert.equal(calls, 2);
});
test('commentsDisabled returns no comments', async () => {
  const y = client(() => apiError('commentsDisabled', 403));
  assert.deepEqual(await y.getComments('video01', { order: 'relevance', max: 50 }), []);
});
test('comments keep plain text, timestamps and likes but discard authors', async () => {
  const y = client(url => {
    assert.equal(url.searchParams.get('textFormat'), 'plainText');
    assert.equal(url.searchParams.get('order'), 'time');
    return response({ items: [{ snippet: { topLevelComment: { id: 'comment1', snippet: { textOriginal: '1:23 and 1:02:03', likeCount: 4, authorDisplayName: 'private-author' } } } }] });
  });
  const rows = await y.getComments('video01', { order: 'time', max: 30 });
  assert.deepEqual(rows, [{ id: 'comment1', videoId: 'video01', text: '1:23 and 1:02:03', likeCount: 4, timeLinks: [83, 3723] }]);
  assert.ok(!JSON.stringify(rows).includes('author'));
});
test('timeout and malformed API payload are sanitized', async () => {
  const y = client((url, { signal }) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error(secret)), { once: true })), { timeoutMs: 10 });
  // Keep the event loop alive while AbortSignal.timeout uses an unref timer.
  const keepAlive = setInterval(() => {}, 50);
  try { await assert.rejects(y.getVideos(['video01']), e => e.kind === 'timeout' && !e.message.includes(secret)); }
  finally { clearInterval(keepAlive); }
  await assert.rejects(client(() => response({ wrong: true })).getVideos(['video01']), e => e.kind === 'schema');
});
