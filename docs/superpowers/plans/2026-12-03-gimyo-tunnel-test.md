# 기묘튜브 임시 터널 접속 Implementation Plan

> **For agentic workers:** 이 프로젝트는 Paseo 에이전트(서버=main_gpt)에 위임해 실행한다. 단계는 체크박스(`- [ ]`)로 추적한다.

**Goal:** `cloudflared` quick tunnel 로 생긴 `https://<무작위>.trycloudflare.com` 주소에서 기묘튜브가 동작하게 하되, 터널로는 운영자 기능이 절대 열리지 않게 한다.

**Architecture:** 환경변수 `TUNNEL_MODE=1` 일 때만 Host·CSRF·쿠키 규칙을 넓히고, 운영자 차단은 모드와 무관하게 프록시 흔적(헤더)이 있으면 항상 적용한다. 서버는 계속 127.0.0.1 에만 바인드한다.

**Tech Stack:** Node v24(`node:http`, `node:test`), 외부 패키지 없음.

**Spec:** `docs/superpowers/specs/2026-12-03-gimyo-tunnel-test-design.md`

## Global Constraints

- 수정 폴더는 `gimyo/` 만(서버 담당 main_gpt). 화면·옛 앱 수정 금지.
- commit·push·pull·reset 금지(커밋은 진행자가 사용자 확인 후). `D:\J\04\.env`·`data\gimyo.db` 열지 말 것. 포트 3000(사용자 서버) 금지, 시험은 포트 0(임의)·메모리 DB.
- `TUNNEL_MODE` 가 꺼져 있으면 현재 동작과 100% 같아야 한다(기존 시험 전부 통과, 기준선 전체 247 / 서버 184).
- 서버 바인드 `127.0.0.1` 변경 금지. 요청하지 않은 기능(한도·로그인 시도 제한·고정 주소) 금지.
- 테스트 먼저(실패 확인 후 구현). 쉬운 한국어 오류 문구는 `http.js` 의 `messages` 표에 추가.
- 보고: 바꾼 파일 / 시험 수치 / 확인하지 못한 것. 확인 못 한 것을 했다고 쓰지 말 것.

## Review Focus

1. Host 흉내: `evil-trycloudflare.com`, `a.b.trycloudflare.com`(다단계), `trycloudflare.com.evil.com`, 대문자·포트 붙은 `x.trycloudflare.com:443` → 모두 403 `bad_host`.
2. `Origin: https://<비터널 호스트>` 또는 `https://` 인데 Host 와 다름 → 403 `csrf`; 터널 모드가 꺼져 있으면 `https://x.trycloudflare.com` 도 403.
3. 프록시 헤더 대소문자·중복·빈 값(`X-Forwarded-For: ` 빈 값)도 운영자 차단으로 취급.
4. `Secure` 쿠키는 터널 모드이면서 `X-Forwarded-Proto: https` 일 때만; 터널 모드가 꺼져 있으면 그 헤더를 위조해도 `Secure` 가 붙지 않는다(기존 쿠키와 동일).
5. 루프백 IPv6 매핑(`::ffff:127.0.0.1`)으로 들어온 요청도 프록시 헤더가 있으면 운영자 차단.

---

### Task 1: 터널 모드 설정 + Host·CSRF·쿠키

**Files:**
- Modify: `gimyo/src/config.js`, `gimyo/src/http.js`, `gimyo/src/session.js`(쿠키 빌더), `gimyo/server.js`(배선)
- Test: `gimyo/test/tunnel-mode.test.js`(신규), 필요 시 `gimyo/test/config.test.js`

**Interfaces:**
- Produces: `loadConfig(env).tunnelMode: boolean`(`TUNNEL_MODE==='1'`); `hostGuard(req, opts?: { tunnelMode?: boolean })`, `csrfGuard(req, opts?: { tunnelMode?: boolean })` — `opts` 생략 시 현재 동작; 세션 쿠키 빌더가 선택 인자 `secure: boolean` 을 받아 `Secure` 를 더함.

- [ ] **Step 1: 실패 시험 작성** — `tunnel-mode.test.js`: ①모드 ON, Host `abc-1.trycloudflare.com` → 홈 200 ②Review Focus 1 의 흉내 호스트들 → 403 `bad_host` ③모드 ON, `POST` + `Origin: https://abc-1.trycloudflare.com` + `X-Gimyo:1` 통과, Review Focus 2 → 403 `csrf` ④모드 OFF 에서 터널 호스트 → 403 `bad_host` ⑤로그인 응답 `Set-Cookie`: 모드 ON + `X-Forwarded-Proto: https` → `Secure`·`HttpOnly`·`SameSite=Lax` 모두 포함, 모드 OFF + 같은 헤더 → `Secure` 없음.
- [ ] **Step 2: 실행해 실패 확인** — `node --test "gimyo/test/tunnel-mode.test.js"` → FAIL.
- [ ] **Step 3: 구현** — `config.js` 에 `tunnelMode` 추가; `hostGuard` 는 모드 ON 일 때만 정규식 `^[a-z0-9-]+\.trycloudflare\.com$`(소문자·포트 없음)를 추가 허용; `csrfGuard` 는 모드 ON 이고 Host 가 터널 형식일 때만 `Origin === https://<host>` 허용(기존 `http://<host>` 유지); 쿠키 `secure` 는 서버 배선에서 `tunnelMode && x-forwarded-proto==='https'` 로 계산. 호출부(`http.js` 의 98줄 부근 가드 호출)를 새 인자에 맞게 수정.
- [ ] **Step 4: 통과 확인** — 위 명령 PASS, 이어서 `node --test "gimyo/test/*.test.js"` 전체 통과.

### Task 2: 프록시 흔적이 있으면 운영자 차단(항상)

**Files:**
- Modify: `gimyo/src/admin.js`(`adminGuard`), `gimyo/src/http.js`(`/admin.html`·`/admin.js` 정적 가드, 73줄 부근)
- Test: `gimyo/test/tunnel-admin.test.js`(신규), 기존 `gimyo/test/admin.test.js` 가 계속 통과해야 함

**Interfaces:**
- Produces: `isProxied(req: IncomingMessage): boolean` — `cf-connecting-ip`·`cf-ray`·`x-forwarded-for`·`x-forwarded-host`·`forwarded` 헤더 중 하나라도 **존재**(빈 값 포함)하면 true. `http.js` 에서 export, `adminGuard` 와 정적 가드가 사용.

- [ ] **Step 1: 실패 시험 작성** — 운영자 로그인 상태에서 루프백 + 위 5개 헤더 각각(Review Focus 3·5: 대소문자·빈 값·`::ffff:127.0.0.1`) → `/api/admin/reports`·`/api/admin/videos?hidden=1`·`/admin.html`·`/admin.js` 모두 403 `admin_only`; 헤더가 없으면 지금처럼 200(기존 시험과 동일).
- [ ] **Step 2: 실행해 실패 확인.**
- [ ] **Step 3: 구현** — `isProxied` 추가, `adminGuard`·정적 가드 양쪽에서 호출(둘 중 하나만 고치지 말 것).
- [ ] **Step 4: 통과 확인** — `node --test "gimyo/test/*.test.js"` 전체 통과.

### Task 3: 시작 시 방어와 경고

**Files:**
- Modify: `gimyo/server.js`(진입점 검사·콘솔 경고) 또는 `gimyo/src/config.js`
- Test: `gimyo/test/tunnel-startup.test.js`(신규)

**Interfaces:**
- Consumes: Task 1 의 `loadConfig(env).tunnelMode`.
- Produces: 터널 모드에서 `googleClientId` 가 비었고 `adminEmails` 가 비어 있지 않으면 시작 함수가 오류(코드 `tunnel_needs_google_for_admin`)로 거부; 시작 성공 시 경고 한 줄 `시험용 로그인이 외부에 열려 있어요. 아는 사람에게만 주소를 알려 주세요.` 를 `console.warn`.

- [ ] **Step 1: 실패 시험 작성** — ①모드 ON + 클라이언트 ID 없음 + 운영자 이메일 있음 → 시작 거부 ②모드 ON + 클라이언트 ID 있음 → 시작 성공 + 경고 1줄(시험은 `console.warn` 을 가로채 확인) ③모드 OFF + 같은 조합 → 거부하지 않음(기존 동작).
- [ ] **Step 2: 실행해 실패 확인.**
- [ ] **Step 3: 구현** — 검사는 서버를 listen 하기 전에 수행.
- [ ] **Step 4: 통과 확인** — `npm test` 전체 통과, 수치 보고.

### Task 4: 안내 문서(진행자)

**Files:** Modify `docs/gimyo-local-run.md`(터널 절 추가: 켜는 방법·끄는 방법·한계), `.env.example`(`TUNNEL_MODE` 주석 한 줄, 값은 비움)

- [ ] **Step 1:** 서버 담당의 Task 1~3 결과 확인 후 진행자가 작성. **Step 2:** `cloudflared` 설치(winget)·실제 터널 연결·휴대폰 접속 확인은 진행자가 사용자와 함께 수행(서버 담당 작업 아님).

## 자체 점검
- 스펙 §설계 1~7 → Task 1(1~3,6), Task 2(4), Task 3(5), 시험(7)은 각 Task. 한계·위험은 스펙에 기록, 코드 변경 없음.
