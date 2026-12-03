# 기묘튜브 로컬 서버 프로젝트 — 전체 인수인계 (2026-12-03)

> 이 문서는 새로 들어온 에이전트가 **한 번 읽고 프로젝트 전체를 파악**하도록 쓴 인계 문서다. 사실(직접 확인) / 추정 / 미확인을 구분했다. 다른 문서와 상충하면 **이 문서 > `gimyo-tube-decisions.md` > 설계 문서 > 이전 인계 문서(`2026-12-02-codex-claude-handoff.md`)** 순으로 최신을 따른다. 사용자의 새 지시는 항상 이 문서보다 우선한다.

## 0. 먼저 지킬 것 (5줄)

1. **커밋·푸시·pull·reset 금지.** (프로젝트 `D:\J\04`는 git 루트 `D:\J`에서 통째로 미추적이다. 사용자가 허락한 적 없음.)
2. **`D:\J\04\.env`(비밀 키)와 `D:\J\04\data\gimyo.db`(사용자 실제 DB, 사용자 1명 포함)는 열지도·고치지도·지우지도 않는다.** 시험은 메모리 DB나 임시 폴더의 복사본으로 한다.
3. **에이전트(자기 자신 포함)의 "통과" 보고는 증거가 아니다.** 직접 읽고, 직접 실행하고, 수치로 확인한다. 이 프로젝트에서 보고와 실제가 어긋난 일이 여러 번 있었다(§11).
4. **사용자가 요청하지 않은 기능은 만들지 않는다.** 모호하면 짧게 확인한다(선택지는 `AskUserQuestion`). 사용자는 비개발자다 — **쉬운 한국어, 결론 먼저, 확인 못 한 것은 확인 못 했다고** 쓴다.
5. 서버를 띄웠으면 **반드시 종료하고 포트가 닫혔는지 확인**한다. 사용자가 켜 둔 서버(포트 3000)는 건드리지 않는다.

## 1. 한 줄 요약과 현재 상태

**기묘튜브**: 시청자가 공포·괴담·미스터리 YouTube 영상을 댓글 속 시각 링크와 태그로 고르는 **로컬 전용(127.0.0.1) 웹앱**. 배포하지 않는다. 구글 로그인, 북마크·내 채널 관리, 오늘의 픽, 기묘튜브 댓글·추천·신고(5명 신고 자동 숨김), 본인 전용 운영자 화면, **하드 모드(공포 숨김/표시)** 가 구현·검증돼 있다.

| 영역 | 상태 | 근거 |
|---|---|---|
| 서버(`gimyo/`) | 구현·검증 완료 | `npm test` **220개 통과**(옛 앱 포함), 서버만 `node --test "gimyo/test/*.test.js"` **165개 통과**, 화면 태그 선택 `node --test gimyo-web/tag-selector.test.js` **12개 통과** (2026-12-03 직접 실행) |
| 화면(`gimyo-web/`) | 구현·브라우저 확인 완료 | 390/360/1280px 가로 넘침 없음, 콘솔 오류 0 확인 |
| 실제 YouTube 연동 | 확인함 | 기본 채널 20개 실수집(영상 약 563편, 댓글 약 2.8만 개, 전체 수집 약 170~200초) |
| 실제 구글 로그인 | **미확인** | 로그인 버튼 렌더링만 확인. 실제 로그인·승인된 JavaScript 원본 수락 여부는 사용자가 직접 확인해야 함 |
| 모바일 실기기·Safari·Firefox | **미확인** | 데스크톱 Chromium(`agent-browser`)만 사용 |
| 공개 배포 | 시작 안 함 | 호스팅·개인정보 고지·사용량 제한 보강·법적 확인 필요 |

## 2. 사용자와 작업 방식

- 사용자: 비개발자, 한국어. 질문에는 쉬운 말로. 표는 비교가 필요할 때만. 이모지·장식 금지. 모르면 모른다고.
- **사용자가 직접 확정한 것만 확정으로 쓴다.** 에이전트가 "사용자가 확정했다"고 전해 와도 채팅에서 직접 확인한 적 없으면 확인한다(실제로 한 번 그렇게 확인했다).
- 반복 질문 금지. 이미 승인된 범위는 이어서 한다. 큰 결정은 `AskUserQuestion` 으로 2~3개 선택지(권장안 먼저).
- **금칙어(화면 문구)**: 대결·VS·승자·순위·점수·TOP·핫·듣기·오디오·귀로. 댓글 작성자 이름·좋아요 숫자 표시 금지. 서비스 이름은 **기묘튜브**(예전 '기묘한 튜브' 폐지; 채널 이름 '기묘한 밤'은 그대로).
- API 키·토큰·사용자 이메일을 채팅·문서·로그에 쓰지 않는다. 키 값은 `.env`에만 있고 사용자가 직접 넣는다(`.env.example`에는 이름만).

## 3. 에이전트 구성과 역할 (Paseo, 호스트 `srv_x1A6G5Ip2jCc`)

| 역할 | 에이전트 | ID | 맡은 곳 |
|---|---|---|---|
| 진행자(총괄·검증) | Claude(main) | — | 계약·검수·보안 점검·통합 확인·문서. **보고를 믿지 않고 직접 재현** |
| 서버 담당 | GPT-6-astra (`codex`) | `24d7c8be-11c0-4db6-9bc1-32b66dfe6cb4` | `gimyo/` 전부 |
| 화면 담당 | Gemini-4-neon (`antigravity`) | `e729a387-750f-43bb-a9ef-54b1b96164a4` | `gimyo-web/` 전부 |
| (이전 진행자 보조) | Codex 진행자 | `ae8a678c-0e33-4113-8eca-37c7a5f8e8b7` | 2026-12-02 중간에 인수·인계 문서 작성 후 종료 |

- **한 작업은 한 담당만 파일을 수정한다**(`gimyo/`=GPT-6-astra, `gimyo-web/`=Neon). 계약을 바꿔야 하면 계약서(`docs/superpowers/specs/2026-11-30-gimyo-api-contract.md`)를 먼저 고친다.
- **사용량 한도**: GPT-6-astra는 한도에 몇 번 걸렸다(메시지에 "try again at …"). 한도 오류가 나면 완료했다고 주장하지 말고 그 시각 이후에 이어서 시킨다. 풀렸는지는 작업이 실제로 도는지로 알 수 있다.
- **파일 권한 주의(EPERM)**: GPT-6-astra가 만든 일부 파일(`gimyo/src/content-filter.js` 등)은 Claude 계정에서 저장이 거부된 적이 있다(`rename`·`open` EPERM). 권한을 바꿔 우회하지 말고 **그 파일의 담당 에이전트에게 시킨다.**
- 에이전트에게 시킬 때 넣는 문구: 테스트 먼저(실패 확인 후 구현), `.env`·실제 DB·git 금지, 담당 밖 폴더 수정 금지, 끝나면 시험 서버 종료·포트 확인, "수정 전/후 수치와 확인하지 못한 것을 나눠서 보고".
- 브라우저 확인은 `agent-browser`(CLI) 세션으로 한다. 권한 요청이 오면 명령 내용을 읽고(가짜 계정·`127.0.0.1`·`.env` 미열람인지) 승인한다.

## 4. 환경과 실행

- Node v24.22(내장 `node:sqlite`·`node:test`), **외부 npm 패키지 없음**. Windows 11. 셸은 Git Bash(`/tmp`는 Windows 경로가 아님 — 아래 함정 참고)와 PowerShell.
- 실행: `cd D:\J\04` → `npm run gimyo` → `http://localhost:3000`. 안내문: `docs/gimyo-local-run.md`.
- 전체 시험: `npm test`(= `node --test`, 옛 앱 + `gimyo/test` + `gimyo-web/*.test.js`). 서버만: `node --test "gimyo/test/*.test.js"`(**따옴표 glob 필수**, `node --test gimyo/test` 는 이 Node 에서 실패).
- `.env` 변수(이름만): `YOUTUBE_API_KEY`, `GOOGLE_CLIENT_ID`, `ADMIN_EMAILS`, `DEV_LOGIN`, `FEATURED_TAGS`(선택), 그 밖에 `PORT`, `FIXTURE`, `DEFAULT_CHANNELS`, `DB_PATH`. **`.env` 에는 `DEFAULT_CHANNELS` 가 없어 코드 기본 20개를 쓴다.**
- 모드: 키가 있으면 live, 없거나 `FIXTURE=1` 이면 샘플(fixture). `DEV_LOGIN=1` 은 이메일만으로 시험 로그인(구글 클라이언트 ID가 있으면 운영자 이메일은 거부, 시험용 계정은 운영자 불가). **사용자 `.env`에 `DEV_LOGIN=1` 이 켜져 있다 — 구글 로그인 확인 후 지우길 권장했다.**

### 시험할 때의 함정과 요령
- Git Bash의 `/tmp/x.db` 를 Node 에 넘기면 `D:\tmp\x.db` 가 된다(이미 `D:\tmp\ap.db` 가 이렇게 남아 있다). Node 에 경로를 넘길 땐 `W=$(cygpath -w /tmp)` 로 Windows 경로를 만든다.
- **YouTube 사용량 없이 시험하는 방법**: 수집해 둔 DB(`%TEMP%\boot.db`, 영상 563편)를 **같은 폴더에 복사**(`boot.db` + 있으면 `-wal`)해서 쓰고, 서버를 `YOUTUBE_API_KEY=invalid-test-key GOOGLE_CLIENT_ID= ADMIN_EMAILS= node --env-file=.env gimyo/server.js` 로 띄운다(환경변수가 `.env` 파일 값보다 우선). 수집이 인증 오류로 즉시 실패하고 캐시로 응답한다. **WAL 때문에 `.db` 만 복사하면 빈 DB가 되어 실제 수집이 시작될 수 있다.**
- 실제 키를 쓰는 전체 수집은 약 1,200 사용량 단위(하루 한도 10,000)와 약 3분이 든다. 2026-12-02에 여러 번 했다. 꼭 필요할 때만.
- 사용자 DB 경로 `data/gimyo.db` 는 쓰지 말고, `DB_PATH` 를 임시 폴더로 준다. 시험 계정은 가짜 이메일(`@example.com`)만 쓰고 끝나면 탈퇴 API로 지운다.

## 5. 아키텍처

```
브라우저(gimyo-web, 순수 JS) ──fetch──> gimyo/server.js (node:http, 127.0.0.1) ──> SQLite(data/gimyo.db)
                                              │
                                  YouTube Data API v3 / Google ID 토큰 검증
```

### 서버 `gimyo/`
| 파일 | 역할 |
|---|---|
| `server.js` | `createApp(config, deps)` 조립 + 진입점(시작 시 백그라운드 수집·1시간 확인 타이머 `unref`) |
| `src/config.js` | 환경변수 → 설정(`FEATURED_TAGS` 최대 12, 기본 20채널, `fixture`) |
| `src/http.js` | 라우터, Host/CSRF(`X-Gimyo: 1`)/본문 16KB/보안 헤더, 정적 서빙, 운영자 가드(본문 읽기 전에 인증) |
| `src/session.js`, `auth.js` | 세션(해시만 저장, `gimyo_sid` HttpOnly), 구글 ID 토큰 검증, 시험용 로그인 |
| `src/youtube.js` | YouTube API 클라이언트(키가 오류·로그에 안 남게) |
| `src/collector.js`, `collection.js` | 수집(채널별 최근 30편 + 댓글), 24시간 갱신·30일 삭제, **기본 채널 목록 서명이 바뀌면 즉시 재수집**, 백그라운드 수집·10분 재시도 간격 |
| `src/feed.js` | 피드(채널 필터, 태그 검색, **seed 기반 랜덤 순서**, 홈 필터, 하드 모드), 상세 |
| `src/content-filter.js` | `classifyContent`(일상·게임 제외), `classifyTone`(hard/soft/unknown), `visibleInOff`(채널 성격 규칙) |
| `default-channels.js` | 기본 채널 20개 `{name,input,tone}` |
| `src/userdata.js` | 북마크·내 채널·차단·탈퇴(`deleteAccount`) |
| `src/picks.js` | 오늘의 픽(날짜×하드모드별 후보 쌍, **기묘튜브 댓글 실시간 상위 3개**, **YouTube 댓글 상위 3개**) |
| `src/comments.js` | 댓글·추천·신고(5명 신고 자동 숨김, 속도 제한 1분 5개) |
| `src/admin.js` | 운영자(숨김·복원·기각·기록·수집, 삭제 없음). 루프백 + 구글 로그인 운영자 이메일 |
| `fixtures/videos.json` | 샘플 모드 영상 |
| `test/*.test.js` | 서버 시험 19개 파일(`e2e.test.js` 가 전 흐름) |

DB 테이블: `users sessions user_channels bookmarks picks gimyo_comments(hidden_by) comment_recs reports channels videos yt_comments audit_log daily_pairs(예전, 더는 안 읽음) daily_pair_sets(날짜,hard별 후보 쌍) default_channels(입력→채널ID 매핑) app_state(기본 채널 서명 등)`. 새 테이블·열은 `CREATE TABLE IF NOT EXISTS`/안전한 마이그레이션으로만 추가한다(기존 DB 불변).

### 화면 `gimyo-web/`
`index.html`(홈·상세·내 페이지·로그인), `admin.html`(운영자), `app.js`(대부분 로직, 약 3,830줄, 2026-12-03 확인), `api.js`(`window.GimyoApi`), `tag-selector.js`(+`.test.js`; 카드 태그 선택·공포 단어 판정 `isHardTagText`), `style.css`. `sample-data.js` 는 더 이상 쓰이지 않는다. **`innerHTML` 금지**(`textContent`/DOM 생성만).

## 6. 제품 결정 (확정, 사용자 직접)

**기본 구조**
- 한 목록 홈(내 채널 영상), 카드 순서 PC: 썸네일→제목→댓글 / 모바일: 썸네일→댓글→제목. 어린이용(`madeForKids !== false`) 영상 제외. '유튜브에서 보기' 링크, 구간 묶어 보기(실험 스위치), 스크롤바 테마색. 서비스 이름 **기묘튜브**.
- 로그인: **구글 로그인**(자체 비밀번호·메일 인증 철회), 탈퇴 유지. **비로그인**: 홈 보기·태그 검색·상세·유튜브 이동·오늘의 픽 보기 가능 / 보관함·채널 관리·픽 선택·댓글·추천·신고는 로그인 필요.
- 북마크→내 보관함(재생 목록, 자동 다음 재생), 내 채널 관리(추가·빼기·차단·해제·처음 상태로(채널만)), 내 페이지 3탭.
- 운영자 도구는 **본인만**: 루프백 접속 AND 구글로 로그인한 `ADMIN_EMAILS` 계정. 숨김·복원·신고 기각·기록만(삭제 없음). **로컬 운영만, 배포 안 함.**

**오늘, 당신의 픽**
- 한국시간 하루 1회 선택(로그인 전용). 후보 두 편은 날짜×하드모드 시드로 하루 한 번 고정. 대결 표현 없음. 접기/펼치기 있음(기본 펼침, 접은 상태는 그날만 `localStorage` `gimyo_pick_collapsed_v1`).
- 댓글(**2026-12-02 개정**): **YouTube 원본 댓글**(좋아요 많은 순, 8~200자·URL 없음·이모지/반복/타임라인 아님, 최대 3개)과 **기묘튜브 댓글**(추천 많은 3개, 동률은 최근 먼저)을 **둘 다** 보임. 기묘튜브 댓글은 **당일 바로 반영**(하루 고정·'내일부터' 폐지). 좋아요 숫자·작성자는 표시 안 함.
- 댓글 쓰기: 로그인 전용, 1~200자, 링크 금지, 1분 5개. 신고는 한 번 누르면 접수, **서로 다른 로그인 사용자 5명이 신고하면 자동 숨김**(복원하면 그 댓글의 열린 신고 정리 → 새 신고 5건이 쌓여야 재숨김).
- 영상이 많아 어떤 영상이 다시 후보가 되기까지 평균 수십 일 걸릴 수 있음 — 사용자가 알고 수용(후보를 무작위로 뽑고 이미 달린 댓글을 보여 주며 없으면 '아직 댓글이 없어요').

**태그·댓글 표시**
- 위쪽 태그 줄: 대표 태그 **최대 12개**(기본 공포·괴담·무서운이야기·미스테리·귀신·실화·흉가·공포라디오·공포툰·아날로그호러·공포게임·사건사고, `FEATURED_TAGS` 로 변경). 서버는 **지금 볼 수 있는 영상이 있는 태그만** 돌려줌. 모바일은 한 줄 가로 스크롤.
- **카드·상세 태그는 영상마다 최대 3개**: 장르 1 + 소재·형식 2(`tag-selector.js`, 사용자가 보낸 분류표를 허용 사전으로 사용, 서로 다른 분류 우선, 채널명·홍보어 제외).
- 긴 댓글: 카드 110자·상세 220자·구간 미리보기 120자로 자름. 카드용 댓글은 200자 초과 제외, 시각 5개 이상 나열형은 카드에 1개만. 구간 묶어 보기에서 한 댓글은 한 구간에만.

**홈 영상 순서·필터·하드 모드**
- 홈은 **접속할 때마다 다른 랜덤**: 화면이 페이지 열 때 만든 `seed` 를 그 접속 동안 계속 보내고(`/api/feed?seed=`), 서버가 그 값으로 섞은 뒤 `limit`(기본 60)로 자름. 오늘의 픽 후보 선정 등 내부 호출은 결정적 순서.
- **기본 채널 20개**(§7). 홈 필터: **제목**으로 명확히 공포와 관련 없는 영상(일상·브이로그·먹방·배그·롤·맛집·레시피·홈메이드·쇼핑·하울·마인크래프트·GTA 등)만 제외, 애매하면 보임, 공포 신호가 제목에 있으면 항상 공포 우선. 설명은 쓰지 않음(안내 문구 정정함). 상세·보관함은 영향 없음.
- **하드 모드**(공포를 무서워하는 사람용 스위치, 홈 최상단): **OFF(기본)** = 사건·사고(트루 크라임)와 미스터리 스토리텔링(기이한 실화·도시전설·역사 미스터리·괴담)만, 귀신·흉가 체험·무서운 인터뷰·괴물·AI 공포는 숨김 / **ON** = 모든 영상. 모드는 브라우저(`localStorage` `gimyo_hard_mode_v1`)에 저장하고 `hard=1` 을 `/api/feed`·`/api/picks/today`·`/api/config` 에 붙임(서버는 사용자별 저장 안 함, 잘못된 값 400 `bad_hard`). OFF 에서는 공포 단어가 든 태그도 위쪽 줄·카드·상세에서 숨김(화면 `isHardTagText` + 서버 `featuredTags` 필터, 단어 목록은 일치 확인).

## 7. 기본 채널 20개와 성격 (`gimyo/default-channels.js`)

| 성격 | 채널 | OFF(기본)에서 |
|---|---|---|
| hard(공포 전문) | 돌비공포라디오, 공포라디오0.4MHz 쌈무이, 윤시원, P.H여우, 강여름, 홍시네마, 백룸 한글자막, Cryptid Lab, 림툰_limtoon, 여우괴담, 으스스괴담극장, 수탉(@sutak_istp), 김왼팔, 종이필름(@Jongie_film, AI 공포), 선오고등학교(@seono_official, 이상현상 기록) | 전부 숨김 |
| soft(사건·미스터리) | 썸머썸머, 기묘한 밤 | 보임(제목에 공포 단어가 든 영상만 숨김, **채널 공통 태그는 무시**) |
| mixed | 이정푼, 철멍뭉, 딱봐도 | 제목에 사건·미스터리 단어가 있는 영상만 보임 |

- 입력 형식은 채널 ID(`UC…`)·`@핸들`·이름이 섞여 있다(이름으로 입력한 건 썸머썸머·기묘한 밤뿐). 모든 ID는 YouTube API로 직접 확인했다.
- 김블루·잠뜰 TV는 공포 관련 제목이 최근 30편 중 1~2편뿐이라 수탉·김왼팔로 교체(사용자 요청). 딱봐도는 2/30이지만 사용자가 빼라고 하지 않아 mixed 로 둠(빼기를 원하는지 미확정).
- 기본 채널 목록이 바뀌면 서버 시작 때 24시간을 기다리지 않고 바로 재수집(목록 서명을 `app_state` 에 기록, 전체 수집 성공 시 저장).
- **tone 판정 규칙 요약**(`content-filter.js`, 계약서 §6b): hard = 제목에 공포 신호(귀신·공포·흉가·폐가·폐교·괴물·괴생명체·섬뜩·좀비·백룸·심령·저주·유령·악령·악귀·퇴마·무당·오싹·소름·무서운·호러·고스트·ghost·haunted·scary·creepy·cryptid 등) 또는 원본 tags 에 강한 공포 태그(soft 채널은 태그 무시). soft = hard 아님 + 제목·태그에 사건·실화·범죄·실종·미스터리·괴담·도시전설 등. **hard 우선.** 영상 내용을 보고 하는 것이 아닌 **단순 단어 규칙**이라 오탐·누락이 있다.
- 실데이터 562편 기준 OFF 노출 **48편**(썸머썸머 24·기묘한 밤 19·철멍뭉 3·이정푼 2), 종이필름·선오고등학교·Cryptid Lab·백룸·윤시원·딱봐도는 OFF 0편. 전체 제목 목록: `docs/gimyo-hard-mode-off-visible-v2-2026-12-02.md`.

## 8. API 요약 (전체는 계약서 `docs/superpowers/specs/2026-11-30-gimyo-api-contract.md`)

- 공통: JSON, `X-Gimyo: 1` 필수(쓰기), `Host` localhost/127.0.0.1, 본문 16KB, 오류 `{error:{code,message}}`, 쿠키 `gimyo_sid`.
- `GET /api/config?hard=` → `{googleClientId, devLogin, mode, youtubeConnected, featuredTags[]}`
- `GET /api/feed?tag=&limit=&seed=&hard=` → `{videos, fetchedAt, stale, collecting, notice?}` (**수집을 기다리지 않음**: 캐시가 없으면 `videos:[]`+`collecting:true`, 화면은 20초마다 다시 읽음)
- `GET /api/video/:id` (상세, 홈 필터·하드 모드 영향 없음, 어린이용·만료는 404)
- 계정: `GET /api/me`, `POST /api/auth/google|dev|logout`, `DELETE /api/me`
- 내 데이터: `GET /api/me/state`, 북마크 `PUT/DELETE /api/me/bookmarks/:id`·`POST …/order`, 채널 `POST/DELETE /api/me/channels`, 차단 `POST/DELETE /api/me/blocked`, `POST /api/me/channels/reset`
- 픽·댓글: `GET /api/picks/today?hard=` → `{date,pair,picks,myPick,featured,youtube}`, `POST /api/picks`, `POST /api/comments`, `…/:id/recommend`, `…/:id/report`
- 운영자(루프백+구글 운영자 이메일): `/api/admin/reports|comments|audit|refresh` 등, `/admin.html`
- 새 채널 추가는 live 모드에서 즉시 그 채널만 수집, 해석 실패 422 `channel_not_found`. 샘플 모드는 입력을 이름으로 저장(200).

## 9. 정책·보안 요약

- YouTube: 영상·댓글은 저장 후 **30일 내 삭제**, **24시간마다 재수집**(30일 규칙의 영상 ID 적용은 구글만 판단 — 안전하게 30일 안 갱신/삭제로 대응). 어린이용 제외. 좋아요·작성자 비노출. 파생 지표(점수·순위) 금지 → 정렬은 단순 정렬만.
- 보안(`docs/superpowers/reviews/2026-12-02-gimyo-security-review.md`): 127.0.0.1 전용, Host/CSRF, 세션 해시 저장, 구글 서명 검증(가짜 키로 시험), 운영자 이중 잠금, IDOR 격리, 키 비노출(응답·감사 기록 검색으로 확인), XSS 시험 통과, 탈퇴 시 사용자 데이터 일괄 삭제.
- 남은 위험: 북마크·채널 개수 상한 없음·채널 추가마다 YouTube 호출(공개 전 필수 보강), 댓글 속도 제한은 메모리(재시작 시 초기화), 5명 신고 자동 숨김 악용 가능, `DEV_LOGIN=1`(로컬 다른 프로그램이 임의 이메일로 로그인 가능, 운영자는 막힘), 로그인 시도 제한 없음.

## 10. 검증 방법과 기준값

- 전체: `npm test` **220/220**. 서버 **165/165**. 화면 선택 **12/12**.
- 하드 모드 OFF: 복사한 `boot.db` + 코드 기본 20채널 → `/api/feed?limit=100&seed=a` 가 **48편**, `featuredTags`(OFF) = `괴담,미스테리,실화,사건사고`, ON 은 12개. 랜덤: 같은 seed 같은 순서·다른 seed 다른 순서·60편씩 8번이면 90편 전체 노출.
- 화면: 390px 에서 `document.documentElement.scrollWidth <= innerWidth`, 모든 카드 `.mini-tag` ≤ 3, OFF 에서 공포 단어 태그 0, 콘솔 오류 0, `innerHTML` 0건.
- 안전: 응답 본문·헤더에 API 키 문자열 0건(로그인 응답의 `Set-Cookie` 만 세션 토큰 예외).

## 11. 교훈 (같은 실수를 반복하지 말 것)

- 에이전트 보고를 그대로 믿었다가 어긋난 사례: 모바일 확인에서 태그 줄만 보고 **페이지 전체 가로 넘침**을 놓침(썸네일 추가 후 496px), 안내 문구가 "제목·설명·태그"라고 하는데 서버는 제목만 봄, 수집 시작을 `needsRefresh` 가 24시간만 봐서 새 채널이 안 들어옴, 제목 단어만으로 AI 공포(종이필름)·이상현상 기록이 OFF 에 샘, 공통 태그 때문에 기묘한 밤 전체가 숨겨짐. → **항상 실데이터 수치로 직접 확인.**
- 내 추정을 확인 없이 사실처럼 쓴 사례: "카드 안 태그에 `#공포`가 뽑힌다"(실제는 위쪽 태그 줄), "첫 수집은 몇 분"(실제 33초 → 20채널은 약 3분). → 측정한 수치만 말한다.
- 사용자가 켜 둔 서버는 **켜진 시점의 코드만** 쓴다. 기능을 추가한 뒤에는 사용자에게 서버 재시작을 안내한다(2026-12-02 사용자가 "랜덤이 아니다"라고 한 것은 오전 9:41에 켠 예전 서버였을 가능성이 크고, 12-03 09:02에 다시 켠 서버는 랜덤이 동작함을 GET 으로 확인).
- 복사 DB 시험에서 `.db` 만 복사하면 WAL 데이터가 빠져 빈 DB가 되고 실제 수집이 시작된다. 위험 방지: 환경변수로 잘못된 키 덮어쓰기.

## 12. 사용자 환경의 현재 상태 (2026-12-03 09:15 기준, 직접 확인)

- 사용자가 켠 서버가 `127.0.0.1:3000` 에서 돌고 있다(PID 6808, 12-03 09:02 시작, `node --env-file-if-exists=.env gimyo/server.js`). **이 서버는 R5·R6(괴생명체·섬뜩 단어 추가, 서버 `featuredTags` OFF 필터) 이전 코드**라서 `/api/config` OFF `featuredTags` 에 공포 단어(`공포`·`무서운이야기`)가 아직 들어 있다(화면이 걸러 주므로 사용자 화면에는 안 보임). 최신 코드를 쓰려면 사용자가 서버를 껐다 켜야 한다. 이 서버에서 읽기 전용 GET 으로 확인: 랜덤 동작(다른 seed 다른 순서), ON 20채널 분포, OFF 처음 20편 = 기묘한 밤 9·썸머썸머 10·이정푼 1.
- **"홈에 채널이 랜덤으로 안 뜬다"는 사용자 의견의 유력한 설명**: 하드 모드 OFF(기본)에서는 보이는 영상이 썸머썸머·기묘한 밤 두 채널이 대부분이다(설계대로). ON 으로 켜야 20채널이 섞인다. 사용자가 이를 원치 않으면 OFF 범위를 다시 협의해야 한다(미확정).
- `data/gimyo.db`: 사용자 1명·기존 영상 포함(12-02 오전 수집 120편, 채널 4개 시점) — **보존**. 새 기본 채널 20개는 서버를 켜면 약 3분 동안 백그라운드 수집(기존 영상은 계속 보임).
- 시험용 잔여물(원하면 사용자가 지움, 실행에 영향 없음): `D:\tmp\ap.db`, `data\neon-test.db*`, `%TEMP%` 의 `boot.db`·`lr2.db`·`all20.db` 등(**`boot.db` 는 시험 기준 데이터라 남겨 둘 것**), 에이전트 scratch 폴더.
- `.env` 키 이름: YOUTUBE_API_KEY, GOOGLE_CLIENT_ID, ADMIN_EMAILS, DEV_LOGIN (값은 열어 보지 않음). YouTube 키는 `AIza…` 형식 39자였을 때 정상 동작함(53자 `AQ.` 형식은 확인 못 함). 구글 OAuth 승인된 JavaScript 원본에 `http://localhost:3000` 필요(미확인).

## 13. 남은 일과 열린 질문

**사용자가 정해야 할 것**
1. 딱봐도(일반 유머)를 기본 채널에서 뺄지.
2. 하드 모드 OFF 가 두 채널 위주로 좁다는 점이 괜찮은지(사건·미스터리 채널을 더 넣을지, OFF 범위를 넓힐지).
3. 구간 묶어 보기에서 "한 댓글은 한 구간에만"(현재) vs 구간마다 그 시각 부분만 잘라 보여 주는 방식.
4. 썸머썸머 '베러티' 리뷰 2편(공포·스릴러 가능성)을 숨길지.
5. AI 댓글 필터 불필요(첫 버전 제외로 합의), 구간 묶어 보기의 공개 여부(III.L 개인 신청), 개인정보처리방침·댓글 법적 책임 — 모두 공개 단계 이슈(미정).

**확인이 필요한 것(사용자 직접)**
- 실제 구글 로그인(승인된 JavaScript 원본, 운영자 화면 진입), 휴대폰 실기기·Safari·Firefox, YouTube 플레이어 재생 중 영상이 사라질 때의 처리.

**가능한 후속 작업(요청 시)**
- 서버 시작 직후 첫 수집 대기(약 3분) UX 개선은 이미 백그라운드·안내 구현됨. 추가 필요 없음.
- 공개 배포를 하려면: 사용량 제한(북마크·채널 개수 상한, 로그인 시도 제한), 호스팅, 개인정보 고지, 쿼터 상한, 법적 확인.
- 기존 DB 파일의 AUTOINCREMENT 는 새 DB 에만 적용(기존 파일은 탈퇴 시 속도 제한 기록 삭제로 증상 차단).

## 14. 문서 지도

| 목적 | 파일 |
|---|---|
| **이 문서(최신 전체)** | `docs/2026-12-03-gimyo-project-handoff.md` |
| 실행·설정 안내(사용자용) | `docs/gimyo-local-run.md`, `.env.example` |
| API 계약(서버·화면 공통 원본) | `docs/superpowers/specs/2026-11-30-gimyo-api-contract.md` |
| 결정 사항 종합(사용자 확정 이력) | `gimyo-tube-decisions.md` |
| 제품 설계 | `docs/superpowers/specs/2026-11-24-gimyo-tube-tag-board-design.md`(2026-12-02 갱신) |
| 홈 필터 설계·계획 | `docs/superpowers/specs/2026-12-02-gimyo-home-filter-design.md`, `docs/superpowers/plans/2026-12-02-gimyo-home-filter.md` |
| 서버 구축 계획 | `docs/superpowers/plans/2026-11-30-gimyo-local-server.md` |
| 보안 점검 | `docs/superpowers/reviews/2026-12-02-gimyo-security-review.md` |
| 하드 모드 검토·OFF 노출 목록 | `docs/gimyo-hard-mode-review-2026-12-02.md`, `docs/gimyo-hard-mode-off-visible-v2-2026-12-02.md`(최신), `…off-visible-2026-12-02.md`(이전 판, 보존) |
| 이전 인계(Codex→Claude, 2026-12-02) | `docs/2026-12-02-codex-claude-handoff.md` |
| 토론 기록·원문 | `gimyo-tube-3way-debate-record.md`, `gimyo-tube-mypage-debate-record.md`, `docs/debate/*` |
| 옛 앱(하이라이트 파인더, 사용 안 함·수정 금지) | `server.js`, `src/`, `public/`, `test/`, `tools/`, `docs/superpowers/*2026-11-23*` |
| 목업 이미지 | `mockups/`(40개) |

## 15. 다음 에이전트가 처음 10분에 할 일

1. 이 문서와 계약서 §1·§2·§5·§6b 를 읽는다.
2. `npm test`(220개)로 기준선을 확인한다. 실패가 있으면 코드를 고치기 전에 원인부터 보고한다.
3. 사용자 요청이 오면: 담당 폴더를 확인(서버=GPT-6-astra, 화면=Neon)하고, 계약서를 먼저 고치고, 테스트 먼저 쓰게 하고, **끝난 뒤 복사한 `boot.db` 로 직접 재현**한다(§4·§10).
4. 마무리에 시험 서버 종료·포트 확인, 문서(`gimyo-tube-decisions.md`, 이 문서의 해당 절) 갱신, **커밋하지 않았다**고 말한다.
