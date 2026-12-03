// Verified 2026-11-23 from Google's pricing page (summarized read): free-tier text model.
// Free-tier RPM/RPD are NOT published on the docs pages; check AI Studio. We make 1 call per analysis.
const MODEL = 'gemini-2.5-flash-lite';
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const TIMEOUT_MS = 8000;

async function explainMoments(moments, key, fetchImpl = fetch) {
  const none = moments.map(() => null);
  if (!key || moments.length === 0) return none;
  try {
    const prompt = '각 구간의 댓글을 보고 왜 재미있었는지 한국어 한 줄(40자 이내)로 설명하세요. '
      + `구간 ${moments.length}개와 같은 길이의 JSON 문자열 배열만 출력하세요.\n`
      + JSON.stringify(moments.map((m) => ({ start: m.start, comments: m.comments.slice(0, 5) })));
    const res = await fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return none;
    const text = (await res.json())?.candidates?.[0]?.content?.parts?.[0]?.text;
    const arr = JSON.parse(text);
    if (!Array.isArray(arr) || arr.length !== moments.length || !arr.every((s) => typeof s === 'string')) return none;
    return arr;
  } catch {
    return none;
  }
}

module.exports = { explainMoments };
