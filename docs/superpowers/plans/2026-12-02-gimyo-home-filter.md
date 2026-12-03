# Gimyo Home Filter Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development or superpowers:executing-plans to implement task by task. Existing Paseo implementers are already assigned; do not start duplicate workers.

**Goal:** 승인된 카드 태그 선택, 보수적인 홈 필터, 안내 및 공포 게임 기본 채널 교체를 구현한다.

**Architecture:** 서버의 feed 경계에서 비공포 영상만 제외하고 원본 데이터와 개인 북마크는 보존한다. 프론트는 원본 태그에서 대표 태그를 선택하고 고정 안내를 표시한다.

**Tech Stack:** 기존 Node.js/node:sqlite, node:test, vanilla JS/HTML/CSS. 새 의존성이나 AI 서비스는 없다.

**Spec:** `docs/superpowers/specs/2026-12-02-gimyo-home-filter-design.md`.

## Global Constraints

- `D:\J\04`의 기존 작업 파일을 보존한다. Git 루트는 상위 `D:\J`, 전체 프로젝트가 미추적이므로 기존 코드를 새 코드로 오인하지 않는다.
- `.env`, 실제 DB, 개인 정보, 기존 북마크를 변경하거나 로그로 노출하지 않는다. 커밋·푸시하지 않는다.
- 애매한 영상은 표시하고, 태그 공통 문구만으로 장르를 확정하지 않는다.
- 원본 tags를 변경하지 않는다. 카드 표시용 선택과 서버 검색·필터는 서로 별개다.

## Review Focus

- 공포 태그가 붙은 배그·일상 영상이 제목의 비공포 신호를 무시하고 통과하지 않아야 한다.
- ‘배신이 일상인 … 좀비 게임’처럼 부정 키워드가 섞인 공포 소재는 유지한다.
- 기존 DB에 설명 필드가 없거나 빈 값이어도 동작해야 한다.
- 홈 필터 때문에 기존 북마크와 직접 상세를 없애지 않는다.
- 이미 투표한 오늘의 픽을 다른 영상으로 바꾸지 않는다.

## Task 1: 카드 태그와 안내 — 기존 화면 담당

**Files:** `gimyo-web/tag-selector.js`, `tag-selector.test.js`, `app.js`, `index.html`, 필요 시 `style.css`.

- [x] 원본 태그의 장르 중복/채널명/빈 후보 및 제목 관련 선택 테스트를 먼저 실패시킨다.
- [x] 순수 선택 모듈을 구현하고 홈·상세에 연결한다.
- [x] 홈 안내를 기존 수집 안내와 독립적으로 추가한다.
- [x] 테스트 및 390px 브라우저 표시를 확인한다.

## Task 2: 홈 필터와 채널 교체 — 기존 서버 담당

**Files:** `gimyo/src/feed.js`, 분류 모듈, `youtube.js`, `collector.js`, `db.js`, `picks.js`, `gimyo/default-channels.js`, 해당 `gimyo/test/*`.

- [x] 비공포/공포 혼합/애매함, description 마이그레이션, 북마크·상세 및 확정 픽의 동작 테스트를 먼저 실패시킨다.
- [x] 보수적인 분류 및 feed 제한 전 필터를 구현한다.
- [-] 필요한 설명 저장 — 하지 않음: 제목만으로 판정하기로 정하고 안내 문구를 사실에 맞게 고쳤다(2026-12-02).
- [x] 기본 채널 두 자리를 수탉/김왼팔로 교체한다.
- [x] 서버 테스트를 실행하고 계약·제약을 보고한다.

## Task 3: 통합 확인 및 재인계 — Codex 진행자

- [x] 실제 파일을 읽고 별도 리뷰로 요구사항 누락을 확인한다.
- [x] `npm.cmd test`로 루트·서버·프론트 선택 테스트를 모두 실행한다.
- [x] 격리된 메모리 DB로 실제 앱 서버를 열어 홈 필터·안내·상세 접근·390px 표시를 확인한다.
- [x] 테스트 서버를 종료하고 실행 안내 및 `docs/2026-12-02-codex-claude-handoff.md`를 갱신한다.


## 2026-12-02 Claude 재개 결과

- 제목 공포 신호 확대(귀신·저주·소름 등), 기본 채널 목록 변경 시 즉시 수집, 카드 태그 허용 사전 면제·서로 다른 분류 우선을 추가로 구현·검증했다.
- 변경 후 `npm test` 204개 통과(루트+서버+화면). 격리 DB·실서버·브라우저로 홈 필터(제외 4편은 홈에서 빠지고 상세 200, 북마크 보존, 오늘의 픽 후보 제외 대상 아님), 안내 문구, 390px 가로 넘침 없음을 확인했다.
