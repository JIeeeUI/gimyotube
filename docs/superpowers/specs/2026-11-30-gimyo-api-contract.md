# 기묘한 튜브 — 서버·화면 API 계약 (로컬 서버 1차)

작성: 2026-11-30 · 근거: `2026-11-24-gimyo-tube-tag-board-design.md`(2026-11-30 3차 갱신). 서버(`gimyo/`)와 화면(`gimyo-web/`)은 이 문서만 보고 따로 만든다. 계약이 바뀌면 이 문서를 먼저 고친다.
표기: **[확정]** 사용자 결정 / **[가정]** 진행자 가정(사용자 미확정) / **[미확인]**.

## 0. 공통
- 로컬 전용: 서버는 `127.0.0.1`에만 바인딩한다. 기본 포트 3000(`PORT`). 배포하지 않는다 [확정].
- 모든 응답은 JSON(정적 파일 제외), `Cache-Control: no-store`. 오류는 `{ "error": { "code": "snake_case", "message": "한국어 한 문장" } }`.
- 인증: 쿠키 `gimyo_sid`(HttpOnly, SameSite=Lax, Path=/). 로그인하지 않으면 `GET /api/me`가 `{ "user": null }`.
- 상태를 바꾸는 요청(POST/PUT/PATCH/DELETE)은 헤더 `X-Gimyo: 1`이 있어야 하고, `Origin` 헤더가 있으면 서버 주소와 같아야 한다(아니면 403 `csrf`).
- `Host` 헤더가 `localhost` 또는 `127.0.0.1`(포트 포함)이 아니면 403 `bad_host`.
- 본문 최대 16KB(초과 413 `too_large`). 본문은 JSON(`content-type: application/json`).
- 시각은 ISO 8601 UTC 문자열. 날짜 구분은 한국시간(KST) `YYYY-MM-DD`.
- 영상 ID는 `^[A-Za-z0-9_-]{6,20}$`, 아니면 400 `bad_id`.

## 1. 설정·상태
`GET /api/config?hard=0|1` → `{ googleClientId: string|null, devLogin: boolean, mode: "live"|"fixture", youtubeConnected: boolean, featuredTags: string[] }`
- `featuredTags`: 홈 위쪽 태그 줄에 보일 대표 태그 [2026-12-02 정정: 처음에는 3개로 했으나 사용자가 '수집한 태그를 정리해 기본으로 들어가야 할 것들'을 원해 **최대 12개**로 바꿈; **카드 안 태그는 영상마다 3개**로 별개]. 운영자(본인)가 환경변수 `FEATURED_TAGS`(쉼표 구분, 앞의 `#`·공백 제거, 중복 제거, 13개 이상이면 앞의 12개)로 정하고, 비면 기본값 `공포,괴담,무서운이야기,미스테리,귀신,실화,흉가,공포라디오,공포툰,아날로그호러,공포게임,사건사고`(실제 수집 562편에서 각각 48~307편에 해당, 2026-12-02 측정). **서버는 응답할 때 지금 볼 수 있는 영상(제목 또는 태그에 일치, 홈 필터·어린이용 제외 적용 후, `hard` 값에 따른 하드 모드 필터 적용 후)이 1편 이상 있는 태그만 돌려준다.**
- `mode: "fixture"`는 YouTube 키가 없거나 `FIXTURE=1`일 때 샘플 영상으로 동작한다(화면에 '샘플 데이터' 표시).
- `devLogin`은 `DEV_LOGIN=1`일 때만 true(로컬 시험용, 실제 인증 아님).

## 2. 영상
```
Video = {
  id, title, channelId, channelName, durationSec, publishedAt,
  tags: string[],              // 제작자가 붙인 YouTube 태그(없으면 [])
  comments: [ { id, text, timeLinks: number[] } ],   // YouTube 댓글 원문, 카드용 최대 2개(선택 규칙은 아래 '카드용 댓글')
  noTimestampNote: boolean     // 시각이 있는 댓글이 하나도 없어서 추천 많은 댓글을 보여 주는 경우 true
}
```
- **카드용 댓글(Video.comments) 선택 [2026-12-02 사용자 요청: 쓸데없이 긴 댓글 정리]**: 후보에서 글자 수(코드 포인트)가 200자를 넘는 댓글은 뺀다. 시각 5개 이상이 든 '타임라인 나열형' 댓글은 카드에 최대 1개만 넣고 다른 일반 댓글을 먼저 채운다. 기존 정렬(시각 있는 것 먼저, 그다음 YouTube 좋아요 많은 순)은 유지하되 위 규칙이 앞선다. 후보가 모자라면 있는 만큼만(없으면 빈 배열). `GET /api/video/:id` 의 `comments`(상세)는 길이를 자르지 않고 그대로 주며, 화면이 자른다.
- 서버는 `madeForKids !== false`(true 또는 확인 안 됨)인 영상을 **어떤 응답에도 넣지 않는다** [확정].
- 댓글에는 작성자 이름·프로필·좋아요 숫자를 넣지 않는다 [확정]. 시각 있는 댓글을 우선하고, 없으면 YouTube 추천(likeCount) 많은 댓글을 쓴다(단순 정렬) [확정].

`GET /api/feed?tag=&limit=&seed=` → `{ videos: Video[], fetchedAt: string|null, stale: boolean, collecting: boolean, notice?: string }`
- **수집은 백그라운드** [2026-12-02: 기본 채널 20개로 첫 수집이 약 3분 걸림을 확인해 추가]: 서버가 켜질 때(실제 모드) 수집이 필요하면(데이터가 없거나 24시간이 지남) 요청과 상관없이 백그라운드로 시작하고, 이후에도 한 시간마다 확인한다. `/api/feed` 는 수집을 기다리지 않는다. 캐시가 있으면 그것을 주고(오래됐으면 `stale:true`), 캐시가 아직 없으면 `videos: []`, `collecting:true`, `notice:'영상을 처음 불러오는 중이에요. 몇 분 걸릴 수 있어요.'` 를 준다. 화면은 `collecting:true` 인 동안 안내를 보이고 20초마다 다시 읽는다. `collecting` 은 수집이 진행 중일 때만 true.
- 대상 채널 = 운영자 기본 채널 ∪ (로그인 시) 내 채널 − 차단 채널. 비로그인은 기본 채널만.
- `tag`는 '검색어'다: **제목에 그 단어가 들어 있거나(대소문자·공백 무시, 부분 일치 유지), 제작자 원본 태그 중 하나가 그 단어와 정확히 같은(대소문자·공백 무시, 앞의 `#` 제거) 영상만** 보인다. 없으면 전체. [2026-12-03 사용자 요청 '공포게임 태그를 눌렀는데 그 태그 없는 영상이 뜬다': 원본 태그의 부분 일치(예: `공포게임추천` 태그가 `공포게임` 검색에 걸림)를 없앴다. 실데이터 563편에서 `공포게임` 92→72편, `괴담` 260→250편 등 12개 대표 태그 모두 약 0~20% 감소로 측정.] 위쪽 태그 줄(`featuredTags`)의 '일치하는 영상이 있는 태그만' 판정도 같은 규칙을 쓴다. 화면은 태그를 눌러 검색 중일 때 결과 카드의 태그 칩에 그 태그를 꼭 보여 준다(원본 태그에 정확히 있을 때). `limit` 기본 60, 최대 100.
- **순서는 무작위** [확정 2026-12-02: 접속할 때마다 다른 랜덤]: 대상 영상을 태그로 거른 뒤 무작위로 섞고 `limit` 만큼 자른다(최신순 정렬을 쓰지 않음, 그래서 전체 영상이 고루 노출됨). `seed`(선택, 영문·숫자·`-`·`_` 1~32자)가 있으면 그 값으로 정해지는 순서(같은 seed 면 같은 순서), 없으면 요청마다 새 순서. 화면은 페이지를 열 때마다 새 seed 를 만들어 그 접속 동안 같은 seed 를 쓴다(태그를 눌러도 순서가 뒤집히지 않게). 형식이 틀린 seed 는 400 `bad_seed`. 오늘의 픽 후보 선정 등 서버 내부 호출은 이 무작위 순서를 쓰지 않고 지금처럼 결정적인 순서를 쓴다.
- **이어서 불러오기 [2026-12-03 사용자 확정: 안 A — 수집 개수·YouTube 사용량은 그대로, 이미 모은 영상만 끝까지 보여 줌]**: `GET /api/feed` 가 선택 쿼리 `offset`(정수 0 이상, 기본 0, 최대 10000)을 받는다. 같은 `seed`(와 같은 `tag`·`hard`)이면 `offset` 만큼 건너뛰고 `limit` 만큼 자른 **연속되는 겹치지 않는 조각**이 와야 한다(섞는 순서는 offset 과 무관하게 동일). `offset` 이 0 이 아닌데 `seed` 가 없으면 400 `seed_required`(seed 없이는 요청마다 순서가 달라 이어 붙일 수 없음). 형식이 틀린 offset 은 400 `bad_offset`. 응답에 `hasMore: boolean`(이 조각 뒤에 더 볼 영상이 있는지) 을 더한다. 영상이 더 없으면 `videos: []`·`hasMore:false`. 추가 YouTube 호출은 없다(저장된 데이터에서 자름). 화면은 목록 맨 아래에 다가가면 다음 조각을 요청해 이어 붙이고, `hasMore:false` 이면 멈춘다. 태그·하드 모드·로그인 상태가 바뀌면 처음(offset 0)부터 다시 시작한다. 영상 ID 가 겹치면 한 번만 보인다.
- 수집이 실패했으면 만료 전 캐시를 `stale: true`로 돌려주고, 캐시가 없으면 빈 목록과 `notice`.

`GET /api/video/:id` → `{ video: Video, comments: [ { id, text, timeLinks: number[] } ] }` (`comments`는 최대 100개, 시각 있는 댓글 먼저). 없으면 404 `not_found`.

## 3. 계정 (구글 로그인, 로컬)
- `GET /api/me` → `{ user: null } | { user: { id: number, email: string, isAdmin: boolean } }`
- `POST /api/auth/google` `{ credential: string }`(구글 ID 토큰) → 200 `{ user }` + 쿠키. 서명·`aud`(= `GOOGLE_CLIENT_ID`)·`iss`·`exp`·`email_verified`를 서버가 검증한다. 실패 401 `bad_token`. `GOOGLE_CLIENT_ID`가 없으면 404 `google_disabled`.
- `POST /api/auth/dev` `{ email: string }` → `devLogin`일 때만 동작(아니면 404 `dev_disabled`). 로컬 시험용 [확정: 로컬 한정].
- `POST /api/auth/logout` → 204, 쿠키 삭제.
- `DELETE /api/me` `{ confirm: true }` → 204. 이 사용자의 북마크·채널 설정·픽·댓글·추천·신고·세션을 모두 지운다(탈퇴) [확정].
- `isAdmin` = 로그인 이메일이 환경변수 `ADMIN_EMAILS`(쉼표 구분)에 있음. `ADMIN_EMAILS`가 비어 있으면 아무도 운영자가 아니다.

## 4. 내 데이터 (로그인 필요, 아니면 401 `login_required`)
- `GET /api/me/state` → `{ bookmarks: [ { videoId, savedAt, video: Video|null } ], myChannels: [ { key, name, isDefault } ], blockedChannels: [ { key, name } ] }`. `video`가 null이면 지금 목록에 없는 영상(화면은 '재생할 수 없는 영상'). 어린이용 영상의 북마크는 `video: null`로 내려가고 재생 대상이 아니다.
- `PUT /api/me/bookmarks/:videoId` → 204(이미 있어도 204, 순서는 맨 뒤). `DELETE /api/me/bookmarks/:videoId` → 204.
- `POST /api/me/bookmarks/order` `{ videoIds: string[] }` → 204. 현재 북마크 집합과 같은 ID만 허용(아니면 400 `bad_order`).
- `POST /api/me/channels` `{ input: string }`(이름·`@핸들`·채널 주소) → 201 `{ channel: { key, name } }`. 이미 있으면 200 같은 형태(중복 추가 안 함). 해석 못 하면 422 `channel_not_found`. 샘플(fixture) 모드에서는 YouTube 해석을 하지 않고 입력을 이름으로 그대로 저장하며 새 채널도 200으로 응답한다(2026-12-02 확인: 구현이 그렇게 동작).
- `DELETE /api/me/channels/:key` → 204. 기본 채널도 사용자가 뺄 수 있다(내 목록에서만).
- `POST /api/me/blocked` `{ channel: string }` → 204(차단하면 내 채널에서도 빠진다). `DELETE /api/me/blocked/:key` → 204.
- `POST /api/me/channels/reset` → 204: 내 채널·차단만 처음 상태로(북마크·픽은 지우지 않는다) [확정].
- `key`는 서버가 주는 불투명 문자열(채널 ID 또는 정규화한 이름). 화면은 그대로 되돌려 보낸다.
- **내 화면에서 영상 숨기기 [2026-12-03 사용자 요청: 채널은 좋은데 이 영상은 보기 싫을 때] — 2026-12-04 구현 시작(승인됨; 화면 배치는 바로 아래 '카드 개편' 블록이 대체)**: 로그인한 사용자가 영상 한 편을 **자기 홈 피드에서만** 숨긴다(운영자의 전체 숨김 §7 과는 별개). 숨긴 영상은 그 사용자의 `/api/feed` 결과(하드 모드 ON·OFF·태그 검색·이어서 불러오기 모두)에서 빠지고, 오늘의 픽 후보·보관함·북마크·상세(`GET /api/video/:id`)에는 영향 없다(오늘의 픽은 모두에게 같은 후보여야 하므로). 비로그인 요청은 `GET /api/feed` 결과가 그대로이고 숨기기 API 는 401 `login_required`.
  - 저장: 새 표(`CREATE TABLE IF NOT EXISTS`, 사용자 id·영상 ID·숨긴 시각, 기본키 (사용자, 영상)). 기존 DB 불변. 영상 데이터가 30일 뒤 삭제돼도 숨김 기록은 남는다. 탈퇴(`DELETE /api/me`) 시 이 표의 그 사용자 행도 함께 지운다(`deleteAccount` 일괄 삭제 목록에 추가). 사용자당 숨긴 영상 개수 상한은 두지 않는다(공개 전 한도와 함께 결정).
  - `POST /api/me/hidden-videos` `{ videoId: string }` → 204(이미 숨겼어도 204). 영상 ID 형식(영문·숫자·`-`·`_` 11자)이 틀리면 400 `bad_video_id`. `DELETE /api/me/hidden-videos/:videoId` → 204(없어도 204).
  - `GET /api/me/state` 에 `hiddenVideos: [ { videoId, title, channelName, hiddenAt } ]`(최근 숨긴 순)를 더한다. 영상이 이미 삭제돼 제목이 없으면 `title:''`, `channelName:''` 로 내려 화면이 '삭제된 영상'으로 보이게 한다. 숨김 시점에 영상 행이 있으면 제목·채널명을 숨김 표에 복사해 두어도 된다(담당 판단, 보고).
  - 응답에 다른 사용자의 숨김 정보는 절대 포함하지 않는다. 모든 쓰기는 기존 `X-Gimyo`·Origin 규칙을 따른다.
  - 화면: 홈 카드에 **`이 영상 안 보기`**(로그인 사용자에게만; 비로그인에게는 누르면 '로그인 후 사용할 수 있어요' 안내) 버튼을 둔다. 누르면 확인 팝업 없이 바로 숨기고 그 카드를 목록에서 빼며, 하단 안내(토스트)로 `이 영상을 내 화면에서 숨겼어요` + `되돌리기` 버튼을 잠시(약 8초) 보인다. 되돌리기는 `DELETE` 호출 후 목록을 처음(offset 0)부터 다시 읽는다. 내 페이지(채널 관리 쪽, 차단 채널 목록 옆)에 `숨긴 영상` 구역을 두고 항목마다 `다시 보기` 버튼을 둔다. 기존 `이 채널 숨기기` 문구는 `이 채널 안 보기` 로 바꾸고(동작 동일), 운영자 전용 버튼 문구는 `이 영상 숨기기(모두에게)` 로 바꿔 세 버튼의 범위가 글자로 구분되게 한다.

- **카드 개편 + 영상 제보 [2026-12-04 사용자 승인, 목업 이미지 기준]** (위 '내 화면에서 영상 숨기기'의 화면 항목 중 버튼 배치·`이 채널 숨기기`/운영자 버튼 문구는 이 블록이 대체한다):
  - **홈 카드 레이아웃**: 썸네일(우하단 길이 칩, 좌하단에 댓글 속 시각 링크 칩 최대 2개 — 누르면 기존 시각 링크와 같이 그 시각으로 이동) → 제목 → `채널 · 길이` → 태그 칩(서버 표준 태그, 클릭 필터 유지) → 버튼 줄 `▶ 유튜브에서 보기`(넓은 주 버튼) + 북마크 아이콘 버튼(접근 가능한 이름 `보관함에 담기`/담은 상태 `보관함에서 빼기`, 눈에 안 보이는 라벨) + `⋯` 메뉴 버튼(이름 `더보기`) → 맨 아래 `관련 댓글 N개` + `댓글 더 보기`/`댓글 접기` 토글. **댓글은 기본 접힘**이고, 토글은 **그 카드 하나만** 늘이고 줄인다(그리드 `align-items: start` 등으로 옆 카드 높이가 따라 늘어나지 않게). 접힘 상태는 저장하지 않는다. 댓글이 0개면 토글 줄을 만들지 않는다. 안내문(`#feed-curation-note`)은 제목 옆 작은 알약 모양으로 옮긴다(문구 그대로).
  - **`⋯` 메뉴**(키보드로 열고 닫기: Enter/Space 열기, Esc 닫기·버튼으로 포커스 복귀, 바깥 클릭 닫기, 화살표 이동, `aria-haspopup="menu"`·`role="menu"`/`menuitem`): 모든 사용자(로그인 사용자) = `이 영상 안 보기`, `이 채널 안 보기`(기존 `이 채널 숨기기`와 동작 동일), `공포 영상이 아니에요 (관리자에게 제보)`. **운영자는 위에 더해 구분선 아래 `이 영상 숨기기(모두에게)`**(누르면 카드 안에서 기존 방식으로 한 번 확인 후 `POST /api/admin/videos/:id/hide`; 카드·오늘의 픽 카드 모두 같은 항목). 비로그인은 세 항목을 눌렀을 때 `로그인 후 사용할 수 있어요` 안내. 이 영상 안 보기는 **운영자 포함 모든 로그인 사용자**가 자기 화면용으로 쓴다. 오늘의 픽 카드에는 `이 영상 안 보기`·`이 채널 안 보기`를 넣지 않고(픽 쌍은 모두에게 같음) 제보와 운영자 `모두에게` 항목만 둔다.
  - **영상 제보(새 서버 기능)**: 로그인 사용자가 '공포 영상이 아닌 것 같다'고 운영자에게 알린다. 제보만으로는 아무것도 숨겨지지 않고 운영자가 결정한다. 같은 사용자가 같은 영상을 두 번 제보해도 오류 없이 한 건(멱등). 새 표 `video_reports`(사용자 id·영상 ID·제보 시각·상태 `open|dismissed|actioned`, 기본키 (사용자, 영상), `CREATE TABLE IF NOT EXISTS`, 기존 DB 불변; 영상 데이터가 삭제돼도 유지; 탈퇴 시 그 사용자 행 삭제). 사용자 개별 제보 상한은 하루 30건(초과 429 `rate_limited`, 담당 판단 보고).
    - `POST /api/me/video-reports` `{ videoId }` → 204 (비로그인 401 `login_required`, 형식 오류 400 `bad_video_id`, 어린이용·존재하지 않는 영상 ID 도 형식만 맞으면 접수).
    - `GET /api/admin/video-reports?status=open|all`(기본 open, 다른 값 400 `bad_status`) → `{ reports: [ { videoId, title, channelName, count, firstReportedAt, hidden: boolean } ] }` 제보 많은 순(운영자에게도 제보자 신원은 보이지 않고 건수만). `POST /api/admin/video-reports/:videoId/dismiss` → 204(그 영상의 열린 제보를 `dismissed`). 운영자가 그 영상을 `POST /api/admin/videos/:id/hide` 로 숨기면 그 영상의 열린 제보는 자동으로 `actioned`. 복원 시 제보는 되살리지 않는다. 운영 기록(`audit_log`)에 `video_report_dismiss` 를 남긴다. 모두 기존 `adminGuard`(루프백+운영자 구글 로그인, 프록시 헤더 차단)와 CSRF 규칙을 따른다.
    - `/admin.html` 에 `제보된 영상` 탭: 제목·채널·제보 건수·`모두에게 숨기기`·`기각` 버튼(기존 숨긴 영상 탭 패턴 재사용).

## 5. 오늘, 당신의 픽 [확정: 동작 / 가정: 세부]
`GET /api/picks/today?hard=0|1` → `{ date, pair: [Video, Video] | null, picks: { [videoId]: number }, myPick: string|null, featured: { [videoId]: [ { id, text, recommendCount, createdAt, iRecommended: boolean } ] }, youtube: { [videoId]: [ { id, text, timeLinks: number[] } ] } }`
- 후보 두 편은 KST 날짜와 **하드 모드 값(hard)** 을 시드로 하루 한 번 정해 DB에 고정한다(같은 날 같은 모드에서는 바뀌지 않음; 모드가 다르면 후보 쌍도 따로 정해진다 — 하드 모드 OFF 쌍은 `tone` 이 hard 인 영상을 제외한 후보에서 고른다). 후보가 2편 미만이면 `pair: null`. 사용자의 선택(하루 1회, `picks` 행)은 영상 단위라서 모드를 바꿔도 그날 이미 고른 사용자는 다시 못 고른다.
- `picks`는 로그인 사용자들이 고른 수(없으면 0). 비로그인 사용자는 오늘의 픽을 고를 수 없다(화면에도 기기 저장을 하지 않고 '로그인이 필요해요'만 보인다) [확정 2026-12-01].
- `featured` [**2026-12-02 개정: 하루 고정 폐지**]: 요청할 때마다 그 영상의 보이는(숨김 아닌) 기묘튜브 댓글 중 **추천 수 많은 3개**를 계산한다(추천 수 내림차순, 동률은 **최근에 쓴 댓글 먼저** — 그래서 방금 쓴 댓글이 그날 바로 보임). 사용자 요청: '오늘의 픽은 당일에만 선정되는 건데 댓글이 다음날 반영되면 안 된다'. 이전의 '하루 한 번 고정(내일부터 반영)' 결정은 이 개정으로 대체한다.
- `youtube` [2026-12-02 신설, 사용자: '둘 다 보이게, 좋아요 많이 받은 것만']: 후보 영상마다 **YouTube 원본 댓글 중 좋아요(likeCount) 많은 순으로 최대 3개**. '영상과 관련 있는 댓글만'의 구현은 단순 규칙이다: 글자 수 8~200(코드 포인트), URL 없음, 이모지·기호만이거나 반복 문자열이 아님, 시각 5개 이상인 타임라인 나열형 아님. 좋아요 숫자·작성자는 응답에 넣지 않는다(기존 규칙). 후보가 모자라면 있는 만큼, 없으면 빈 배열.

## 6b. 하드 모드 (2026-12-02 사용자 요청·확정)

> **[2026-12-03 개정 — 옵션 A, 사용자 승인] 아래 '톤 판정(`classifyTone`)'·'채널 성격(`tone`)'·'soft 채널 예외'·'OFF 에서 보이는 영상의 정의' 중 영상 노출 판정은 이 개정이 대체한다.** 원본 명세: `docs/gimyotube-handover-optionA.md`, 규칙 사전(단일 기준·SSOT): `gimyo/config/tag-rules.json`(= `docs/gimyotube-rules-optionA.json` v1.1.0 의 복사본). 모든 정규식·채널 설정·칩 구성은 이 파일에서만 읽고 코드에 하드코딩하지 않는다. 일상·게임 제외(`classifyContent`)도 이 파일의 `off_topic_filter` 로 대체된다.
> - **파이프라인(수집 때 영상마다, 5단계, 인수인계서 §2)**: ①`excluded_channels`(딱봐도) 영상은 수집·노출 제외 ②제목이 `off_topic_filter.exclude_patterns` 에 걸리고 `horror_override_patterns` 에는 안 걸리면 숨김 ③채널별 `title_boilerplate_regex` 제거 제목(`cleanedTitle`)과 `orig_tag_boilerplate_substrings` 포함 원본 태그 제거(`cleanedOrigTags`) ④52→**53개** 표준 태그(`tag_rules`, priority 낮을수록 구체적)로 매칭해 **최대 3개**(`cleanedTitle` 매칭 → 채널 `default_tags[0]` 보장(3개 차면 앞 2개 + default_tags[0]) → `cleanedOrigTags` 매칭 → 나머지 `default_tags` 순). 화이트리스트에 없는 단어는 절대 저장·노출 안 함 ⑤`isHardModeOnly` = (채널명이 `hard_mode_config.off.allowed_channels`(그것이 알고싶다·궁금한 Y·썸머썸머·기묘한 밤)에 없음) 또는 (표준 태그 중 `blocked_tags` 포함).
> - **채널 매칭**: JSON 의 채널 키는 YouTube 에 저장된 채널 이름(`videos.channel_name`)과 비교한다(공백·유니코드 정규화). JSON 에 없는 채널(사용자가 직접 추가한 채널 포함)은 **하드 모드 전용**(`isHardModeOnly=true`)이고 `default_tags` 가 없어 표준 태그가 비어 있을 수 있다.
> - **저장**: `videos` 에 새 열(표준 태그 JSON, `hard_only` 0/1, `pipeline_hidden` 0/1, 규칙 버전)을 `ALTER TABLE ADD COLUMN`(기존 DB 불변·기본값 있음)으로 추가. 비공포 숨김은 삭제하지 않고 표시만(되돌릴 수 있게). 기존 vlog 제외·'일상 VLOG' 재생목록 제외·운영자 영상 숨김·어린이용 제외는 그대로 유지(파이프라인과 별개로 계속 적용).
> - **노출**: 하드 모드 OFF = `hard_only=0` 이고 숨김 아님인 영상만(피드·오늘의 픽 후보 모두). ON = 숨김·제외만 빼고 전부. 새 열이 비어 있는 기존 행은 읽을 때 같은 파이프라인을 메모리에서 계산해 쓴다(저장은 마이그레이션 스크립트가 담당).
> - **`Video.tags`** 는 이제 **표준 태그(최대 3개)** 이다(제작자 원본 태그를 더 이상 응답하지 않음). 목록·상세 모두. 카드 태그 클릭 = 같은 문자열을 `tag` 쿼리로 보낸 것과 같다.
> - **`GET /api/feed` 의 `tag`**: 저장된 표준 태그와 **정확히 같은(대소문자·공백 무시, `#` 제거) 영상만**. 제목 부분 일치·원본 태그 일치는 더 이상 쓰지 않는다(표준 태그 자체가 제목에서 뽑히므로).
> - **`featuredTags`(상단 칩)**: 하드 모드별로 JSON 의 `hard_mode_config.off|on.ui_filter_chips`(OFF 7개 / ON 14개) 순서 그대로, 단 **지금 볼 수 있는 영상이 1편 이상 있는 칩만** 돌려준다(클릭해서 0건이 나오지 않게). `FEATURED_TAGS` 환경변수는 더 이상 쓰지 않는다. 표기는 `미스터리`(`미스테리` 폐기), `무서운이야기` 칩 폐기.
> - **재수집 방지(할당량)**: 규칙·표준 태그 변경만으로는 YouTube 전체 재수집을 일으키지 않는다. 기본 채널 목록 서명은 '새 채널이 추가됐을 때'만 재수집을 일으키고(채널 제거·`딱봐도` 제외로는 재수집 안 함), 기존 DB 의 옛 서명이 '현재 목록 + 딱봐도'와 같으면 재수집 없이 새 서명 상태로 승격한다. 24시간 주기 갱신은 그대로.
> - **기존 데이터 반영**: 읽기 때 계산(위 '노출')으로 즉시 올바르게 보이고, 저장 반영은 별도 스크립트 `gimyo/scripts/retag.js --db <경로> [--apply]`(기본 모의 실행, `--apply` 일 때만 쓰기, 쓰기 전 같은 폴더에 백업 복사본 `.bak-<시각>` 생성)가 한다. **사용자 실제 DB(`data/gimyo.db`)에는 사용자가 따로 승인하기 전까지 실행·수정하지 않는다.**

- 공포를 접하기 무서워하는 사람을 위한 켜기/끄기. **OFF(기본)**: 사건·사고와 미스터리 스토리텔링(아래 정의)을 보여 주고 귀신·흉가 체험·무서운 인터뷰·괴물·AI 공포 같은 **공포 영상은 숨긴다**. **ON**: 모든 영상(사건·실화 + 공포)을 보인다. 애매한 영상의 OFF 보임 여부는 채널 성격으로 정한다(아래; 2026-12-02 실데이터 검토 후 '애매하면 모두 보임'에서 변경).
- API: `GET /api/feed`, `GET /api/picks/today`, `GET /api/config` 가 선택 쿼리 `hard=1`(ON)을 받는다(없거나 0 이면 OFF). 잘못된 값은 400 `bad_hard`. 서버는 사용자별 모드를 저장하지 않는다 — 화면이 브라우저(`localStorage`)에 저장하고 매 요청에 붙인다(로그인 여부와 무관). `POST /api/picks`·`/api/comments` 등 쓰기는 모드와 무관(후보 판정은 서버가 날짜·모드로 이미 정한 쌍 기준).
- **OFF 에서 보이는 영상의 정의 [2026-12-02 사용자 확정]**: ① **사건·사고(트루 크라임)** — 실제 범죄, 미제 사건, 실종, 해외 이슈; 현실적 충격·추리·분노; 태그 예 #사건사고 #실화 #미제사건 #범죄 #트루크라임 ② **미스터리 스토리텔링** — 기이한 실화, 도시전설, 역사 미스터리, 괴담; 호기심·찝찝함·기묘함; 태그 예 #미스터리 #기묘한이야기 #실화괴담 #도시전설 #스토리텔링. 반대로 **ON 에서만 보이는 공포**: 귀신·흉가 체험·무서운 인터뷰·괴물·AI 로 만든 공포 영상.
- **톤 판정** `classifyTone(video) → 'hard'|'soft'|'unknown'`(`gimyo/src/content-filter.js`): **hard** = 제목에 공포 소재 신호(귀신·공포·흉가·폐가·폐교·괴물·좀비·백룸·심령·저주·유령·악령·퇴마·무당·오싹·소름·무서운·호러·고스트·ghost·haunted·scary·creepy·cryptid·AI 공포 등)가 있거나 원본 tags 에 강한 공포 태그(귀신·흉가·폐가·지박령·악귀·백룸·scp·아날로그호러·공포)가 있음(안전 쪽으로 보수적). **soft** = hard 가 아니고 제목 또는 tags 에 위 ①②의 신호(사건·사건사고·실화·미제·범죄·트루크라임·실종·사이비·그알·살인사건·납치·재판·법정·수사·판결·피해자·가해자·논란·사기·학폭·불륜·가정폭력·미스터리·미스테리·괴담·실화괴담·도시전설·기묘한이야기·역사 미스터리·스토리텔링 등)가 있음. 둘 다 아니면 unknown. **hard 가 soft 보다 우선**(예: '무서운이야기 실화'는 hard). 이전 판의 '괴담은 hard' 규칙은 사용자의 정의(괴담=미스터리 스토리텔링)에 맞게 폐기한다. 제목·원본 태그만 보는 단순 규칙이며 영상 내용을 보고 하는 것이 아니다.
- **채널 성격(안전장치)** [2026-12-02: 제목만으로는 AI 공포(종이필름)·이상현상 기록(선오고등학교) 같은 공포가 OFF 에 새는 것을 실데이터로 확인해 추가]: 기본 채널마다 성격 `tone` 을 `gimyo/default-channels.js` 에 둔다 — `hard`(공포 전문: 돌비공포라디오, 공포라디오0.4MHz 쌈무이, 윤시원, P.H여우, 강여름, 홍시네마, 백룸 한글자막, Cryptid Lab, 림툰_limtoon, 여우괴담, 으스스괴담극장, 수탉, 김왼팔, 종이필름, 선오고등학교, 알론 공포 라디오), `soft`(사건·미스터리 중심: 썸머썸머, 기묘한 밤, 그것이 알고 싶다, 궁금한 이야기 Y), `mixed`(이정푼, 철멍뭉, 딱봐도, 스케줄, 시니컬, 슈말코). [2026-12-03 채널 6개 추가 — 사용자가 핸들만 줌: 그것이 알고 싶다 `@sbstruth`, 궁금한이야기 Y `@sbswhystory`, 스케줄 `@SCHZUL`, 시니컬 `@cynicalism`, 슈말코 `@sumalco`, 알론 공포 라디오 `@알론공포라디오`. **성격(tone)은 이름만 보고 진행자가 임시로 정했다**: 알론=hard(이름이 공포 라디오), 그알·궁금한이야기 Y=soft(사건 방송), 스케줄·시니컬·슈말코=mixed(내용을 모르므로 가장 보수적인 값). 실제 수집 후 제목으로 측정해 바꾼다. 기본 채널은 총 26개.] **OFF 에서의 보임 규칙**: 일상·게임 제외(`classifyContent`==non_horror)는 모드와 무관하게 먼저 적용. 그다음 영상의 tone=='hard' 이면 숨김, 채널이 `hard` 이면 숨김(채널 성격이 영상 판정보다 우선하는 안전 쪽), tone=='soft' 이면 보임, tone=='unknown' 이면 **`soft` 채널 영상만 보이고 `mixed` 채널 영상은 숨김**, 채널 성격이 없는 영상(사용자가 직접 추가한 채널 등)의 unknown 은 보임. ON 은 non_horror 만 제외하고 전부 보임. 채널 매칭은 기본 채널의 `name`(공백 정규화)과 영상의 `channel_name`, 또는 수집 때 기록한 입력→채널 ID 매핑으로 한다.
- **soft 채널 예외(R4)**: 채널 성격이 `soft`이면 원본 tags를 hard 근거로 사용하지 않고 제목의 hard 신호(호러·악귀 등)만 본다. mixed·성격 없는 채널은 기존처럼 태그도 hard 근거로 사용한다.
- **기존 `classifyContent`(일상·게임 제외)는 그대로 유지**하고(모드와 무관하게 non_horror 는 홈에서 제외), 하드 모드 필터는 그 위에 얹는다. 상세 화면·보관함·북마크는 하드 모드 필터의 영향을 받지 않는다.
- **브이로그·일상 영상 제외 [2026-12-03 사용자 요청]**: 하드 모드 OFF 에서 썸머썸머의 일상 영상이 너무 많이 보여, 아래 두 가지를 **홈 피드 제외(모드 ON·OFF 모두, 기존 `classifyContent` non_horror 와 같은 위치·같은 적용 범위)** 로 더한다. 상세·보관함·북마크는 영향 없음(기존 규칙 동일). ① **제목에 `vlog`(대소문자 무시, `브이로그`·`vlog` 포함 여부는 구현 담당이 `브이로그`도 함께 처리하되 보고)가 들어간 영상은 모든 채널에서 무조건 제외한다. 공포 단어가 같이 있어도 vlog 가 이긴다(사용자 말: "무조건").** ② **채널 '썸머썸머'의 재생목록 `PL4Q4wmoD74BmzIi5Y3sekgRwHzlwzwRAu`(이름 '일상 VLOG')에 든 영상은 제외한다.** 수집 때 YouTube `playlistItems.list`(1회 50편·1 사용량 단위, 페이지 반복)로 그 재생목록의 영상 ID 를 읽어 새 테이블(`CREATE TABLE IF NOT EXISTS`)에 저장하고, 영상 수집과 같은 24시간 주기·30일 삭제 규칙을 따른다. 재생목록 조회가 실패하면 수집 전체를 실패시키지 말고 이전 저장분을 유지한다(없으면 그냥 건너뜀). 재생목록 ID 는 기본 채널 설정(`default-channels.js`)의 해당 채널 항목에 둔다. 모든 응답에 API 키가 안 남는 규칙 유지.
- `POST /api/picks` `{ videoId }` (로그인) → 200 `{ picks, myPick }`. 하루 1회(KST), 오늘의 후보 두 편 중 하나만. 이미 골랐으면 409 `already_picked`, 후보가 아니면 400 `not_candidate`.

## 6. 기묘튜브 댓글·추천·신고 [확정: 로그인 전용, 픽 카드 한정]
- `POST /api/comments` `{ videoId, text }` (로그인) → 201 `{ comment: { id, text, createdAt } }`. 검증: 앞뒤 공백 제거 후 1~200자, `http://`·`https://`·`www.` 포함 금지(400 `bad_text`), 오늘의 후보 영상에만(400 `not_candidate`), 사용자당 1분에 5개까지(429 `rate_limited`). 작성자 이름은 저장·표시하지 않는다(내부적으로 `user_id`만 보관).
- `POST /api/comments/:id/recommend` (로그인) → 200 `{ recommendCount }`. 댓글당 사용자 1회(두 번째는 409 `already_recommended`). 숨김 댓글은 404.
- `POST /api/comments/:id/report` `{ reason?: string(≤100자) }` (로그인) → 204. 댓글당 사용자 1회(중복은 204로 무시). **자동 숨김** [확정 2026-12-01: 5명]: 한 댓글에 서로 다른 로그인 사용자의 열린(`open`) 신고가 5건 이상 쌓이면 서버가 그 댓글을 즉시 숨긴다(`hidden=1`, `hidden_by='auto'`). 그 댓글의 신고는 `open` 으로 남아 운영자 목록에 보이고(검토·기각·복원 가능), `audit_log` 에 `actor_email='system'`, `action='auto_hide'` 로 기록한다. 신고한 사용자에게는 항상 같은 204만 돌려주고(자동 숨김 여부를 알리지 않음), 화면은 다음 조회에서 댓글이 빠진 것만 보게 한다. 5번째 신고가 들어온 요청 안에서 신고 저장과 자동 숨김이 한 트랜잭션이다(동시에 5·6번째가 와도 한 번만 숨김).

## 7. 운영자 (본인만) [확정]
- 모든 `/api/admin/*`와 `/admin.html`은 ① 요청 연결 주소가 루프백(`127.0.0.1`/`::1`)이고 ② 로그인했고 `isAdmin`일 때만 동작한다. 아니면 403 `admin_only`(비로그인은 401 `login_required`).
- `GET /api/admin/reports?status=open|all` → `{ reports: [ { id, status, count, reasons: string[], firstReportedAt, comment: { id, videoId, text, createdAt, hidden: boolean, recommendCount } } ] }` (댓글 단위로 묶음, 신고 많은 순).
- 신고 목록의 `comment` 에 `hiddenBy: 'auto'|'admin'|null` 을 더한다(자동 숨김과 운영자가 숨긴 것을 구분).
- `POST /api/admin/comments/:id/hide` `{ reason?: string }` → 204(해당 댓글의 열린 신고는 `actioned`, `hidden_by='admin'`). `POST /api/admin/comments/:id/restore` → 204: 숨김을 풀고 그 댓글의 열린 신고를 모두 `dismissed` 로 정리한다(`hidden_by=null`). 그래서 복원한 댓글은 새 신고 5건이 다시 쌓여야 자동 숨김되고, 그 신고도 운영자 목록에 다시 나타난다.
- `POST /api/admin/reports/:id/dismiss`(신고 id는 `reports` 항목의 대표 id) → 204.
- `GET /api/admin/comments?hidden=1` → `{ comments: [...] }` 숨긴 댓글 목록(`hidden` 쿼리 값과 상관없이 숨긴 댓글만 돌려준다). `GET /api/admin/audit?limit=50` → 최근 운영 기록 `[ { at, actorEmail, action, targetId, detail } ]`.
- `POST /api/admin/refresh` → 204: 영상 캐시를 지금 수집한다(키 없으면 409 `youtube_not_connected`).
- **영상 숨김 [2026-12-03 사용자 요청: 필터로 못 거르는 일상 영상을 운영자가 직접 차단]**: 운영자(위 ①②를 만족하는 계정)만 영상을 숨기고 복원할 수 있다. 숨긴 영상은 **모든 사용자의 홈 피드(하드 모드 ON·OFF 모두)와 오늘의 픽 후보에서 빠진다.** 상세 화면·보관함·북마크는 기존 홈 필터와 같이 영향 없음. 숨김은 영상 데이터가 30일 뒤 삭제돼도 유지되어야 하므로 영상 행이 아니라 별도 테이블(`CREATE TABLE IF NOT EXISTS`, 영상 ID·제목 사본·숨긴 시각·숨긴 운영자 id)에 저장하고, 삭제는 만들지 않는다(복원만 있고 복원하면 다시 보임). 같은 영상을 두 번 숨겨도 오류 없이 멱등.
  - `POST /api/admin/videos/:id/hide` → 204 (없는 영상 ID 도 형식만 맞으면 허용하되 이미 숨김이면 그대로 204; 형식이 틀리면 400 `bad_video_id`). `POST /api/admin/videos/:id/restore` → 204.
  - `GET /api/admin/videos?hidden=1` → `{ videos: [ { id, title, channelName, hiddenAt } ] }` 숨긴 영상 목록(최근 숨긴 순).
  - 모든 숨김·복원은 `audit_log` 에 남긴다(action `video_hide`/`video_restore`, targetId=영상 ID).
  - **오늘의 픽 처리**: 이미 확정된(`daily_pair_sets`) 후보 쌍에 숨긴 영상이 들어 있으면, 그 쌍에 대해 아직 아무도 픽하지 않았을 때만 숨긴 영상을 같은 날·같은 모드의 시드 규칙으로 다른 후보로 교체한다. 이미 픽한 사용자가 있으면 쌍을 바꾸지 않고(현재처럼 쌍을 내려주지 않음) 보고에 적는다. 교체 구현은 담당이 최소로 하고 방식을 보고한다.
  - 화면: 운영자로 로그인한 경우에만(`GET /api/me` 의 `user.isAdmin===true`) 홈 카드와 오늘의 픽 카드에 '이 영상 숨기기' 버튼을 보인다(비운영자·비로그인에게는 DOM 에 만들지 않는다). 누르면 확인 한 번 후 `hide` 호출, 성공하면 그 카드를 목록에서 뺀다. 숨김 목록과 복원은 `/admin.html` 에 '숨긴 영상' 구역으로 둔다. 서버가 403 이면 아무것도 안 바꾼다(버튼 노출은 편의일 뿐, 보안은 서버 가드가 맡는다).
- 모든 운영자 동작은 `audit_log`에 남는다(되돌릴 수 없는 삭제는 만들지 않는다: 숨김·복원만).

## 8. 정책 규칙 (서버가 지킨다)
- YouTube로 받은 영상·댓글 정보는 **저장 후 30일을 넘기면 삭제**하고, 24시간이 지나면 다시 수집한다. 일시 오류는 이전 데이터 유지(만료 전까지만) [확정/제안].
- 어린이용(`madeForKids !== false`) 영상 제외 [확정].
- API 키는 서버 환경변수에만. 응답·로그·오류 메시지에 키를 쓰지 않는다 [확정].
- 화면의 문구에 '대결·승자·순위·점수·TOP·핫·듣기·오디오' 표현 금지, 댓글 작성자 이름 표시 금지.
