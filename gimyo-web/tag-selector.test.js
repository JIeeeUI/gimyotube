'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { selectCardTags, SUBJECT_FORMAT_DICTIONARY, isHardTagText } = require('./tag-selector.js');

test('허용 사전 면제: 수탉 채널에서 채널명(수탉/수탉tv) 제외, 허용 사전 공포게임·실황 유지(서로 다른 분류)', () => {
  const result = selectCardTags({
    id: 'sutak-01',
    title: '배틀그라운드 스쿼드 실황 플레이',
    channelName: '수탉',
    tags: ['수탉', '수탉tv', '공포', '공포게임', '실황', '신작', '게임']
  });
  assert.deepEqual(result, ['#공포', '#실황', '#공포게임']);
});

test('허용 사전 면제: 공포라디오·공포툰·ASMR·쇼츠·SCP·아날로그호러·단편영화·폐가가 버려지지 않음', () => {
  const r1 = selectCardTags({
    id: 'exempt-1',
    title: '기숙사 괴담 사연',
    channelName: '이정푼',
    tags: ['무서운이야기', '공포썰', '공포라디오', '공포', '괴담', '라디오']
  });
  assert.deepEqual(r1, ['#괴담', '#공포라디오']);

  const r2 = selectCardTags({
    id: 'exempt-2',
    title: '2005년 수능 전날 밤 아날로그 호러',
    channelName: '종이필름',
    tags: ['아날로그호러', '공포', 'SCP']
  });
  assert.deepEqual(r2, ['#공포', '#아날로그호러', '#SCP']);

  const r3 = selectCardTags({
    id: 'exempt-3',
    title: '총순이 그녀ㅣASMRㅣ심야',
    channelName: '공포라디오0.4MHz 쌈무이',
    tags: ['공포', 'ASMR', '귀신', '쌈무이레전드']
  });
  assert.equal(r3[0], '#공포');
  assert.ok(r3.includes('#ASMR'));
  assert.ok(r3.includes('#귀신'));

  const r4 = selectCardTags({
    id: 'exempt-4',
    title: '폐가 탐방 공포툰',
    channelName: '테스트채널',
    tags: ['공포', '폐가', '공포툰', '공포썰']
  });
  assert.equal(r4[0], '#공포');
  assert.ok(r4.includes('#폐가'));
  assert.ok(r4.includes('#공포툰'));

  const r5 = selectCardTags({
    id: 'exempt-5',
    title: '짧은 공포 단편영화',
    channelName: '홍시네마 𝘏𝘰𝘯𝘨𝘊𝘪𝘯𝘦𝘮𝘢',
    tags: ['홍시네마', '공포', '단편영화', '쇼츠', 'shorts']
  });
  assert.equal(r5[0], '#공포');
  assert.ok(r5.includes('#단편영화'));
  assert.ok(r5.includes('#쇼츠'));
  assert.ok(!r5.includes('#홍시네마'));
  assert.ok(!r5.includes('#shorts'), '쇼츠와 shorts 중복 배치 금지');
});

test('서로 다른 분류 우선: format 2개보다 서로 다른 분류(format + universe/experience) 조합 우선', () => {
  const result = selectCardTags({
    id: 'diverse-1',
    title: '해외 공포 단편영화 리뷰',
    channelName: '홍시네마 𝘏𝘰𝘯𝘨𝘊𝘪𝘯𝘦𝘮𝘢',
    tags: ['공포', '단편영화', '결말포함', '공포게임', '백룸']
  });
  assert.equal(result[0], '#공포');
  assert.equal(result[1], '#단편영화');
  assert.equal(result[2], '#백룸');
});

test('후보 부족 시 억지로 3개를 채우지 않으며, 채널명만 있으면 빈 배열 반환', () => {
  const r1 = selectCardTags({
    id: 'sparse-1',
    title: '테스트 영상',
    channelName: '수탉',
    tags: ['수탉', '수탉tv', '@sutak_istp', '공포', '신작']
  });
  assert.deepEqual(r1, ['#공포']);

  const r2 = selectCardTags({
    id: 'sparse-2',
    title: '일반 영상',
    channelName: '김블루',
    tags: ['김블루']
  });
  assert.deepEqual(r2, []);
});

test('장르가 없으면 장르를 지어내지 않고 소재·형식 최대 2개만 반환', () => {
  const result = selectCardTags({
    id: 'nogenre-1',
    title: '바르샤바 봉기와 폴란드 역사 이야기',
    channelName: '썸머썸머',
    tags: ['썸머', '썸머썸머', '역사이야기', '2차세계대전', '바르샤바봉기', '폴란드', '한국역사', '폴란드 역사', '폴란드 문화']
  });
  assert.equal(result.length, 2);
  assert.deepEqual(result, ['#바르샤바봉기', '#폴란드']);
});

test('썸머썸머 일상·범죄 영상: 채널명 제외, 비허용 장르 파생(해외범죄/범죄이야기) 제외 유지', () => {
  const vlog = selectCardTags({
    id: 'summer-vlog',
    title: '뉴욕에 혼자사는 여자집 살림살이들',
    channelName: '썸머썸머',
    tags: ['미국일상', '썸머', '썸머썸머']
  });
  assert.deepEqual(vlog, ['#미국일상']);

  const crime = selectCardTags({
    id: 'summer-crime',
    title: '엘리트 중국계 미국인, 로버트 원 살인사건',
    channelName: '썸머썸머',
    tags: ['썸머', '썸머썸머', '로버트원', '해외사건', '해외사고', '사건사고', '범죄', '해외범죄', '범죄이야기', '무서운이야기']
  });
  assert.equal(crime.length, 3);
  assert.equal(crime[0], '#범죄');
  assert.equal(crime[1], '#로버트원');
  assert.ok(['#사건사고', '#해외사건'].includes(crime[2]), 'got ' + crime[2]);
  assert.ok(!crime.includes('#해외범죄'));
  assert.ok(!crime.includes('#범죄이야기'));
});

test('돌비공포라디오: 본제목 소재(폐가/무당) 우선 + 채널 자기 이름(돌비공포라디오) 제외 유지', () => {
  const dolbiTags = [
    '공포라디오', '공포라디오돌비', '시들무', '시청자가들려주는무서운이야기', '무서운이야기',
    '귀신', '돌비공포라디오', '공포', '미스테리', '돌비', '괴담', '공포썰',
    '흉가', '무당', '무속인', '폐가', '공포툰', '쇼츠', 'ASMR', '심령스팟'
  ];

  const result = selectCardTags({
    id: 'dolbi-test-1',
    title: '【무서운이야기 실화】산속 폐가에서 만난 무당 이야기ㅣ돌비공포라디오ㅣ괴담',
    channelName: '돌비공포라디오',
    tags: dolbiTags
  });

  assert.equal(result.length, 3);
  assert.equal(result[0], '#괴담');
  assert.ok(result.includes('#무당'), 'expected #무당 in ' + JSON.stringify(result));
  assert.ok(result.includes('#폐가'), 'expected #폐가 in ' + JSON.stringify(result));
  assert.ok(!result.includes('#돌비공포라디오'));
  assert.ok(!result.includes('#돌비'));
});

test('장르 중복 방지: 명시적 장르 2개 이상이 있어도 1개만 배치되고 비허용 파생어(역사미스터리) 제외', () => {
  const result = selectCardTags({
    id: 'gb-1',
    title: '마녀의 저주로 7년간 잠들지 못한 청년의 흑마술 사건 [미스터리]',
    channelName: '기묘한 밤',
    tags: ['기묘한밤', '미스테리', '미스터리', '공포', '괴담', '기묘한', '불가사의', '역사미스터리', '기밤', '저주', '흑마술']
  });

  assert.deepEqual(result, ['#미스터리', '#저주', '#흑마술']);
});

test('채널명에 장르 단어가 포함돼도(공포TV) 명시적 장르 태그(#공포) 보존', () => {
  const result = selectCardTags({
    id: 'horror-tv-1',
    title: '폐가 체험 기록',
    channelName: '공포TV',
    tags: ['공포TV', '공포', '폐가', '체험담']
  });
  assert.deepEqual(result, ['#공포', '#폐가', '#체험담']);
});

test('결정성·중복 제거·빈 tags 처리 및 허용 사전 상수 노출 확인', () => {
  assert.ok(SUBJECT_FORMAT_DICTIONARY && Array.isArray(SUBJECT_FORMAT_DICTIONARY.material));
  assert.ok(Array.isArray(SUBJECT_FORMAT_DICTIONARY.universe));
  assert.ok(Array.isArray(SUBJECT_FORMAT_DICTIONARY.experience));
  assert.ok(Array.isArray(SUBJECT_FORMAT_DICTIONARY.format));

  const video = {
    id: 'det-1',
    title: 'AI 음성 복원 실험',
    channelName: '기묘 이야기(예시)',
    tags: ['##ai', '#AI', 'ai', '기묘한사건', '#기묘한사건']
  };
  assert.deepEqual(selectCardTags(video), selectCardTags(video));
  assert.deepEqual(selectCardTags(video), ['#ai', '#기묘한사건']);
  assert.deepEqual(selectCardTags({ title: '공포 괴담', channelName: '테스트', tags: [] }), []);
  assert.deepEqual(selectCardTags({ title: '공포', channelName: '테스트', tags: null }), []);
});

test('하드 모드 OFF: isHardTagText가 공포 단어를 판정하고 괴담·미스테리·실화·사건사고·도시전설은 허용', () => {
  const hardSamples = [
    '#공포', '무서운이야기', '아날로그 호러', 'SCP', '귀신', '흉가', '폐가', '폐교',
    '괴물', '좀비', '백룸', '심령스팟', '저주', '유령', '악령', '악귀', '퇴마',
    '무당', '오싹툰', '소름', '고스트헌터', '괴생명체', '섬뜩', '지박령',
    'Ghost Hunter', 'Haunted', 'Scary', 'Creepy', 'Cryptid', 'Horror', 'Zombie'
  ];
  for (const t of hardSamples) {
    assert.equal(isHardTagText(t), true, 'expected hard: ' + t);
  }

  const softSamples = ['#괴담', '미스터리', '#미스테리', '실화', '사건사고', '도시전설', '범죄', '초고대문명'];
  for (const t of softSamples) {
    assert.equal(isHardTagText(t), false, 'expected non-hard: ' + t);
  }
});

test('하드 모드 OFF: 카드 태그에서 공포 단어 제외 후 남은 후보로 채우고, ON에서는 유지', () => {
  const video = {
    id: 'gb-hard-filter-1',
    title: '역사상 가장 기이한 사건과 공포스러운 미스터리',
    channelName: '기묘한 밤',
    tags: ['기묘한밤', '공포', '무서운이야기', '괴담', '미스테리', '귀신', '저주', '실화', '사건사고']
  };

  const offTags = selectCardTags(video, { hardMode: false });
  assert.equal(offTags.length, 3);
  assert.ok(offTags.every(t => !isHardTagText(t)), 'OFF mode leaked hard tag: ' + JSON.stringify(offTags));
  assert.ok(offTags.includes('#괴담') || offTags.includes('#미스테리'), 'expected soft genre in ' + JSON.stringify(offTags));
  assert.ok(offTags.includes('#실화'));
  assert.ok(offTags.includes('#사건사고'));

  const onTags = selectCardTags(video, { hardMode: true });
  assert.equal(onTags[0], '#공포');

  // 공포 단어 제외 후 후보가 부족하면 억지로 채우지 않음
  const sparseOff = selectCardTags({
    id: 'sparse-off-1',
    title: '도시전설 이야기',
    channelName: '테스트',
    tags: ['공포', '귀신', '폐가', '도시전설']
  }, { hardMode: false });
  assert.deepEqual(sparseOff, ['#도시전설']);
});

test('preferTag: 원본 태그에 정확히 일치하면 맨 앞에 포함하고 최대 3개·중복 없이 유지한다', () => {
  const video = {
    id: 'prefer-1',
    title: '심야 공포게임 실황 플레이',
    channelName: '수탉',
    tags: ['수탉', '공포', '공포게임', '실황', '무서운이야기', '사건사고']
  };

  // 기본 3개: ['#공포', '#공포게임', '#실황']
  const base = selectCardTags(video, { hardMode: true });
  assert.deepEqual(base, ['#공포', '#공포게임', '#실황']);

  // 기본 3개에 없던 원본 태그(앞 # 유무·대소문자/공백 무시) -> 맨 앞 포함, 가장 낮은 우선순위('#실황') 제외해 3개 유지
  const withPrefer = selectCardTags(video, { hardMode: true, preferTag: '#무서운이야기' });
  assert.deepEqual(withPrefer, ['#무서운이야기', '#공포', '#공포게임']);
  assert.equal(withPrefer.length, 3);

  // 이미 기본 3개에 포함된 태그 -> 중복 없이 맨 앞으로 이동하며 3개 유지
  const withExisting = selectCardTags(video, { hardMode: true, preferTag: '실황' });
  assert.deepEqual(withExisting, ['#실황', '#공포', '#공포게임']);
  assert.equal(new Set(withExisting).size, 3);
});

test('preferTag: 원본 태그에 없으면(제목 일치 등) 기존 결과 그대로 유지한다', () => {
  const video = {
    id: 'prefer-2',
    title: '사건사고 현장 실화 괴담',
    channelName: '기묘한 밤',
    tags: ['괴담', '실화', '도시전설', '역사']
  };

  const base = selectCardTags(video, { hardMode: false });
  const withMissing = selectCardTags(video, { hardMode: false, preferTag: '#사건사고' });
  assert.deepEqual(withMissing, base);
});

test('preferTag: 하드 모드 OFF에서는 공포 단어 preferTag를 넣지 않고, 비공포 preferTag는 포함한다', () => {
  const video = {
    id: 'prefer-3',
    title: '역사 미스터리 실화 추적',
    channelName: '기묘한 밤',
    tags: ['공포', '무서운이야기', '괴담', '실화', '역사', '사건사고']
  };

  // OFF + 공포 단어 preferTag -> 제외(기존 OFF 결과 그대로)
  const offBase = selectCardTags(video, { hardMode: false });
  const offHardPrefer = selectCardTags(video, { hardMode: false, preferTag: '#공포' });
  assert.deepEqual(offHardPrefer, offBase);
  assert.ok(offHardPrefer.every(t => !isHardTagText(t)));

  const offScaryPrefer = selectCardTags(video, { hardMode: false, preferTag: '#무서운이야기' });
  assert.deepEqual(offScaryPrefer, offBase);
  assert.ok(offScaryPrefer.every(t => !isHardTagText(t)));

  // OFF + 비공포 preferTag -> 맨 앞 포함, 3개 유지
  const offSoftPrefer = selectCardTags(video, { hardMode: false, preferTag: '#사건사고' });
  assert.equal(offSoftPrefer[0], '#사건사고');
  assert.equal(offSoftPrefer.length, 3);
  assert.equal(new Set(offSoftPrefer).size, 3);
  assert.ok(offSoftPrefer.every(t => !isHardTagText(t)));
});
