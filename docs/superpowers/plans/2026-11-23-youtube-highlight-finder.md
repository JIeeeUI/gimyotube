# YouTube Highlight Finder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 유튜브 링크를 넣으면 댓글로 구간별 재미 점수를 계산해, 시청자 보기 / 제작자 보기 토글로 보여 주는 웹 도구.

**Architecture:** 의존성 없는 Node 서버(`node:http`)가 정적 페이지와 `/api/analyze`를 제공한다. 서버가 YouTube API를 호출하고 규칙으로 점수를 계산한다. 마지막 정상 결과는 JSON 파일에 저장해 실패 시 stale로 돌려준다. AI 설명은 선택이고 실패해도 순위에 영향 없다.

**Tech Stack:** Node 20+ (내장 `fetch`, `node:test`), 바닐라 HTML/JS. 외부 패키지 0개.

**Spec:** `docs/superpowers/specs/2026-11-23-youtube-highlight-finder-design.md`

## Global Constraints

- 키는 환경변수 `YOUTUBE_API_KEY`, `GEMINI_API_KEY`(선택)로만 읽는다. 코드·저장소·응답에 값이 나오면 안 된다.
- 비용 0원: 무료 쿼터만 사용. 댓글 상한 기본 1000개(`MAX_COMMENTS`).
- 점수는 결정적(같은 입력 → 같은 순위). AI는 점수에 관여하지 않는다.
- 일별 기록 키는 Asia/Seoul 날짜(`YYYY-MM-DD`), 같은 날 재실행은 덮어쓰기.
- 구간 길이 `SEG_SEC = 10`, 제작자 클립 길이 `CLIP_SEC = 30`(15~60초 범위).
- 로그인 없이 열려야 한다.

## Review Focus

- 댓글 비활성화 영상: 크래시 없이 "댓글이 꺼진 영상" 안내.
- 타임스탬프 댓글이 0개인 영상: 빈 결과 + "근거 댓글이 부족해요" 안내.
- 영상 길이를 넘는 시각(예: 99:99)이나 `1:75` 같은 잘못된 표기는 무시.
- 쿼터 초과(403 `quotaExceeded`)와 키 거부(403 `forbidden`/400 `keyInvalid`)를 다른 상태로 구분.
- `youtu.be/ID`, `/shorts/ID`, `/live/ID`, 추가 쿼리가 붙은 링크, 유튜브가 아닌 링크.

---

## File Structure

- `src/parse.js` — 링크에서 영상 ID, 댓글에서 타임스탬프 추출
- `src/score.js` — 구간 점수, Top 구간, 클립 후보
- `src/youtube.js` — YouTube 호출과 오류 분류
- `src/store.js` — 마지막 정상값과 일별 기록
- `src/ai.js` — 선택적 한 줄 설명
- `server.js` — HTTP 서버, `/api/analyze`
- `public/index.html`, `public/app.js` — UI와 토글
- `test/*.test.js` — 파일마다 한 개

### Task 1: 링크·타임스탬프 파싱

**Files:**
- Create: `src/parse.js`, `test/parse.test.js`

**Interfaces:**
- Produces: `extractVideoId(url: string): string | null`, `parseTimestamps(text: string, durationSec: number): number[]` (초 단위, 영상 길이 이상이거나 분·초가 60 이상인 표기는 제외)

- [ ] **Step 1: 실패하는 테스트** — `extractVideoId`: `https://youtu.be/abc123XYZ_-?t=5`, `https://www.youtube.com/watch?v=abc123XYZ_-&list=x`, `/shorts/abc123XYZ_-`, `/live/abc123XYZ_-` 모두 `"abc123XYZ_-"`; `https://example.com/watch?v=abc123XYZ_-`와 `""`는 `null`. `parseTimestamps("3:42 ㅋㅋ 그리고 1:05:10", 4000)` → `[222, 3910]`; `parseTimestamps("1:75 와 99:99", 4000)` → `[]`; 길이 100초 영상에서 `"2:00"` → `[]`.
- [ ] **Step 2: 실패 확인** — `node --test test/parse.test.js` → FAIL (모듈 없음).
- [ ] **Step 3: 구현** — 호스트가 `youtube.com`, `www.`, `m.`, `youtu.be`일 때만 ID를 인정한다. 타임스탬프는 `(\d{1,2}:)?\d{1,2}:\d{2}` 정규식.
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS.
- [ ] **Step 5: 커밋** — `git add src/parse.js test/parse.test.js && git commit -m "feat: parse video id and timestamps"`

### Task 2: 구간 점수와 클립 후보

**Files:**
- Create: `src/score.js`, `test/score.test.js`

**Interfaces:**
- Consumes: `parseTimestamps` (Task 1)
- Produces:
  - `type Comment = { text: string, likes: number }`
  - `type Segment = { start: number, end: number, score: number }`
  - `scoreSegments(comments: Comment[], durationSec: number): Segment[]` — `SEG_SEC` 단위로 나눈 전체 구간. 댓글의 각 타임스탬프가 속한 구간에 `1 + Math.log1p(likes)` 더하고, 댓글에 `ㅋ{2,}|ㄷ{2,}|😂|🤣|ㅎ{2,}`가 있으면 `+0.5`.
  - `topMoments(segs: Segment[], n: number): Segment[]` — 점수 내림차순, 점수 0 제외, 동점은 `start` 오름차순.
  - `clipCandidates(segs: Segment[], durationSec: number, n: number): { start: number, end: number, score: number }[]` — 상위 구간 중심으로 `CLIP_SEC` 길이 창(영상 범위 안으로 보정), 이미 고른 창과 겹치면 건너뜀.

- [ ] **Step 1: 실패하는 테스트** — (a) 타임스탬프 `"0:25"` 댓글 2개(likes 0, 3)와 `"1:00"` 1개가 있는 90초 영상에서 20~30초 구간 점수가 60초 구간보다 높다. (b) `"ㅋㅋㅋ 0:25"`가 `"0:25"`보다 정확히 0.5 높다. (c) 같은 입력을 두 번 넣으면 결과가 동일. (d) 타임스탬프 댓글 0개 → `topMoments` 빈 배열. (e) `clipCandidates`의 두 결과가 겹치지 않고, 각 길이가 30초이며 `end <= durationSec`; 영상이 20초면 창이 `0~20`.
- [ ] **Step 2: 실패 확인** — `node --test test/score.test.js` → FAIL.
- [ ] **Step 3: 구현** — 위 규칙대로. 위치를 알 수 없는 댓글(타임스탬프 없음)은 무시한다. `// shortcut: 타임스탬프 없는 댓글은 위치를 몰라 제외, 영상 자막 분석이 필요해지면 확장`
- [ ] **Step 4: 통과 확인** → PASS.
- [ ] **Step 5: 커밋** — `git commit -m "feat: segment scoring and clip candidates"`

### Task 3: YouTube 호출과 오류 분류

**Files:**
- Create: `src/youtube.js`, `test/youtube.test.js`

**Interfaces:**
- Produces:
  - `class AppError extends Error { kind: ErrorKind }`, `type ErrorKind = 'timeout' | 'quota' | 'auth' | 'rate_limit' | 'offline' | 'schema' | 'comments_disabled' | 'not_found'`
  - `fetchVideo(id: string, key: string, opts?: { fetchImpl?: typeof fetch, maxComments?: number, timeoutMs?: number }): Promise<{ title: string, durationSec: number, commentCount: number, comments: Comment[] }>`

- [ ] **Step 1: 실패하는 테스트** — 가짜 `fetchImpl`로: 정상 응답(`videos.list` + 2페이지 `commentThreads.list`, 마지막 페이지에 `nextPageToken` 없음)이 댓글을 이어 붙이고 `maxComments`에서 멈춘다; `PT1H2M3S`가 3723초. 오류 매핑: `fetch`가 `TypeError` → `offline`; 지연 → `timeout`(`timeoutMs: 10`, `AbortSignal`); 403 + `errors[0].reason==="quotaExceeded"` → `quota`; 400 `keyInvalid` 또는 403 그 외 → `auth`; 429 → `rate_limit`; 403 `commentsDisabled` → `comments_disabled`; `items` 빈 배열 → `not_found`; 필드 누락 JSON → `schema`.
- [ ] **Step 2: 실패 확인** — `node --test test/youtube.test.js` → FAIL.
- [ ] **Step 3: 구현** — 엔드포인트 `https://www.googleapis.com/youtube/v3/videos`(`part=snippet,contentDetails,statistics`)와 `commentThreads`(`part=snippet`, `maxResults=100`, `order=relevance`). 키는 쿼리 파라미터로 서버에서만 사용하고 오류 메시지에 URL을 넣지 않는다. 응답을 읽을 때 필수 필드를 검사해 `schema`를 던진다.
- [ ] **Step 4: 통과 확인** → PASS.
- [ ] **Step 5: 커밋** — `git commit -m "feat: youtube client with classified errors"`

### Task 4: 마지막 정상값과 일별 기록

**Files:**
- Create: `src/store.js`, `test/store.test.js`

**Interfaces:**
- Produces:
  - `kstDate(now: Date): string` — Asia/Seoul 기준 `YYYY-MM-DD`
  - `createStore(filePath: string): { saveGood(videoId: string, result: object, now: Date): void, getGood(videoId: string): { result: object, savedAt: string } | null, dailyRows(videoId: string): { date: string, topScore: number, commentCount: number }[] }`

- [ ] **Step 1: 실패하는 테스트** — `kstDate(new Date("2026-11-23T15:30:00Z"))` → `"2026-11-24"`(UTC 날짜와 다름); 같은 날 3회 `saveGood` 후 `dailyRows` 길이 1이고 마지막 값; 다음 날 1회 후 길이 2; `getGood` 없으면 `null`; 저장 파일을 새 `createStore`로 다시 열어도 유지; 파일이 깨진 JSON이면 빈 상태로 시작(크래시 없음).
- [ ] **Step 2: 실패 확인** — `node --test test/store.test.js` → FAIL.
- [ ] **Step 3: 구현** — 단일 JSON 파일 동기 읽기/쓰기. 날짜는 `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' })`. `// shortcut: 파일 저장은 인스턴스 하나에서만 안전, 배포가 다중 인스턴스가 되면 DB로 교체`
- [ ] **Step 4: 통과 확인** → PASS.
- [ ] **Step 5: 커밋** — `git commit -m "feat: last-good store and daily rows"`

### Task 5: 선택적 AI 한 줄 설명

**Files:**
- Create: `src/ai.js`, `test/ai.test.js`

**Interfaces:**
- Produces: `explainMoments(moments: { start: number, comments: string[] }[], key: string | undefined, fetchImpl?: typeof fetch): Promise<(string | null)[]>` — 입력과 같은 길이. 키가 없거나 어떤 오류든 `null`로 채워 반환하고 절대 던지지 않는다.

- [ ] **Step 1: 실패하는 테스트** — 키 없음 → `[null, null]`; `fetchImpl`이 429/네트워크 오류/깨진 JSON → 전부 `null`(던지지 않음); 정상 응답이면 문자열 배열.
- [ ] **Step 2: 실패 확인** — `node --test test/ai.test.js` → FAIL.
- [ ] **Step 3: 구현** — Gemini 무료 구간의 generateContent REST 호출 한 번으로 모든 구간 설명을 JSON 배열로 받는다. 모델명과 한도는 구현 시점의 공식 문서로 확인해서 상수로 둔다. 키는 헤더로 보내고 로그에 남기지 않는다.
- [ ] **Step 4: 통과 확인** → PASS.
- [ ] **Step 5: 커밋** — `git commit -m "feat: optional ai explanations"`

### Task 6: 서버와 API

**Files:**
- Create: `server.js`, `test/server.test.js`, `.gitignore`(`data/`, `.env`), `package.json`(`"scripts": { "start": "node server.js", "test": "node --test" }`, 의존성 없음)

**Interfaces:**
- Consumes: Task 1~5 전부
- Produces: `createServer(deps: { youtubeKey: string, geminiKey?: string, store, fetchImpl?: typeof fetch, now?: () => Date }): http.Server`; `GET /api/analyze?url=<링크>` → 성공 `{ status: 'ok', video: { id, title, durationSec, commentCount }, moments: [{ start, end, score, why }], clips: [{ start, end, score }], fetchedAt, stale: false }`, 실패 `{ status: 'error', error: { kind, message, action }, last: <마지막 정상 결과 + stale: true> | null }` (HTTP 200 본문에 상태를 담고, 잘못된 링크만 400). `GET /` 는 `public/index.html`.

- [ ] **Step 1: 실패하는 테스트** — 가짜 `fetchImpl`/임시 저장 파일로 서버를 띄워: (a) 정상 → `status:'ok'`, 저장됨. (b) 이후 `quota` 오류 → `status:'error'`, `error.kind==='quota'`, `last.stale===true`, `last.moments`가 (a)와 같음. (c) 오류 종류 7개마다 `message`와 `action` 문구가 서로 다르다. (d) 유튜브 아닌 링크 → 400. (e) 어떤 응답 본문에도 키 문자열이 없다(`"TESTKEY123"`이 포함되지 않음). (f) `geminiKey` 없이도 `moments[].why`는 `null`이고 순위는 정상.
- [ ] **Step 2: 실패 확인** — `node --test test/server.test.js` → FAIL.
- [ ] **Step 3: 구현** — 오류 종류별 `message`/`action` 한국어 표를 한 곳(`server.js` 상단 상수)에 둔다. 정적 파일은 `public/`만, 경로 탈출(`..`) 차단. 환경변수는 `process.env`에서만 읽는다.
- [ ] **Step 4: 통과 확인** — `node --test` 전체 → PASS.
- [ ] **Step 5: 커밋** — `git commit -m "feat: server and analyze endpoint"`

### Task 7: 화면과 토글

**Files:**
- Create: `public/index.html`, `public/app.js`

**Interfaces:**
- Consumes: Task 6의 `/api/analyze` 응답 형태

- [ ] **Step 1: 구현** — 링크 입력창, 분석 버튼, `시청자 ○─● 숏츠 제작자` 토글. 시청자: 타임라인 막대와 Top 5 `https://youtu.be/ID?t=초` 링크. 제작자: 클립 후보 `시작~끝` 표시와 시간 복사 버튼. `status:'error'`면 오류 문구와 `action`, `last`가 있으면 "오래된 값(stale)" 배지와 함께 마지막 결과를 계속 표시. 모든 문자열은 `textContent`로 삽입(댓글 유래 값이 HTML로 해석되면 안 됨). 토글 상태는 서버 호출 없이 이미 받은 응답으로 다시 그린다.
- [ ] **Step 2: 수동 확인** — `YOUTUBE_API_KEY=<발급한 키> npm start` 후 브라우저에서 실제 영상 링크로: 토글 전환이 재요청 없이 바뀐다 / 잘못된 링크에 오류 문구 / 서버를 끄고 호출하면 `offline` 문구(마지막 결과가 있으면 stale로 유지). 결과를 사용자와 함께 눈으로 본다.
- [ ] **Step 3: 비밀값 검색** — `git grep -n "AIza"` 와 브라우저 개발자 도구 네트워크 탭에서 키 문자열이 0건.
- [ ] **Step 4: 커밋** — `git commit -m "feat: ui with viewer/creator toggle"`

---

## Self-Review

- 스펙 커버: 입력 검증(T1), 점수·토글 데이터(T2), 실패 6종+not_found(T3, T6 문구), 마지막 정상값·일별 기록(T4, T6), AI 선택 설명(T5), 화면(T7). 일별 기록 UI 표시는 스펙상 선택이라 API 저장까지만 하고 화면은 후속.
- 타입 일치: `Comment`, `Segment`, `AppError.kind` 이름이 모든 태스크에서 같다.
- Review Focus 5개는 T1(링크), T2(빈 결과), T3(쿼터/키/비활성화), T1(잘못된 표기)에서 각각 테스트로 고정됨.
