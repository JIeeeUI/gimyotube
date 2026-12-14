# 기묘한 튜브 로컬 서버 구축 Implementation Plan

## 쉬운 말 요약 (개발 몰라도 읽는 부분)

**한 줄 결론:** 지금은 미리 넣어 둔 샘플 자료만 보이는 기묘한 튜브 화면을, 내 컴퓨터 안에서 진짜로 동작하는 전용 서버에 연결하는 계획입니다.

### 다 되면 무엇이 달라지나
- **실제 유튜브 영상과 댓글 표시:** 샘플 대신 기본 채널과 내가 추가한 채널의 실제 유튜브 영상과 댓글이 화면에 나옵니다.
- **구글 로그인:** 시험용 가짜 로그인 대신 실제 구글 계정으로 로그인하고 로그아웃할 수 있습니다.
- **내 기록 유지:** 담아 둔 북마크와 순서, 내가 추가하거나 차단한 채널 목록이 저장되어 새로고침해도 그대로 남습니다.
- **오늘의 픽과 기묘튜브 댓글:** 로그인한 사용자만 하루 한 번 오늘의 픽을 골라 집계에 반영할 수 있고, 오늘의 후보 영상에 기묘튜브 댓글을 쓰거나 추천할 수 있습니다.
- **신고 접수:** 문제가 있는 기묘튜브 댓글은 로그인한 사용자가 사유를 고르지 않아도 한 번 눌러 바로 신고할 수 있습니다.
- **나만 쓰는 운영자 화면:** 신고된 댓글을 모아 보고 숨기거나 복원하고, 신고를 문제없음으로 처리(기각)하거나 영상을 지금 다시 불러올 수 있습니다.
- **탈퇴 시 기록 삭제:** 탈퇴하면 내 북마크, 채널 설정, 픽, 댓글, 추천, 신고, 로그인 기록이 모두 지워집니다.

### 안전 장치
- **내 컴퓨터 전용 실행:** 서버는 내 컴퓨터 안에서만 열리며 외부 인터넷에는 공개되지 않습니다.
- **운영자 화면 이중 잠금:** 운영자 화면은 내 컴퓨터에서 직접 접속하고, 미리 지정한 내 구글 이메일로 로그인한 경우에만 열립니다.
- **어린이용 영상 제외:** 어린이용이거나 어린이용 여부가 확인되지 않은 영상은 어떤 화면에도 나오지 않습니다.
- **유튜브 정보 갱신과 삭제:** 유튜브에서 받은 영상과 댓글 정보는 24시간마다 새로 받고, 저장한 지 30일이 지나면 지웁니다.
- **비밀번호 격리:** 외부 서비스 비밀번호인 API 키는 설정 전용 파일인 `.env`에만 보관하며 화면이나 기록, 오류 안내에는 절대 나오지 않습니다.
- **숨김과 복원 중심의 운영:** 운영자는 댓글을 숨기거나 복원할 수만 있고 완전 삭제 기능은 없으며, 모든 운영 행동은 기록으로 남습니다.

### 누가 무엇을 하나
- **Claude:** 설계 확인, 단계별 검수, 보안 점검, 실행 안내와 문서 마무리를 맡습니다.
- **GPT-6-astra:** 자료를 모으고 저장해 화면에 건네주는 서버 부분을 만듭니다.
- **Gemini-4-neon:** 사용자가 실제로 보고 누르는 화면과 운영자 화면을 만듭니다.
- **진행 순서:** GPT-6-astra가 서버 기본 틀과 영상 불러오기 기능을 먼저 만들면, 그다음부터는 GPT-6-astra가 서버 기능을 추가하는 동안 Gemini-4-neon이 화면을 차례로 연결하는 방식으로 나란히 진행합니다. 매 단계마다 Claude가 결과를 직접 확인한 뒤 넘기며, 마지막에 전체 흐름 시험과 보안 점검, 서로 결과물 확인, 문서 정리로 마무리합니다.

### 사용자가 해야 할 일과 현재 상태
- **설정 파일 준비 상태:** `.env` 파일에 YouTube API 키(유튜브 연결 비밀번호), 구글 클라이언트 ID(구글 로그인 식별 번호), 운영자 이메일을 넣어 둔 상태이며 실제 값은 문서에 적지 않습니다.
- **키 동작 확인 시점:** 넣어 둔 키가 실제로 통하는지는 서버가 만들어진 뒤 한 번 호출해 확인합니다.
- **구글 콘솔 확인 사항:** 구글 클라우드 콘솔의 '승인된 JavaScript 원본'(허용할 주소 목록)에 내 컴퓨터 주소인 `http://localhost:3000`이 들어 있어야 실제 구글 로그인이 동작합니다.
- **아직 확인되지 않은 것:** 실제 구글 로그인과 유튜브 영상 수집은 서버 완성 후 시험해 보기 전이며, 모바일 자동재생과 파이어폭스·사파리 브라우저에서의 동작도 아직 확인되지 않았습니다.

### 쉬운 용어 풀이
- **서버:** 화면의 요청을 받아 유튜브에서 영상을 가져오고 내 북마크나 댓글을 저장해 돌려주는 내 컴퓨터 안의 프로그램입니다.
- **API(서비스 연결 통로):** 화면과 서버, 또는 내 서버와 유튜브가 정해진 약속에 따라 정보를 주고받는 창구입니다.
- **세션(로그인 유지):** 한 번 로그인하면 브라우저에 남은 작은 확인표로 사용자를 기억해 새로고침해도 로그인 상태가 이어지게 하는 방식입니다.
- **캐시(임시 저장):** 유튜브에서 받아 온 영상과 댓글 정보를 매번 다시 불러오지 않고 내 컴퓨터 저장소에 잠시 보관해 두는 것입니다.
- **루프백(내 컴퓨터 전용 주소):** 다른 컴퓨터에서는 들어올 수 없고 오직 내 컴퓨터 안에서만 접속할 수 있는 주소(`127.0.0.1`, `localhost`)입니다.

---

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 샘플 데이터 화면을 실제 로컬 서버(YouTube 수집·구글 로그인·북마크·픽 댓글·본인 전용 운영자 도구)에 연결해 본인 컴퓨터에서 쓸 수 있게 한다.

**Architecture:** Node 24 내장 모듈만 쓰는 단일 서버(`gimyo/`, `node:http`+`node:sqlite`)가 `/api/*`와 정적 화면(`gimyo-web/`)을 `127.0.0.1`에서 서빙한다. 영상·댓글은 YouTube API로 수집해 SQLite에 캐시(24시간 갱신·30일 삭제)하고, 사용자 데이터는 구글 로그인 세션 기준으로 저장한다. 운영자 도구는 루프백 접속 + 운영자 이메일 로그인 둘 다 만족할 때만 열린다. Claude가 계획·검토·통합을 맡고, GPT-6-astra가 서버(`gimyo/`), Neon이 화면(`gimyo-web/`)을 맡는다.

**Tech Stack:** Node v24.22(검증됨), `node:sqlite`(검증됨, 경고 없음), `node:test`, `node:crypto`(구글 토큰 서명 검증), 브라우저 JS(프레임워크 없음), YouTube Data API v3, Google Identity Services(화면).

**Spec:** `docs/superpowers/specs/2026-11-24-gimyo-tube-tag-board-design.md`(2026-11-30 3차 갱신), `docs/superpowers/specs/2026-11-30-gimyo-api-contract.md`(서버·화면 계약, 이 계획의 모든 경로·필드·오류 코드는 계약을 따른다).

## Global Constraints

- 외부 npm 패키지 없음. `package.json`에 dependencies를 추가하지 않는다. 테스트는 `node --test`.
- 서버는 `127.0.0.1`에만 바인딩. `Host`가 `localhost`/`127.0.0.1`이 아니면 403 `bad_host`. 배포하지 않는다.
- `git commit`·`git push` 금지(사용자 허락 전). 각 작업 끝은 '체크포인트(전체 테스트 통과 확인)'로 맺는다.
- API 키·세션 토큰·구글 토큰은 응답·로그·오류 메시지·테스트 출력에 쓰지 않는다. `.env`는 저장소에 올리지 않는다(`.gitignore`에 이미 있음). 값은 `.env.example`에 이름만 둔다.
- 화면은 `textContent`/DOM 생성만(`innerHTML` 금지). 문구에 '대결·VS·승자·순위·점수·TOP·핫·듣기·오디오·귀로' 금지, 댓글 작성자 이름 표시 금지.
- 어린이용(`madeForKids !== false`) 영상은 어떤 응답에도 넣지 않는다. YouTube 정보는 24시간 뒤 재수집, 저장 30일 초과분 삭제.
- 오늘의 픽: 한국시간(KST) 하루 1회, 후보 두 편은 그날 고정. 기묘튜브 댓글: 로그인 전용, 1~200자, 링크 금지, 노출은 추천 많은 3개를 하루 한 번 고정.
- 운영자 기능은 숨김·복원·기록만(되돌릴 수 없는 삭제 없음). 사용자가 요청하지 않은 기능(닉네임·내보내기 등)은 만들지 않는다. 자동 숨김은 사용자가 확정한 한 가지만 둔다(2026-12-01): 한 댓글에 서로 다른 로그인 사용자의 열린 신고가 5건 이상이면 서버가 숨김(계약 §6), 운영자 복원 시 그 댓글의 열린 신고를 정리해 다시 5건이 쌓여야 재숨김. 비로그인은 오늘의 픽을 고를 수 없다(기기 저장도 없음).
- 기존 `server.js`·`src/`·`public/`·`test/`(옛 하이라이트 앱)는 수정하지 않는다. 새 코드는 `gimyo/`와 `gimyo-web/`에만 둔다.
- 환경변수: `YOUTUBE_API_KEY`, `GOOGLE_CLIENT_ID`, `ADMIN_EMAILS`, `PORT`(기본 3000), `DEV_LOGIN`, `FIXTURE`, `DB_PATH`(기본 `data/gimyo.db`), `DEFAULT_CHANNELS`(쉼표 구분 이름, 기본 `돌비공포라디오,썸머썸머,기묘한 밤`; Task 1 `loadConfig`가 `defaultChannels:string[]`로 노출).

## Review Focus

1. 서버가 루프백 밖에서 열리거나 `Host`를 속여 접근됨 → 외부 Host·원격 주소 요청은 거부(Task 1, Task 8 테스트).
2. 운영자 도구가 일반 로그인 사용자에게 열림(`ADMIN_EMAILS` 비어 있음·대소문자·공백 차이) → 비어 있으면 모두 거부, 이메일 비교는 소문자 정규화(Task 8).
3. 다른 사람의 북마크·댓글·픽을 조작(IDOR) → 모든 사용자 데이터는 세션의 `user_id`로만 접근, 경로의 ID는 소유 확인(Task 5, 7).
4. 키·토큰이 응답이나 로그에 샘(YouTube 오류 메시지에 URL 포함 등) → 오류 변환 시 URL·키 제거(Task 3).
5. 어린이용·확인 안 된·삭제된·만료된 영상/댓글이 계속 보임, 탈퇴 후 세션·데이터가 남음 → 필터·만료·삭제 테스트(Task 3, 5).
6. (같이 점검) 동시 추천·신고로 중복 집계 → DB 유니크 제약 + 두 번째 요청 409/무시(Task 7).

---

## 파일 구조

```
gimyo/
  server.js                  # createApp(config, deps) + listen (진입점)
  src/config.js              # loadConfig(env)
  src/http.js                # 라우터, JSON 본문, 보안 헤더, Host·CSRF 검사, 정적 서빙
  src/db.js                  # openDb(path), 스키마, kstDate
  src/session.js             # 세션 생성·확인·폐기, 쿠키
  src/auth.js                # 구글 ID 토큰 검증, dev 로그인, 계정 생성
  src/youtube.js             # YouTube API 호출(채널 해석·업로드·영상·댓글), AppError
  src/collector.js           # 수집·캐시·만료·재수집
  src/feed.js                # 피드·영상 조회(어린이용 제외, 채널·태그 필터)
  src/userdata.js            # 북마크·내 채널·차단·탈퇴
  src/picks.js               # 오늘의 후보·고정 댓글·픽
  src/comments.js            # 댓글·추천·신고
  src/admin.js               # 운영자 가드·보고서·숨김·감사 기록
  src/routes.js              # 위 모듈을 라우터에 등록
  fixtures/videos.json       # 샘플 영상·댓글(FIXTURE 모드)
  test/*.test.js
gimyo-web/                   # Neon: api.js(신규), app.js·index.html·style.css 수정, admin.html·admin.js(신규)
.env.example                 # 이름만
docs/gimyo-local-run.md      # 실행·운영 안내
```

---

### Task 1: 서버 기반 (config, http, db) — GPT-6-astra

**Files:** Create `gimyo/server.js`, `gimyo/src/config.js`, `gimyo/src/http.js`, `gimyo/src/db.js`, tests `gimyo/test/config.test.js`, `http.test.js`, `db.test.js`; Modify `package.json`(scripts만: `"gimyo": "node --env-file-if-exists=.env gimyo/server.js"`).

**Interfaces:**
- Produces: `loadConfig(env) -> { port, host:'127.0.0.1', youtubeKey|null, googleClientId|null, adminEmails:string[], devLogin:boolean, fixture:boolean, dbPath, webDir }`(`adminEmails`는 소문자·공백 제거, 빈 항목 제외).
- Produces: `createRouter() -> { add(method, pattern, handler), handle(req,res) }`, 핸들러 시그니처 `(ctx) => Promise<void>`, `ctx = { req, res, params, query, body, user, json(status, obj), noContent(), remoteAddress }`.
- Produces: `guards`: `hostGuard(req)`, `csrfGuard(req)`, `securityHeaders(res)`(CSP: `default-src 'self'; script-src 'self' https://www.youtube.com https://accounts.google.com; frame-src https://www.youtube.com https://accounts.google.com; img-src 'self' data: https://i.ytimg.com; connect-src 'self'; style-src 'self' 'unsafe-inline'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`—단 유튜브 임베드의 Referer를 막지 않도록 `Referrer-Policy`는 `strict-origin-when-cross-origin`으로 둔다).
- Produces: `openDb(path) -> db`(`node:sqlite` DatabaseSync, WAL, `foreign_keys=ON`, 계약 §3~7의 테이블 전부 생성: users, sessions, user_channels, bookmarks, picks, daily_pairs, gimyo_comments, comment_recs, reports, videos, yt_comments, channels, audit_log). `kstDate(date) -> 'YYYY-MM-DD'`.

- [ ] **Step 1: 실패하는 테스트 작성** — `config.test.js`: `ADMIN_EMAILS=' A@x.com, ,b@x.com'` → `['a@x.com','b@x.com']`, 비어 있으면 `[]`, `DEV_LOGIN=1`만 true. `http.test.js`(실제 서버를 포트 0에 띄움): `Host: evil.com` → 403 `bad_host`; 상태 변경 요청에 `X-Gimyo` 없으면 403 `csrf`; 다른 `Origin` → 403 `csrf`; 17KB 본문 → 413 `too_large`; 응답에 `cache-control: no-store`와 CSP 헤더; 정적 파일 경로 `../` 탈출 → 404. `db.test.js`: 메모리 DB에서 스키마 생성, `comment_recs(comment_id,user_id)` 중복 INSERT는 제약 오류, `kstDate(new Date('2026-11-30T15:30:00Z')) === '2026-12-01'`.
- [ ] **Step 2: 실패 확인** — `node --test gimyo/test/config.test.js gimyo/test/http.test.js gimyo/test/db.test.js` → 모듈 없음으로 FAIL.
- [ ] **Step 3: 구현** — 위 시그니처대로. 서버는 `listen(port,'127.0.0.1')`. 라우터는 알 수 없는 경로에 JSON 404, 핸들러 예외는 JSON 500(`internal`, 내부 메시지 숨김).
- [ ] **Step 4: 통과 확인 + 체크포인트** — 같은 명령 PASS, `node --test gimyo/test` 전체 PASS. 커밋하지 않는다.

### Task 2: 세션과 구글 로그인 — GPT-6-astra

**Files:** Create `gimyo/src/session.js`, `gimyo/src/auth.js`, tests `gimyo/test/session.test.js`, `auth.test.js`.

**Interfaces:**
- Consumes: Task 1 `openDb`, `loadConfig`, 라우터 `ctx`.
- Produces: `createSessions(db, { now, ttlMs=7*864e5 }) -> { create(userId) -> token, resolve(token) -> { userId }|null, destroy(token), destroyAllFor(userId) }`(DB에는 토큰의 SHA-256만 저장). `parseCookie(header,name)`, `sessionCookie(token,{clear})`(HttpOnly; SameSite=Lax; Path=/).
- Produces: `createAuth({ config, db, sessions, fetchImpl, now }) -> { verifyGoogleToken(idToken) -> { sub, email }, loginGoogle(idToken) -> user, loginDev(email) -> user, isAdminEmail(email) }`; 구글 공개키는 `https://www.googleapis.com/oauth2/v3/certs`를 `fetchImpl`로 받아 `Cache-Control max-age`만큼 캐시, RS256 서명을 `node:crypto`로 검증.
- 라우트(계약 §3): `GET /api/me`, `POST /api/auth/google`, `POST /api/auth/dev`, `POST /api/auth/logout`, `DELETE /api/me`(삭제 로직은 Task 5의 `deleteAccount`를 호출하도록 의존성 주입, 이 작업에서는 세션과 users 행만 지우는 기본 구현).

- [ ] **Step 1: 실패하는 테스트 작성** — `auth.test.js`(테스트 안에서 RSA 키쌍을 만들어 가짜 JWKS와 서명된 토큰 생성): 올바른 토큰 → 로그인; `aud` 다름·`iss` 다름·만료·`email_verified:false`·서명 변조(마지막 글자 바꿈)·`alg:none` 토큰은 각각 401 `bad_token`; `GOOGLE_CLIENT_ID` 없으면 404 `google_disabled`; `devLogin` 꺼져 있으면 `/api/auth/dev` 404 `dev_disabled`; `ADMIN_EMAILS=' Me@X.com'`이면 `me@x.com` 로그인 `isAdmin:true`, 비어 있으면 모두 false. `session.test.js`: 만료된 세션 `resolve`는 null, DB에 원본 토큰이 없음(해시 비교), `destroyAllFor` 후 모든 토큰 무효, 쿠키 문자열에 `HttpOnly`와 `SameSite=Lax`.
- [ ] **Step 2: 실패 확인** — `node --test gimyo/test/session.test.js gimyo/test/auth.test.js` FAIL.
- [ ] **Step 3: 구현** — `loginGoogle`은 `google_sub` 기준 upsert(이메일은 갱신). 로그인 성공 시 새 세션 토큰 발급(세션 고정 방지: 기존 쿠키 세션은 폐기).
- [ ] **Step 4: 통과 확인 + 체크포인트** — 두 파일 PASS, 전체 PASS.

### Task 3: YouTube 클라이언트와 수집기 — GPT-6-astra

**Files:** Create `gimyo/src/youtube.js`, `gimyo/src/collector.js`, tests `gimyo/test/youtube.test.js`, `collector.test.js`.

**Interfaces:**
- Produces: `class AppError(kind, status)`; `createYoutube({ key, fetchImpl, timeoutMs=10000 }) -> { resolveChannel(input) -> { channelId, title, uploadsPlaylistId }, listUploadIds(uploadsPlaylistId, max) -> string[], getVideos(ids) -> VideoRow[], getComments(videoId, { order, max }) -> CommentRow[] }`. `resolveChannel`은 `@핸들`·`youtube.com/@핸들`·`/channel/UC…` 주소·`UC…` ID는 `channels.list`(forHandle/id), 그 외 이름은 `search.list(type=channel, 정확 일치만)`. `getVideos`는 `part=snippet,contentDetails,status`를 50개씩 묶어 요청하고 `status.madeForKids`·`status.embeddable`을 읽는다. 키는 쿼리로 보내되 오류 객체·메시지에 URL을 넣지 않는다.
- Produces: `createCollector({ db, youtube, config, now, defaultChannels }) -> { refresh() -> { videos, comments }, purgeExpired(), ensureFresh() }`. 채널별 최근 30개 업로드, 영상별 `commentThreads` 관련성순 50개 + 최신 30개를 캐시(`videos`, `yt_comments`, `channels`), 작성자 이름은 저장하지 않는다. `purgeExpired()`는 `fetched_at`이 30일 넘은 행 삭제. `ensureFresh()`는 마지막 수집이 24시간 안이면 아무것도 안 함. `defaultChannels`는 `gimyo/fixtures` 또는 `.env` 대신 `config` 위의 `DEFAULT_CHANNELS`(이름 배열, 기본 `['돌비공포라디오','썸머썸머','기묘한 밤']`).

- [ ] **Step 1: 실패하는 테스트 작성** — `youtube.test.js`(가짜 fetch): `@핸들` 해석 호출이 `channels.list`이고 `search.list`가 아님; 이름 입력은 `search.list`이며 제목이 정확히 일치하는 결과만 채택(다르면 `channel_not_found`); HTTP 403 `quotaExceeded` → `AppError('quota')`, 401·400 `keyInvalid` → `auth`, 네트워크 오류 → `offline`, 오류 메시지에 `key=` 문자열이 없음; `getVideos`가 51개 ID를 두 번 요청; 댓글 비활성(403 `commentsDisabled`)은 빈 배열. `collector.test.js`: `madeForKids:true`·`null`·`undefined` 영상은 `videos`에 `made_for_kids` 값과 함께 저장되지만 조회 쿼리에서 제외되도록 표시; 31일 지난 행이 `purgeExpired()`로 삭제; `ensureFresh()`가 23시간 안이면 fetch 0회, 25시간이면 호출; 수집 실패 시 기존 캐시 유지(삭제하지 않음); 댓글 행에 작성자 필드 없음.
- [ ] **Step 2: 실패 확인** — `node --test gimyo/test/youtube.test.js gimyo/test/collector.test.js` FAIL.
- [ ] **Step 3: 구현** — 위 시그니처. 옛 `src/youtube.js`의 `call` 구조(타임아웃·오류 분류)를 참고하되 파일은 새로 쓴다.
- [ ] **Step 4: 통과 확인 + 체크포인트** — PASS, 전체 PASS.

### Task 4: 피드·영상·설정 라우트와 샘플(fixture) 모드 — GPT-6-astra

**Files:** Create `gimyo/fixtures/videos.json`, `gimyo/src/feed.js`, `gimyo/src/routes.js`(등록 골격 + 이 작업의 라우트), tests `gimyo/test/feed.test.js`; Modify `gimyo/server.js`(조립).

**Interfaces:**
- Consumes: Task 1~3.
- Produces: `createFeed({ db }) -> { feedFor({ userId|null, tag, limit }) -> { videos, fetchedAt, stale }, videoById(id) -> { video, comments }|null }` — Video 모양은 계약 §2. 대상 채널 = 기본 채널 ∪ 내 채널 − 차단(비로그인은 기본 채널). 어린이용·미확인 제외, 카드용 댓글은 시각 있는 것 우선·없으면 `like_count` 상위(작성자·좋아요 숫자 미노출), `noTimestampNote` 계산.
- Produces: 라우트 `GET /api/config`, `GET /api/feed`, `GET /api/video/:id`. `FIXTURE=1`이거나 키가 없으면 `fixtures/videos.json`을 같은 DB 캐시에 적재해(만료 대상 아님) 동일 경로로 서비스. 픽션이 아닌 실제 채널·영상 이름을 가짜 제목에 붙이지 않는다(샘플 채널 이름은 `gimyo-web/sample-data.js`의 것을 그대로 옮긴다).

- [ ] **Step 1: 실패하는 테스트 작성** — `feed.test.js`: 어린이용(`true`/`null`) 영상이 피드·`/api/video/:id` 모두에 없음(404); `tag='폐가'`와 `'#폐가'`가 같은 결과; 차단한 채널의 영상은 그 사용자 피드에서만 빠짐(다른 사용자·비로그인은 그대로); 시각 있는 댓글이 없는 영상은 `noTimestampNote:true`이고 댓글이 `like_count` 내림차순; 응답 JSON에 `author`·`likeCount` 키 없음; `/api/config`가 `mode:'fixture'`; 존재하지 않는 영상 404 `not_found`, 형식이 틀린 ID 400 `bad_id`.
- [ ] **Step 2: 실패 확인** — `node --test gimyo/test/feed.test.js` FAIL.
- [ ] **Step 3: 구현** — `fixtures/videos.json`은 `gimyo-web/sample-data.js`의 영상 11편(어린이용 시험 2편 포함, 시험용 영상 2편은 실제 ID 유지)과 샘플 댓글을 JSON으로 옮긴다(일회성 변환, 변환 스크립트는 남기지 않아도 됨).
- [ ] **Step 4: 통과 확인 + 체크포인트** — PASS, 전체 PASS. `node gimyo/server.js`(`FIXTURE=1`)를 띄워 `curl http://127.0.0.1:3000/api/feed`가 JSON 영상 목록을 주는지 확인하고 서버를 종료한다.

### Task 5: 내 데이터(북마크·채널·차단·탈퇴) — GPT-6-astra

**Files:** Create `gimyo/src/userdata.js`, `gimyo/test/userdata.test.js`; Modify `gimyo/src/routes.js`.

**Interfaces:**
- Consumes: Task 2 세션(`ctx.user`), Task 3 `youtube.resolveChannel`.
- Produces: `createUserData({ db, youtube, feed }) -> { state(userId), addBookmark(userId, videoId), removeBookmark, reorder(userId, ids), addChannel(userId, input), removeChannel(userId, key), block(userId, channel), unblock(userId, key), resetChannels(userId), deleteAccount(userId) }` — 계약 §4. `deleteAccount`는 북마크·채널·픽·댓글·추천·신고·세션·users 행을 한 트랜잭션으로 지운다(댓글은 내용까지 삭제).

- [ ] **Step 1: 실패하는 테스트 작성** — 비로그인 모든 `/api/me/*` → 401 `login_required`; 북마크 추가 두 번은 중복 없이 1개, 순서는 맨 뒤; `reorder`에 집합이 다른 ID → 400 `bad_order`; 사용자 A의 북마크가 사용자 B의 `state`에 안 보임(IDOR); 어린이용 영상의 북마크는 `state`에서 `video:null`; 채널 차단하면 `myChannels`에서 빠지고, 해제해도 자동 복귀하지 않음; `resetChannels`가 북마크·픽을 건드리지 않음; 이름 입력이 해석 실패하면 422 `channel_not_found`; `deleteAccount` 후 같은 쿠키로 `/api/me`가 `{user:null}`이고 DB에 그 사용자의 행이 0개.
- [ ] **Step 2: 실패 확인** — `node --test gimyo/test/userdata.test.js` FAIL.
- [ ] **Step 3: 구현** — 모든 쿼리는 `user_id`를 세션에서만 받는다. 채널 `key`는 채널 ID, 해석 전 입력이면 정규화한 이름.
- [ ] **Step 4: 통과 확인 + 체크포인트** — PASS, 전체 PASS.

### Task 6: 오늘의 픽과 고정 댓글 — GPT-6-astra

**Files:** Create `gimyo/src/picks.js`, `gimyo/test/picks.test.js`; Modify `gimyo/src/routes.js`.

**Interfaces:**
- Consumes: Task 4 `feed`(후보는 피드에 나오는 영상 중 선택), Task 7의 `comments` 테이블(없어도 동작: 댓글 0개).
- Produces: `createPicks({ db, feed, now }) -> { today({ userId|null }) -> { date, pair, picks, myPick, featured }, pick(userId, videoId) }` — 계약 §5. 후보 두 편은 KST 날짜 문자열을 시드로 한 결정적 선택(같은 날 같은 결과, 이미 `daily_pairs`에 있으면 그대로), 고정 댓글은 후보가 정해질 때 한 번 `daily_pairs.featured_comment_ids`(JSON)에 저장.

- [ ] **Step 1: 실패하는 테스트 작성** — 같은 날 두 번 호출해도 같은 후보·같은 고정 댓글; 날짜가 바뀌면(`now` 주입) 새 후보; 고정 후 새 댓글 추가·추천 후에도 `featured`의 ID 목록과 순서 불변(추천 숫자만 증가); 숨김 처리된 고정 댓글은 목록에서 빠지고 빈자리를 채우지 않음; 추천 수 동률은 먼저 쓴 댓글 우선; 후보가 2편 미만이면 `pair:null`; `pick`: 하루 두 번째는 409 `already_picked`, 후보 아닌 영상 400 `not_candidate`, 비로그인 401; 어린이용 영상은 절대 후보가 되지 않음.
- [ ] **Step 2: 실패 확인** — `node --test gimyo/test/picks.test.js` FAIL.
- [ ] **Step 3: 구현** — 시드 선택은 정렬된 후보 ID 목록에 간단한 문자열 해시를 적용(알고리즘은 자유, 결정적이면 됨).
- [ ] **Step 4: 통과 확인 + 체크포인트** — PASS, 전체 PASS.

### Task 7: 기묘튜브 댓글·추천·신고 — GPT-6-astra

**Files:** Create `gimyo/src/comments.js`, `gimyo/test/comments.test.js`; Modify `gimyo/src/routes.js`.

**Interfaces:**
- Produces: `createComments({ db, picks, now, rateLimit={ max:5, windowMs:60000 } }) -> { create(userId, videoId, text), recommend(userId, commentId), report(userId, commentId, reason) }` — 계약 §6. 작성자는 `user_id`로만 보관하고 어떤 응답에도 내지 않는다.

- [ ] **Step 1: 실패하는 테스트 작성** — 빈 문자열·공백만·201자 → 400 `bad_text`; `http://a`, `HTTPS://a`, `www.a.com` 포함 → 400 `bad_text`; 후보가 아닌 영상 → 400 `not_candidate`; 같은 사용자의 6번째 요청(1분 안) → 429 `rate_limited`, 다른 사용자는 영향 없음; 같은 댓글 추천 두 번째 → 409 `already_recommended`, 동시에 두 요청(`Promise.all`)을 보내도 `recommendCount`는 1 증가; 숨김 댓글 추천 → 404; 신고 중복은 204로 무시되고 `reports` 행은 1개; 응답 JSON 어디에도 `user_id`·`email`·`author` 없음; 비로그인 401.
- [ ] **Step 2: 실패 확인** — `node --test gimyo/test/comments.test.js` FAIL.
- [ ] **Step 3: 구현** — 추천·신고 중복 방지는 DB 유니크 제약으로, 충돌을 잡아 409/무시로 변환(애플리케이션 선조회 금지). 속도 제한은 메모리 맵.
- [ ] **Step 4: 통과 확인 + 체크포인트** — PASS, 전체 PASS.

### Task 7b: 신고 5건 자동 숨김 — GPT-6-astra (2026-12-01 사용자 확정)

**Files:** Modify `gimyo/src/db.js`(`gimyo_comments.hidden_by TEXT CHECK(hidden_by IN ('auto','admin'))` 열 추가 + 이미 만들어진 DB용으로 `PRAGMA table_info` 로 열이 없으면 `ALTER TABLE ... ADD COLUMN`), `gimyo/src/comments.js`, tests `gimyo/test/comments.test.js`·`gimyo/test/db.test.js`.

**Interfaces:** `report(userId, commentId, reason)` 는 신고 저장과 자동 숨김 판단을 한 트랜잭션(`BEGIN IMMEDIATE`)에서 한다. 열린(`open`) 신고의 서로 다른 사용자 수가 `AUTO_HIDE_REPORTS = 5` 이상이고 댓글이 숨김 상태가 아니면 `hidden=1, hidden_by='auto'` 로 바꾸고 `audit_log`(`actor_id` NULL, `actor_email` 'system', `action` 'auto_hide', `target_id` 댓글 id, `detail` '신고 N건')에 남긴다. 신고들은 `open` 으로 둔다. 응답은 항상 204(자동 숨김 여부를 알리지 않음).

- [ ] **Step 1: 실패하는 테스트** — 4명 신고 → 숨김 아님; 5번째 서로 다른 사용자 신고 → `hidden=1`, `hidden_by='auto'`, 오늘의 픽 `featured` 에서 빠짐, `audit_log` 1행; 같은 사용자의 중복 신고는 건수에 안 더해짐(4명+중복 → 숨김 아님); 6번째 신고가 와도 `audit_log` 는 1행(재기록 없음); `Promise.all` 로 5·6번째를 동시에 신고해도 `auto_hide` 기록 1행; `dismissed`/`actioned` 신고는 건수에서 제외; 숨겨진 댓글에 추가 신고는 저장은 되되 재숨김 기록 없음; `hidden_by` 열이 없는 옛 DB 를 `openDb` 가 열면 열이 추가됨.
- [ ] **Step 2: 실패 확인** — `node --test "gimyo/test/*.test.js"` 에서 새 테스트만 FAIL.
- [ ] **Step 3: 구현** — 위 인터페이스대로. 건수는 `SELECT count(DISTINCT user_id) FROM reports WHERE comment_id=? AND status='open'`.
- [ ] **Step 4: 통과 확인 + 체크포인트** — 전체 PASS.


### Task 8: 운영자 도구(본인 전용) — GPT-6-astra

**Files:** Create `gimyo/src/admin.js`, `gimyo/test/admin.test.js`; Modify `gimyo/src/routes.js`, `gimyo/src/http.js`(정적 서빙에서 `/admin.html`·`/admin.js`에도 같은 가드 적용).

**Interfaces:**
- Produces: `adminGuard(ctx) -> void | throws 403/401` — 루프백 주소(`127.0.0.1`, `::1`, `::ffff:127.0.0.1`) **그리고** `ctx.user?.isAdmin`. `createAdmin({ db, collector, now }) -> { reports(status), hide(adminId, commentId, reason), restore(adminId, commentId), dismiss(adminId, reportId), hiddenComments(), audit(limit), refresh() }` — 계약 §7. 모든 쓰기는 `audit_log`에 기록.

- [ ] **Step 1: 실패하는 테스트 작성** — 비로그인 → 401; 로그인했지만 `ADMIN_EMAILS`에 없음 → 403 `admin_only`; `ADMIN_EMAILS` 비어 있으면 아무도 통과 못 함; 운영자 이메일이지만 원격 주소(`remoteAddress:'203.0.113.5'`를 주입)에서 → 403; 대소문자 다른 이메일 로그인도 운영자; `hide` 후 `/api/picks/today`의 `featured`에서 빠지고 열린 신고가 `actioned`; `restore` 후 다시 후보에 포함될 수 있음(고정된 ID에 있었다면 복귀); 자동 숨김된 댓글도 신고 목록(status=open)에 `hiddenBy:'auto'` 로 나오고, `restore` 하면 그 댓글의 열린 신고가 모두 `dismissed` 로 정리되어 새 신고 5건이 쌓여야 다시 자동 숨김됨; `hide` 는 `hidden_by='admin'`; `dismiss` 후 신고 목록(status=open)에서 빠짐; `audit`에 행동·대상·운영자 이메일이 남음; 삭제 API는 존재하지 않음(DELETE 경로 404); 키가 없을 때 `refresh` → 409 `youtube_not_connected`.
- [ ] **Step 2: 실패 확인** — `node --test gimyo/test/admin.test.js` FAIL.
- [ ] **Step 3: 구현** — 연결 주소는 `req.socket.remoteAddress`만 신뢰하고 `X-Forwarded-For` 등은 읽지 않는다.
- [ ] **Step 4: 통과 확인 + 체크포인트** — PASS, 전체 PASS.

### Task 9: 화면 기반 — API 클라이언트, 로그인, 피드·상세 연결 — Neon

**Files:** Create `gimyo-web/api.js`; Modify `gimyo-web/index.html`(스크립트 추가, 시험용 스위치 제거), `gimyo-web/app.js`, `gimyo-web/style.css`; Test: `agent-browser`로 서버(`FIXTURE=1 DEV_LOGIN=1`)를 띄워 확인(스크립트는 인라인, 서버는 `127.0.0.1`, 끝나면 종료).

**Interfaces:**
- Consumes: 계약 §1~3. Task 1~4 완료 후 시작.
- Produces: `window.GimyoApi = { config(), me(), loginGoogle(credential), loginDev(email), logout(), feed({tag,limit}), video(id), ... }` — 모든 호출은 `fetch(path,{credentials:'same-origin'})`, 상태 변경은 `X-Gimyo: 1` 헤더, 오류는 `{ code, message }`로 던짐. `app.js`는 `sample-data.js` 대신 서버 데이터로 홈·태그·카드·상세·'유튜브에서 보기'·접기·구간 묶어 보기를 그린다(UI·문구·동작은 현재와 동일, 구간 묶어 보기 계산은 클라이언트에서 `video().comments`의 `timeLinks`로).
- 로그인 UI(내 정보): `config().googleClientId`가 있으면 Google Identity Services 버튼(`https://accounts.google.com/gsi/client`), 없고 `devLogin`이면 '[시험용] 이메일로 로그인' 입력(실제 인증 아님 문구), 둘 다 없으면 '구글 로그인이 아직 설정되지 않았어요' 안내. 로그인 상태에서만 내 보관함·내 채널 관리 탭이 열린다(현재 잠금 화면 유지). 로그아웃 버튼.

- [ ] **Step 1: 확인 항목 작성** — 서버 기동(`FIXTURE=1 DEV_LOGIN=1`) 후: 홈에 영상 카드가 서버 데이터로 그려짐(어린이용 시험 영상은 없음); 태그 '폐가' 선택 시 서버가 필터; 상세에서 시각 링크·구간 묶어 보기 동작; dev 로그인 후 `/api/me`가 사용자를 돌려주고 새로고침해도 유지; 로그아웃 후 잠금 화면; 서버가 꺼졌을 때 홈에 오류 안내(빈 화면 아님).
- [ ] **Step 2: 구현 전 상태 확인** — 현재 페이지가 샘플 데이터라 위 항목 중 서버 연동 항목이 실패함을 확인.
- [ ] **Step 3: 구현** — `app.js`에서 `localStorage` 상태 중 서버가 맡는 것(내 채널·차단·북마크·픽·시험용 로그인)은 이 작업에서 로그인 상태 기준으로 이관 준비만 하고 실제 이관은 Task 10·11. 이 작업의 범위는 읽기 화면과 로그인.
- [ ] **Step 4: 통과 확인 + 체크포인트** — 확인 항목 통과, 금지 문구·`innerHTML` 검색 0건, 콘솔 오류 0건, 서버 종료 확인.

### Task 10: 화면 — 내 페이지 서버 연동(북마크·내 채널 관리·탈퇴) — Neon

**Files:** Modify `gimyo-web/api.js`, `gimyo-web/app.js`, `gimyo-web/index.html`, `gimyo-web/style.css`.

**Interfaces:**
- Consumes: 계약 §4, Task 5 완료. Produces: `GimyoApi.state()`, `addBookmark/removeBookmark/reorder`, `addChannel/removeChannel/block/unblock/resetChannels`, `deleteAccount()`.

- [ ] **Step 1: 확인 항목 작성** — dev 로그인 후: 카드에서 담기→보관함에 표시·새로고침 후 유지; 위/아래·빼기·'처음부터 재생'과 자동 다음(마지막에서 멈춤)이 서버 순서로 동작; 채널 추가(핸들)·중복 추가 방지·빼기·차단·해제·숨기기 토스트와 되돌리기가 서버에 반영; 차단하면 홈에서 사라지고 보관함은 숨김만; 어린이용 북마크는 '재생할 수 없는 영상'; '처음 상태로 되돌리기'는 채널만; 탈퇴(확인 단계) 후 로그아웃·데이터 삭제; 비로그인 담기/숨기기는 '로그인이 필요해요' 안내.
- [ ] **Step 2: 실패 확인** — 이전 상태에서 서버 반영 항목 실패.
- [ ] **Step 3: 구현** — 시험용 로그인 스위치와 `gimyo_web_demo_login_v6`·30일 잔재를 제거, 서버가 맡는 `localStorage` 키는 읽지도 쓰지도 않는다(2026-12-01 이후 서버가 맡는 데이터는 localStorage 를 쓰지 않는다. 비로그인 픽 선택도 저장하지 않음).
- [ ] **Step 4: 통과 확인 + 체크포인트** — 항목 통과, 금지 문구·`innerHTML` 0건, 콘솔 오류 0건, 서버 종료.

### Task 11: 화면 — 오늘의 픽·기묘튜브 댓글·추천·신고 — Neon

**Files:** Modify `gimyo-web/api.js`, `gimyo-web/app.js`, `gimyo-web/index.html`, `gimyo-web/style.css`.

**Interfaces:**
- Consumes: 계약 §5~6, Task 6·7 완료. Produces: `GimyoApi.picksToday()`, `pick(videoId)`, `postComment(videoId,text)`, `recommend(commentId)`, `report(commentId,reason)`.

- [ ] **Step 1: 확인 항목 작성** — 픽 카드가 서버 후보·집계로 그려지고 새로고침해도 같은 3개 댓글; 로그인 상태에서 추천(+1, 두 번째 불가, 목록·순서는 안 바뀜), 댓글 쓰기(빈/링크 차단 안내, 성공 시 '내일부터 반영' 안내), 신고 버튼(사유 선택 없이 한 번 누르면 접수 안내, 두 번째는 '이미 신고했어요'); 비로그인 추천·쓰기·신고는 '로그인이 필요해요'; 비로그인은 픽을 고를 수 없고(클릭 시 '로그인이 필요해요', 기기 저장 없음) 상단에 '오늘의 픽은 로그인한 뒤에 고를 수 있어요.' 안내(2026-12-01 확정, 화면 반영 완료).
- [ ] **Step 2: 실패 확인** — 이전 상태에서 실패.
- [ ] **Step 3: 구현** — 댓글 텍스트는 `textContent`만, 작성자 표시 없음. 신고 확인은 한 번 클릭으로 끝(모달 없음).
- [ ] **Step 4: 통과 확인 + 체크포인트** — 항목 통과, 금지 문구 0건, 콘솔 오류 0건, 서버 종료.

### Task 12: 운영자 화면 — Neon

**Files:** Create `gimyo-web/admin.html`, `gimyo-web/admin.js`; Modify `gimyo-web/style.css`(관리자 전용 스타일은 같은 파일 끝에 구역으로 추가).

**Interfaces:** Consumes: 계약 §7, Task 8 완료. Produces: 신고 목록(댓글 내용·신고 수·사유), 댓글별 '숨기기'/'복원'/'신고 기각', 숨긴 댓글 탭, 최근 운영 기록 탭, '영상 지금 수집' 버튼.

- [ ] **Step 1: 확인 항목 작성** — 운영자(dev 로그인 `ADMIN_EMAILS`에 있는 이메일)로 `/admin.html`에서 신고 목록 표시, 숨기기→홈 픽 카드에서 즉시 빠짐, 복원, 기각, 감사 기록 표시; 일반 사용자·비로그인은 403/401 안내만 보이고 목록이 안 그려짐; 일반 화면 어디에도 운영자 링크가 없음.
- [ ] **Step 2: 실패 확인** — 파일이 없어 404.
- [ ] **Step 3: 구현** — 모든 텍스트 `textContent`, 숨기기에는 확인 한 단계('정말 숨길까요?'), 삭제 버튼은 만들지 않는다.
- [ ] **Step 4: 통과 확인 + 체크포인트** — 항목 통과, 콘솔 오류 0건, 서버 종료.

### Task 13: 통합 검토와 보안 점검 — Claude (GPT-6-astra가 화면 코드, Neon이 서버 API 준수 교차 검토)

**Files:** Create `gimyo/test/e2e.test.js`(실제 서버 + 가짜 구글/유튜브로 로그인→북마크→픽→댓글→신고→운영자 숨김 전체 흐름), `docs/superpowers/reviews/2026-11-30-gimyo-security-review.md`.

- [ ] **Step 1: 전 흐름 e2e 테스트 작성** — 위 흐름이 한 번에 통과하고, 일반 사용자가 `/api/admin/*`를 호출하면 403, 탈퇴 후 데이터 0건, 응답 전체에 `YOUTUBE_API_KEY` 값과 쿠키 원본 토큰이 포함되지 않음을 문자열 검색으로 확인.
- [ ] **Step 2: 보안 점검 수행** — `agent-skills:security-and-hardening` 체크리스트로 헤더·쿠키·CSRF·세션 고정·IDOR·속도 제한·입력 검증·비밀 노출·의존성(없음)·정적 파일 경로 탈출·운영자 가드를 서버 코드에서 직접 확인하고 결과(통과/수정/남은 위험)를 문서에 기록.
- [ ] **Step 3: 교차 검토 반영** — GPT-6-astra가 `gimyo-web/*.js`의 XSS·민감정보·CSRF 헤더 누락을, Neon이 `gimyo/src/routes.js`가 계약 §1~7의 경로·상태코드·필드를 그대로 지키는지를 읽기 전용으로 검토해 지적 사항을 해당 담당에게 되돌려 수정.
- [ ] **Step 4: 통과 확인 + 체크포인트** — `node --test` 전체(옛 앱 포함) PASS, 금지 문구·`innerHTML` 0건, 남은 위험을 사용자에게 보고.

### Task 14: 실행 안내와 문서 정리 — Claude

**Files:** Create `.env.example`, `docs/gimyo-local-run.md`; Modify `docs/superpowers/specs/2026-11-24-gimyo-tube-tag-board-design.md`(구현 단계·현재 구현 갱신), `docs/archive/gimyo-tube-decisions.md`(구현 상태).

- [ ] **Step 1: `.env.example` 작성** — 변수 이름과 설명만(값 없음): `YOUTUBE_API_KEY`, `GOOGLE_CLIENT_ID`, `ADMIN_EMAILS`, `PORT`, `DEV_LOGIN`, `FIXTURE`, `DB_PATH`.
- [ ] **Step 2: 실행 안내 작성** — PowerShell 기준 실행 명령(`npm run gimyo`), 처음 한 번 해야 할 일(구글 클라우드 OAuth 클라이언트 ID 만들기: 승인된 JavaScript 원본에 `http://localhost:3000`), `.env` 만드는 법, 시험 모드(`FIXTURE=1 DEV_LOGIN=1`), 운영자 화면 주소와 접속 조건, 데이터 위치(`data/gimyo.db`)와 지우는 법, 문제 해결(401 키 오류 등).
- [ ] **Step 3: 설계·결정 문서 갱신** — 6절 현재 구현 상태와 8절 단계를 실제 구현 결과로 바꾸고, 확인하지 못한 것을 그대로 남긴다.
- [ ] **Step 4: 체크포인트** — 문서 안의 명령을 안내문 그대로 실행해 서버가 뜨고 `/api/config`가 응답하는지 확인 후 종료.

---

## 실행 순서와 담당

| 순서 | 작업 | 담당 | 선행 |
|---|---|---|---|
| 1 | T1 → T2 → T3 → T4 | GPT-6-astra | 계약 |
| 2 | T9 | Neon | T4 |
| 3 | T5 | GPT-6-astra | T4 (T9와 병렬) |
| 4 | T10 | Neon | T5, T9 |
| 5 | T6 → T7 | GPT-6-astra | T5 (T10과 병렬) |
| 6 | T11 | Neon | T7, T10 |
| 7 | T8 | GPT-6-astra | T7 (T11과 병렬) |
| 8 | T12 | Neon | T8 |
| 9 | T13 → T14 | Claude (+교차 검토) | 전체 |

- Claude는 각 작업이 끝날 때마다 산출물을 직접 읽고 테스트를 돌려 통과를 확인한 뒤 다음 담당에게 넘긴다(보고만 믿지 않는다).
- 한 작업은 한 담당만 파일을 수정한다(`gimyo/`=GPT-6-astra, `gimyo-web/`=Neon). 계약을 바꿔야 하면 담당이 Claude에게 알리고 Claude가 계약을 먼저 고친다.

## 사용자에게 필요한 것 (구현 시작 전 또는 중간에)

1. **YouTube Data API 키** — `AIza`로 시작하는 39자 키를 `.env`의 `YOUTUBE_API_KEY`에 넣기(이전에 53자 값이 들어가 401이 났음). 키가 없어도 `FIXTURE=1`로 전부 개발·시험 가능, 실제 영상 연결만 키가 있어야 한다.
2. **구글 OAuth 웹 클라이언트 ID** — Google Cloud 콘솔에서 OAuth 동의 화면(테스트 모드, 본인 계정 추가)과 웹 클라이언트 ID를 만들고 승인된 JavaScript 원본에 `http://localhost:3000` 추가 후 `.env`의 `GOOGLE_CLIENT_ID`에 넣기. 없으면 `DEV_LOGIN=1` 시험용 로그인으로 개발한다(실제 구글 로그인만 보류).
3. **운영자 이메일** — `.env`의 `ADMIN_EMAILS`에 본인 구글 이메일(채팅에 적지 말고 `.env`에만).
4. 확정(2026-12-01): 비로그인은 오늘의 픽 불가, 신고는 사유 선택 없이 한 번 누르면 접수, 서로 다른 로그인 사용자 5명이 신고하면 자동 숨김(운영자가 복원 가능).
