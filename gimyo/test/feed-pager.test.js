'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Pager = require('../../gimyo-web/feed-pager.js');

function makeVideo(id) {
  return { id, title: '영상 ' + id, channelName: '테스트채널' };
}

test('초기 로드 후 다음 조각을 offset 누적 기준으로 이어 붙이고 hasMore:false에서 멈춘다', () => {
  let state = Pager.createInitialState();
  const initReq = Pager.beginInitialLoad(state);
  state = initReq.state;
  assert.equal(state.loadingInitial, true);
  assert.equal(Pager.canAutoLoadMore(state), false);

  const page1 = [makeVideo('v1'), makeVideo('v2'), makeVideo('v3')];
  const initRes = Pager.applyInitialSuccess(state, initReq.generation, { videos: page1, hasMore: true }, page1);
  assert.equal(initRes.applied, true);
  state = initRes.state;
  assert.equal(state.videos.length, 3);
  assert.equal(state.serverOffset, 3);
  assert.equal(state.hasMore, true);
  assert.equal(state.hasAppendedMore, false);
  assert.equal(Pager.canAutoLoadMore(state), true);

  const moreReq = Pager.beginLoadMore(state);
  assert.equal(moreReq.allowed, true);
  assert.equal(moreReq.offset, 3);
  state = moreReq.state;
  assert.equal(state.loadingMore, true);
  // 진행 중 중복 요청 방지
  assert.equal(Pager.beginLoadMore(state).allowed, false);

  const page2 = [makeVideo('v4'), makeVideo('v5')];
  const moreRes = Pager.applyLoadMoreSuccess(state, moreReq.generation, { videos: page2, hasMore: false }, page2);
  assert.equal(moreRes.applied, true);
  assert.deepEqual(moreRes.added.map((v) => v.id), ['v4', 'v5']);
  state = moreRes.state;
  assert.deepEqual(state.videos.map((v) => v.id), ['v1', 'v2', 'v3', 'v4', 'v5']);
  assert.equal(state.serverOffset, 5);
  assert.equal(state.hasMore, false);
  assert.equal(state.hasAppendedMore, true);
  assert.equal(Pager.canAutoLoadMore(state), false);
});

test('영상 ID 중복은 한 번만 표시하고 serverOffset은 서버 응답 개수 기준으로 진행한다', () => {
  let state = Pager.createInitialState();
  const req1 = Pager.beginInitialLoad(state);
  const p1 = [makeVideo('v1'), makeVideo('v2'), makeVideo('v1')];
  state = Pager.applyInitialSuccess(req1.state, req1.generation, { videos: p1, hasMore: true }, p1).state;
  assert.deepEqual(state.videos.map((v) => v.id), ['v1', 'v2']);
  assert.equal(state.serverOffset, 3);

  const req2 = Pager.beginLoadMore(state);
  assert.equal(req2.offset, 3);
  const p2 = [makeVideo('v2'), makeVideo('v3')];
  const res2 = Pager.applyLoadMoreSuccess(req2.state, req2.generation, { videos: p2, hasMore: true }, p2);
  assert.deepEqual(res2.added.map((v) => v.id), ['v3']);
  assert.deepEqual(res2.state.videos.map((v) => v.id), ['v1', 'v2', 'v3']);
  assert.equal(res2.state.serverOffset, 5);
});

test('태그·하드 모드 등 처음부터 다시 시작하면 늦게 도착한 이전 이어 붙이기 응답은 버린다', () => {
  let state = Pager.createInitialState();
  const req1 = Pager.beginInitialLoad(state);
  const p1 = [makeVideo('v1'), makeVideo('v2')];
  state = Pager.applyInitialSuccess(req1.state, req1.generation, { videos: p1, hasMore: true }, p1).state;

  const oldMoreReq = Pager.beginLoadMore(state);
  state = oldMoreReq.state;

  // 사용자가 태그를 바꿔 처음(offset 0)부터 다시 시작
  const newInitReq = Pager.beginInitialLoad(state);
  state = newInitReq.state;
  assert.equal(state.videos.length, 0);
  assert.equal(state.serverOffset, 0);
  assert.equal(state.loadingMore, false);

  // 이전 이어 붙이기 응답이 늦게 도착 -> 버려야 함
  const staleMore = Pager.applyLoadMoreSuccess(
    state,
    oldMoreReq.generation,
    { videos: [makeVideo('old3')], hasMore: true },
    [makeVideo('old3')]
  );
  assert.equal(staleMore.applied, false);
  assert.equal(staleMore.stale, true);
  assert.equal(staleMore.state.videos.length, 0);

  // 새 필터의 초기 응답 적용
  const newP1 = [makeVideo('tag1')];
  const freshInit = Pager.applyInitialSuccess(state, newInitReq.generation, { videos: newP1, hasMore: false }, newP1);
  assert.equal(freshInit.applied, true);
  assert.deepEqual(freshInit.state.videos.map((v) => v.id), ['tag1']);
});

test('이어 붙이기 실패 시 기존 목록과 offset을 보존하고 수동 다시 시도만 허용한다', () => {
  let state = Pager.createInitialState();
  const req1 = Pager.beginInitialLoad(state);
  const p1 = [makeVideo('v1'), makeVideo('v2')];
  state = Pager.applyInitialSuccess(req1.state, req1.generation, { videos: p1, hasMore: true }, p1).state;

  const req2 = Pager.beginLoadMore(state);
  const failRes = Pager.applyLoadMoreFailure(req2.state, req2.generation, '네트워크 오류예요.');
  assert.equal(failRes.applied, true);
  state = failRes.state;
  assert.deepEqual(state.videos.map((v) => v.id), ['v1', 'v2']);
  assert.equal(state.serverOffset, 2);
  assert.equal(state.hasMore, true);
  assert.equal(state.loadMoreError, '네트워크 오류예요.');

  // 자동 재요청은 멈추고(스팸 방지), 명시적 retry만 허용
  assert.equal(Pager.canAutoLoadMore(state), false);
  assert.equal(Pager.beginLoadMore(state).allowed, false);
  assert.equal(Pager.canRetryLoadMore(state), true);

  const retryReq = Pager.beginLoadMore(state, { retry: true });
  assert.equal(retryReq.allowed, true);
  assert.equal(retryReq.offset, 2);
  assert.equal(retryReq.state.loadMoreError, null);
  assert.equal(retryReq.state.loadingMore, true);
});

test('운영자 숨김으로 카드가 빠져도 serverOffset과 hasMore를 유지한다', () => {
  let state = Pager.createInitialState();
  const req1 = Pager.beginInitialLoad(state);
  const p1 = [makeVideo('v1'), makeVideo('v2'), makeVideo('v3')];
  state = Pager.applyInitialSuccess(req1.state, req1.generation, { videos: p1, hasMore: true }, p1).state;

  state = Pager.removeVideoById(state, 'v2');
  assert.deepEqual(state.videos.map((v) => v.id), ['v1', 'v3']);
  assert.equal(state.serverOffset, 3);
  assert.equal(state.hasMore, true);

  const req2 = Pager.beginLoadMore(state);
  assert.equal(req2.allowed, true);
  assert.equal(req2.offset, 3);
});

test('20초 collecting 재조회: 빈 목록이면 채우고, 이미 이어 붙인 목록은 날리지 않고 상태만 갱신한다', () => {
  // 케이스 1: 빈 목록 collecting -> 20초 뒤 첫 조각 도착
  let s1 = Pager.createInitialState();
  const r1 = Pager.beginInitialLoad(s1);
  s1 = Pager.applyInitialSuccess(r1.state, r1.generation, { videos: [], collecting: true, hasMore: false, notice: '불러오는 중' }, []).state;
  assert.equal(s1.videos.length, 0);
  assert.equal(s1.collecting, true);

  const poll1 = Pager.beginCollectingPoll(s1);
  assert.equal(poll1.allowed, true);
  const p1 = [makeVideo('a1'), makeVideo('a2')];
  const pollRes1 = Pager.applyCollectingPollSuccess(poll1.state, poll1.generation, { videos: p1, collecting: true, hasMore: true }, p1);
  assert.equal(pollRes1.applied, true);
  assert.equal(pollRes1.replacedVideos, true);
  s1 = pollRes1.state;
  assert.deepEqual(s1.videos.map((v) => v.id), ['a1', 'a2']);
  assert.equal(s1.serverOffset, 2);
  assert.equal(s1.hasMore, true);

  // 사용자가 다음 조각(a3, a4)을 이어 붙임
  const more = Pager.beginLoadMore(s1);
  const p2 = [makeVideo('a3'), makeVideo('a4')];
  s1 = Pager.applyLoadMoreSuccess(more.state, more.generation, { videos: p2, collecting: true, hasMore: true }, p2).state;
  assert.deepEqual(s1.videos.map((v) => v.id), ['a1', 'a2', 'a3', 'a4']);
  assert.equal(s1.hasAppendedMore, true);
  assert.equal(s1.serverOffset, 4);

  // 케이스 2: 이어 붙인 뒤 20초 collecting 재조회 도착 -> 목록과 offset은 보존, collecting만 false로 갱신
  const poll2 = Pager.beginCollectingPoll(s1);
  assert.equal(poll2.allowed, true);
  const pollRes2 = Pager.applyCollectingPollSuccess(
    poll2.state,
    poll2.generation,
    { videos: [makeVideo('x1')], collecting: false, hasMore: false, notice: null },
    [makeVideo('x1')]
  );
  assert.equal(pollRes2.applied, true);
  assert.equal(pollRes2.replacedVideos, false);
  assert.deepEqual(pollRes2.state.videos.map((v) => v.id), ['a1', 'a2', 'a3', 'a4']);
  assert.equal(pollRes2.state.serverOffset, 4);
  assert.equal(pollRes2.state.hasMore, true);
  assert.equal(pollRes2.state.collecting, false);

  // 케이스 3: 목록이 이미 있는 상태에서 collecting 재조회가 실패해도 목록을 지우지 않는다
  const failPoll = Pager.applyCollectingPollFailure(pollRes2.state, poll2.generation, '일시 오류');
  assert.equal(failPoll.applied, true);
  assert.deepEqual(failPoll.state.videos.map((v) => v.id), ['a1', 'a2', 'a3', 'a4']);
  assert.equal(failPoll.state.initialError, null);
});

test('hasMore:true인데 빈 배열이 오거나 최대 offset(10000)에 도달하면 무한 요청을 멈춘다', () => {
  let state = Pager.createInitialState();
  const req1 = Pager.beginInitialLoad(state);
  const p1 = [makeVideo('v1')];
  state = Pager.applyInitialSuccess(req1.state, req1.generation, { videos: p1, hasMore: true }, p1).state;

  const req2 = Pager.beginLoadMore(state);
  const emptyMore = Pager.applyLoadMoreSuccess(req2.state, req2.generation, { videos: [], hasMore: true }, []);
  assert.equal(emptyMore.state.hasMore, false);
  assert.equal(Pager.canAutoLoadMore(emptyMore.state), false);

  // offset 쿼리 포맷 경계값 검증
  assert.equal(Pager.formatOffsetQueryValue(0), null);
  assert.equal(Pager.formatOffsetQueryValue(-5), null);
  assert.equal(Pager.formatOffsetQueryValue(60), '60');
  assert.equal(Pager.formatOffsetQueryValue(10000), '10000');
  assert.equal(Pager.formatOffsetQueryValue(10001), null);
});

test('서버가 hasMore 필드를 안 주는 구버전 응답이어도 false로 안전하게 멈춘다', () => {
  let state = Pager.createInitialState();
  const req1 = Pager.beginInitialLoad(state);
  const p1 = [makeVideo('v1'), makeVideo('v2')];
  const res1 = Pager.applyInitialSuccess(req1.state, req1.generation, { videos: p1 }, p1);
  assert.equal(res1.state.hasMore, false);
  assert.equal(Pager.canAutoLoadMore(res1.state), false);
});
