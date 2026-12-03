# 표준 태그 파이프라인·하드 모드 개편(옵션 A) Implementation Plan

> **For agentic workers:** Paseo 에이전트에 위임해 실행한다(1단계 서버=main_gpt, 2단계 화면=main_gemini). 체크박스로 추적.

**Goal:** 규칙 사전 JSON 하나로 영상 태그 정규화와 하드 모드 노출 판정을 처리하고, 기존 데이터에 안전하게 적용한다.

**Architecture:** 순수 함수 파이프라인(`tag-pipeline.js`)이 JSON 규칙을 읽어 영상마다 표준 태그·하드 모드 전용 여부·숨김 여부를 계산한다. 수집 시 저장하고, 저장값이 없으면 읽을 때 같은 함수로 계산한다.

**Tech Stack:** Node v24(`node:sqlite`, `node:test`), 외부 패키지 없음.

**Spec:** 계약서 §6b '2026-12-03 개정', `docs/gimyotube-handover-optionA.md`, `docs/gimyotube-rules-optionA.json`

## Global Constraints
- 1단계는 `gimyo/` 만(main_gpt), 2단계는 `gimyo-web/` 만(main_gemini). 실제 DB(`data/gimyo.db`)·`.env` 열지 말 것. 커밋·푸시는 진행자가 사용자 확인 후.
- 사용자 승인 범위: 실 DB 마이그레이션은 '복사본 검증 → 백업 → 사용자 최종 승인 후' 에만. 이번 작업에서 실 DB 실행 금지.
- 시험은 변경과 관련된 파일만(전체 `npm test` 는 마지막 1회만 허용). YouTube 실호출 금지.
- 안내 문구(2단계): 하드 모드 OFF 에서 채널을 추가할 때 `직접 추가한 채널은 하드 모드 켜짐 상태에서 표시됩니다`(짧게, 이 문구 그대로).

## Review Focus
1. 채널명 유니코드 변형(`홍시네마 𝘏𝘰𝘯𝘨𝘊𝘪𝘯𝘦𝘮𝘢`)·공백 차이로 채널 매칭 실패 → 하드 모드 전용으로 오분류.
2. 규칙에 없는 채널·태그 0개 영상에서 오류 없이 빈 배열.
3. `horror_override_patterns` 예외(콜 오브 듀티 + 시청자 공포썰) 유지.
4. 재시작 시 재수집이 일어나지 않아야 함(채널 제거·규칙 변경만 있는 경우).
5. 새 열이 비어 있는 옛 행도 OFF/ON 에서 올바르게 읽힘.

### Task 1: 규칙 파일과 파이프라인
**Files:** Create `gimyo/config/tag-rules.json`(옵션 A JSON 복사), `gimyo/src/tag-pipeline.js`, test `gimyo/test/tag-pipeline.test.js`
**Interfaces:** Produces `loadRules(): Rules`(JSON 1회 로드·검증), `runPipeline(video: {title, channelName, tags: string[]}, rules?): {excluded: boolean, hidden: boolean, tags: string[], hardOnly: boolean}`.
- [ ] 실패 시험 → 구현(5단계, 계약서 §6b 그대로) → 통과. 시험: 인수인계서 §2 예시들, Review Focus 1~3.

### Task 2: 저장·수집·마이그레이션
**Files:** Modify `gimyo/src/db.js`(ADD COLUMN, 기본값), `gimyo/src/collector.js`(수집 때 적용·`딱봐도` 제외·재수집 판정), `gimyo/default-channels.js`(딱봐도 제거, tone 제거); Create `gimyo/scripts/retag.js`; tests `gimyo/test/tag-migration.test.js`, `refresh-signature.test.js`(필요분)
**Interfaces:** Consumes Task 1 `runPipeline`. Produces `retag.js --db <path> [--apply]`.
- [ ] 실패 시험 → 구현 → 통과. 시험: Review Focus 4(옛 서명 승격·재수집 안 함·새 채널 추가 시에는 재수집), 스크립트 모의 실행/백업/`--apply`.

### Task 3: 피드·픽·칩·상세
**Files:** Modify `gimyo/src/feed.js`, `picks.js`, `content-filter.js`(대체/축소), `config.js`, `routes.js`; tests `feed.test.js`·`hard-mode.test.js`·`featured-hard-tags.test.js`·`channel-tone.test.js`·`content-filter.test.js` 갱신
- [ ] 실패 시험 → 구현 → 통과. Review Focus 5 포함. 계약서 §6b 개정 항목 전부.

### Task 4: 복사 DB 검증 보고
- [ ] `%TEMP%` 복사본(`.db`+`-wal`)에 `retag.js --apply` 실행 후 인수인계서 §4 체크리스트 7개 중 서버로 확인 가능한 항목(규칙 분리, 제외 채널, 비공포 필터링, 태그 누락 0건, 스팸 태그 제거, OFF 4개 채널만, 표기 통일)을 수치로 보고.

### Task 5 (2단계, main_gemini): 화면
**Files:** Modify `gimyo-web/app.js`, `tag-selector.js`, `index.html`(안내 문구), `style.css`(필요 시)
- [ ] 서버 표준 태그 그대로 카드 표시, 칩 OFF/ON 동적 전환·ON→OFF 비허용 선택 초기화, 카드 태그 클릭 = 칩 선택과 동일 필터, `미스터리` 통일·`무서운이야기` 제거, 하드 모드 OFF 에서 채널 추가 시 안내 문구.
