(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.GimyoTagSelector = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // 명시적 기본 장르 분류표(최대 1개)
  var GENRE_GROUPS = [
    { id: 'horror', aliases: ['공포', '호러', 'horror'] },
    { id: 'ghost_story', aliases: ['괴담', '도시괴담', '도시전설'] },
    { id: 'mystery', aliases: ['미스터리', '미스테리', 'mystery', '불가사의'] },
    { id: 'occult', aliases: ['오컬트', 'occult', '심령'] },
    { id: 'thriller', aliases: ['스릴러', 'thriller', '서스펜스', 'suspense'] },
    { id: 'crime', aliases: ['범죄', 'crime', '트루크라임', 'truecrime'] }
  ];

  // 사용자 승인 소재·형식 허용 사전(장르 복합어/홍보어 제외 규칙에서 면제, 우선 후보)
  // 비교는 compactKey(소문자, 앞 # 제거, 공백·기호 제거) 기준
  var SUBJECT_FORMAT_DICTIONARY = {
    material: [
      '귀신', '악귀', '지박령', '산귀신', '무당', '무속인',
      '오컬트괴담', '일본요괴', '집터', '인외', '괴물', '크리쳐',
      '괴생명체', '크립티드', '엔티티', '정체불명', '슬렌더맨'
    ],
    universe: [
      '아날로그호러', '백룸', '리미널스페이스', 'scp',
      '파운드푸티지', '변칙공간', '코즈믹호러', '크리피파스타'
    ],
    experience: [
      '실화', '실화공포', '시청자제보', '흉가', '흉가체험',
      '폐가', '고스트헌터', '심령스팟', '실황'
    ],
    format: [
      '공포라디오', 'asmr', '심야', '몰아보기', '공포툰', '오싹툰',
      '영상툰', '단편영화', '결말포함', '기괴한영상', 'ai', 'ai괴담',
      'ai창작', '챗gpt', '공포쇼츠', 'shorts', '쇼츠', '공포게임',
      '탈출', '탈출맵', '깜놀', '반전', '기괴'
    ]
  };

  // 동일 의미로 간주해 한 카드에 중복 배치하지 않을 허용 사전 동의어 그룹
  var EQUIVALENT_TAG_GROUPS = [
    ['shorts', '쇼츠', '공포쇼츠'],
    ['아날로그호러', 'analoghorror']
  ];

  // 비허용 태그에 적용되는 장르 파생/중복 복합어 판별용 핵심 어근
  var GENRE_COMPOUND_ROOTS = [
    '공포', '호러', 'horror',
    '괴담', '미스터리', '미스테리', 'mystery',
    '오컬트', 'occult', '스릴러', 'thriller',
    '범죄', 'crime', '무서운', '기묘한이야기'
  ];

  var CHANNEL_SUFFIXES = [
    '공포라디오', '라디오', 'tv', '티브이', '튜브', 'tube',
    '채널', 'channel', 'official', '공식', '방송',
    '유튜브', 'youtube', '유튜버', '유투버',
    '스튜디오', 'studio', '극장', '쇼츠', 'shorts'
  ];

  var GENERIC_CHANNEL_WORDS = new Set([
    '이야기', '라디오', 'tv', '티브이', '튜브', 'tube',
    '채널', 'channel', '스튜디오', 'studio', '극장',
    '밤', '기묘', '기묘한', '한글자막', '자막', '공식', 'official'
  ]);

  // 비허용 태그에 적용되는 홍보·일반어·타방송 SEO 제외 목록
  var PROMO_EXACT = new Set([
    '구독', '좋아요', '알람', '알람설정',
    '유튜브', 'youtube', '유튜버', '유투버',
    '실시간', '생방송', '라이브', 'live',
    '방송', '라디오', 'radio', '채널', 'channel',
    '영상', '동영상', '추천', '인기', '화제', '레전드',
    '꿀잼', '대박', '충격', '소름', '소름돋는',
    '무서운', '오싹', '오싹한', '기묘한', '신기한',
    '최신', '신작', '합본', '정주행', '모음', '모음집',
    '브이로그', 'vlog',
    '수면', '수면용', '수면영상', '꿀잠', '불면증', '노동요',
    '잠잘때', '잠잘때이야기', '잠잘때듣는이야기',
    '제보', '사연', '사연제보', '시청자사연', '시청자괴담',
    '시들무', '시청자가들려주는무서운이야기', '연예인무서운',
    '돌비', 'dolbhorrorradio', 'koreahorrorstories', 'truehorror',
    'ghoststory', 'horrorstory', 'horrorradio',
    '심야괴담회', '심야괴담', '꼬꼬무', '당혹사', '실화탐사대',
    '서프라이즈', '토요미스테리', '미스테리극장', '기묘한이야기',
    '이야기', '실화썰', '레전드썰', '역사이야기', '사건이야기',
    '시네마', '무비', 'movie', '예고편', '스포일러', '지리는',
    'video', 'scary', 'ghost', 'actual', '실제', '실제이야기'
  ]);

  var PROMO_SUFFIXES = [
    '유튜버', '유투버', '채널', '라디오', '방송',
    '영상', '레전드', '모음', '모음집', '합본', '썰'
  ];

  // 휴리스틱 보조 가중치(제목 일치보다 항상 낮음)
  var FALLBACK_FORMAT_TERMS = new Set([
    '게임', '인터뷰', '실화인터뷰', '다큐', '체험담', '체험',
    '목격담', '퇴마', '저주', '흑마술', '강령술', '유령', '외계인', 'ufo',
    '초고대문명', '고대문명', '사건사고', '미제사건', '살인사건',
    '해외사건', '미국사건', '역사', '전쟁', '2차세계대전',
    '카톡툰', '짧툰', '애니', '만화', '소설', '영화', '드라마', '책',
    '전설', '사주', '귀신의집', '미국일상', '좀비', '다크웹', '딥웹'
  ]);

  // 하드 모드 OFF 시 상단 태그 줄·카드·상세 태그에서 제외할 공포 단어 판정
  var HARD_TAG_RE = /(?:공포|귀신|흉가|폐가|폐교|괴물|좀비|백룸|심령|저주|유령|악령|악귀|퇴마|무당|오싹|소름|무서운|호러|고스트|괴생명체|섬뜩|지박령|scp|ghost|haunted|scary|creepy|cryptid|horror|zombie)/i;

  function isHardTagText(tag) {
    var clean = stripTagPrefix(tag);
    if (!clean) {
      return false;
    }
    return HARD_TAG_RE.test(clean) || HARD_TAG_RE.test(compactKey(clean));
  }

  function stripTagPrefix(tag) {
    return String(tag || '').trim().replace(/^#+/, '').trim();
  }

  function normalizeKey(tag) {
    return stripTagPrefix(tag).toLowerCase();
  }

  function compactKey(text) {
    return stripTagPrefix(text)
      .toLowerCase()
      .replace(/[\s_\-·•.,!?'"()\[\]{}|/\\:;~`@#$%^&*+=<>]+/g, '');
  }

  function formatLabel(tag) {
    var cleaned = stripTagPrefix(tag);
    return cleaned ? '#' + cleaned : '';
  }

  var GENRE_ALIAS_MAP = new Map();
  GENRE_GROUPS.forEach(function (group) {
    group.aliases.forEach(function (alias) {
      GENRE_ALIAS_MAP.set(compactKey(alias), group.id);
    });
  });

  var ALLOWLIST_CATEGORY_MAP = new Map();
  Object.keys(SUBJECT_FORMAT_DICTIONARY).forEach(function (category) {
    SUBJECT_FORMAT_DICTIONARY[category].forEach(function (term) {
      var key = compactKey(term);
      if (key && !ALLOWLIST_CATEGORY_MAP.has(key)) {
        ALLOWLIST_CATEGORY_MAP.set(key, category);
      }
    });
  });

  var EQUIVALENT_GROUP_MAP = new Map();
  EQUIVALENT_TAG_GROUPS.forEach(function (group, idx) {
    group.forEach(function (term) {
      EQUIVALENT_GROUP_MAP.set(compactKey(term), idx);
    });
  });

  function isKoreanText(text) {
    return /[가-힣]/.test(String(text || ''));
  }

  function tokenizeMeaningful(text) {
    var raw = String(text || '')
      .toLowerCase()
      .replace(/[\[\]()【】{}<>.,!?'"·•|/\\:;~`@#$%^&*+=_\-]/g, ' ')
      .split(/\s+/);
    var out = [];
    var seen = new Set();
    for (var i = 0; i < raw.length; i += 1) {
      var tok = raw[i].replace(/[^a-z0-9가-힣]/g, '');
      if (tok.length >= 2 && !seen.has(tok)) {
        seen.add(tok);
        out.push(tok);
      }
    }
    return out;
  }

  function buildChannelMatcher(channelName, channelHandle) {
    var exactSet = new Set();
    var rootList = [];

    function canBeChannelRoot(rootStr) {
      if (!rootStr || rootStr.length < 2) {
        return false;
      }
      if (GENRE_ALIAS_MAP.has(rootStr) || ALLOWLIST_CATEGORY_MAP.has(rootStr)) {
        return false;
      }
      if (GENERIC_CHANNEL_WORDS.has(rootStr)) {
        return false;
      }
      if (/^\d+(\.\d+)?(mhz|khz|hz)?$/i.test(rootStr)) {
        return false;
      }
      return true;
    }

    function addRoot(rootStr) {
      if (!canBeChannelRoot(rootStr)) {
        return;
      }
      if (rootList.indexOf(rootStr) === -1) {
        rootList.push(rootStr);
      }
    }

    var rawChannel = String(channelName || '').trim();
    var baseChannel = rawChannel.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    var channelCompact = compactKey(baseChannel);

    if (channelCompact.length >= 2) {
      exactSet.add(channelCompact);
      if (!GENRE_ALIAS_MAP.has(channelCompact) && !ALLOWLIST_CATEGORY_MAP.has(channelCompact)) {
        addRoot(channelCompact);
      }

      // 반복 채널명 감지: 예) "썸머썸머" -> "썸머"
      if (channelCompact.length >= 4 && channelCompact.length % 2 === 0) {
        var half = channelCompact.length / 2;
        var firstHalf = channelCompact.slice(0, half);
        if (firstHalf === channelCompact.slice(half)) {
          addRoot(firstHalf);
        }
      }

      // 채널 접미사 제거: 예) "돌비공포라디오" -> "돌비", "수탉tv" -> "수탉"
      for (var s = 0; s < CHANNEL_SUFFIXES.length; s += 1) {
        var suf = CHANNEL_SUFFIXES[s];
        if (channelCompact.length > suf.length && channelCompact.slice(-suf.length) === suf) {
          var stem = channelCompact.slice(0, channelCompact.length - suf.length);
          addRoot(stem);
        }
      }
    }

    // 공백/언더스코어로 구분된 채널명 토큰: 예) "홍시네마 𝘏𝘰𝘯𝘨𝘊𝘪𝘯𝘦𝘮𝘢" -> "홍시네마", "림툰_limtoon" -> "림툰", "공포라디오0.4MHz 쌈무이" -> "쌈무이"
    var rawTokens = baseChannel.split(/[\s_]+/).filter(Boolean);
    if (rawTokens.length >= 2) {
      for (var t = 0; t < rawTokens.length; t += 1) {
        var tokCompact = compactKey(rawTokens[t]);
        if (tokCompact.length >= 2 && canBeChannelRoot(tokCompact)) {
          // 한글/영문 채널 본체 토큰만(숫자·주파수 혼재 토큰 제외)
          if (/^[가-힣a-z]+$/i.test(tokCompact)) {
            addRoot(tokCompact);
          }
        }
      }
    }

    // 2어절 이상 채널명의 첫 글자 약칭: 예) "기묘한 밤" -> "기밤" (정확 일치만 제외)
    var words = baseChannel.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      var initialism = words.map(function (w) { return w.charAt(0); }).join('').toLowerCase();
      if (initialism.length >= 2 && !GENRE_ALIAS_MAP.has(initialism) && !ALLOWLIST_CATEGORY_MAP.has(initialism)) {
        exactSet.add(initialism);
      }
    }

    if (channelHandle) {
      var handleCompact = compactKey(String(channelHandle).replace(/^@+/, ''));
      if (handleCompact.length >= 2) {
        exactSet.add(handleCompact);
        addRoot(handleCompact);
      }
    }

    return { exactSet: exactSet, rootList: rootList };
  }

  function isChannelTag(rawClean, compact, matcher) {
    if (!compact) {
      return true;
    }
    if (rawClean.charAt(0) === '@') {
      return true;
    }
    if (matcher.exactSet.has(compact)) {
      return true;
    }
    for (var i = 0; i < matcher.rootList.length; i += 1) {
      var r = matcher.rootList[i];
      if (compact === r || compact.indexOf(r) !== -1) {
        return true;
      }
    }
    return false;
  }

  function isPromotionalOrGenericTag(compact) {
    if (!compact) {
      return true;
    }
    if (PROMO_EXACT.has(compact)) {
      return true;
    }
    for (var i = 0; i < PROMO_SUFFIXES.length; i += 1) {
      var suf = PROMO_SUFFIXES[i];
      if (compact.length > suf.length && compact.slice(-suf.length) === suf) {
        return true;
      }
    }
    return false;
  }

  function isGenreDuplicateTag(compact) {
    if (GENRE_ALIAS_MAP.has(compact)) {
      return true;
    }
    for (var i = 0; i < GENRE_COMPOUND_ROOTS.length; i += 1) {
      var root = GENRE_COMPOUND_ROOTS[i];
      if (compact.indexOf(root) !== -1) {
        return true;
      }
    }
    return false;
  }

  function fnv1aHash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i += 1) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function stripChannelFromText(text, matcher) {
    var out = String(text || '');
    if (!out) {
      return '';
    }
    matcher.exactSet.forEach(function (ex) {
      if (ex && ex.length >= 2) {
        var re = new RegExp(ex.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
        out = out.replace(re, ' ');
      }
    });
    for (var i = 0; i < matcher.rootList.length; i += 1) {
      var r = matcher.rootList[i];
      if (r && r.length >= 2) {
        var escR = r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        // 채널명이 들어간 대괄호/묵괄호 머리말(예: 【공포라디오 쌈무이】) 제거
        out = out.replace(new RegExp('[【\\[][^】\\]]*' + escR + '[^】\\]]*[】\\]]', 'gi'), ' ');
        out = out.replace(new RegExp(escR, 'gi'), ' ');
      }
    }
    return out;
  }

  function scoreTitleRelevance(cand, mainTitleCompact, mainTitleTokens, fullTitleCompact, fullTitleTokens) {
    if (!fullTitleCompact) {
      return 0;
    }
    if (mainTitleCompact && cand.compact.length >= 2 && mainTitleCompact.indexOf(cand.compact) !== -1) {
      return 120;
    }
    if (cand.compact.length >= 2 && fullTitleCompact.indexOf(cand.compact) !== -1) {
      return 70;
    }
    var candTokens = tokenizeMeaningful(cand.clean);
    var mainMatched = 0;
    var fullMatched = 0;
    for (var i = 0; i < candTokens.length; i += 1) {
      if (mainTitleCompact && mainTitleCompact.indexOf(candTokens[i]) !== -1) {
        mainMatched += 1;
      } else if (fullTitleCompact.indexOf(candTokens[i]) !== -1) {
        fullMatched += 1;
      }
    }
    if (mainMatched > 0 || fullMatched > 0) {
      return 40 * mainMatched + 25 * fullMatched;
    }
    var tokenSource = mainTitleTokens.length > 0 ? mainTitleTokens : fullTitleTokens;
    for (var j = 0; j < tokenSource.length; j += 1) {
      var tTok = tokenSource[j];
      if (tTok.length >= 2 && cand.compact.indexOf(tTok) !== -1) {
        return 25;
      }
      if (tTok.length >= 4) {
        var tail2 = tTok.slice(-2);
        var head2 = tTok.slice(0, 2);
        if (cand.compact.indexOf(tail2) !== -1 || cand.compact.indexOf(head2) !== -1) {
          return 20;
        }
      }
    }
    return 0;
  }

  function isRedundantWithSelected(candCompact, selectedCompacts) {
    var candEq = EQUIVALENT_GROUP_MAP.has(candCompact) ? EQUIVALENT_GROUP_MAP.get(candCompact) : -1;
    for (var i = 0; i < selectedCompacts.length; i += 1) {
      var prev = selectedCompacts[i];
      if (candCompact === prev) {
        return true;
      }
      if (candEq !== -1 && EQUIVALENT_GROUP_MAP.get(prev) === candEq) {
        return true;
      }
      if (candCompact.length >= 2 && prev.length >= 2) {
        if (candCompact.indexOf(prev) !== -1 || prev.indexOf(candCompact) !== -1) {
          return true;
        }
      }
    }
    return false;
  }

  function compareAllowCandidates(a, b) {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    if (a.tieHash !== b.tieHash) {
      return a.tieHash - b.tieHash;
    }
    return a.index - b.index;
  }

  function compareFallbackCandidates(a, b) {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return a.index - b.index;
  }

  function selectCardTags(video, options) {
    if (!video || !Array.isArray(video.tags) || video.tags.length === 0) {
      return [];
    }

    var excludeHardTags = Boolean(options && options.hardMode === false);
    var preferRaw = options && typeof options.preferTag === 'string' ? stripTagPrefix(options.preferTag) : '';
    var preferCompact = preferRaw ? compactKey(preferRaw) : '';
    var preferLabel = '';
    if (preferCompact && !(excludeHardTags && isHardTagText(preferRaw))) {
      for (var p = 0; p < video.tags.length; p += 1) {
        var rawPreferClean = stripTagPrefix(video.tags[p]);
        var rawPreferCompact = compactKey(rawPreferClean);
        if (!rawPreferClean || !rawPreferCompact || rawPreferCompact !== preferCompact) {
          continue;
        }
        if (excludeHardTags && isHardTagText(rawPreferClean)) {
          continue;
        }
        preferLabel = formatLabel(rawPreferClean);
        break;
      }
    }
    var title = String(video.title || '');
    var channelName = String(video.channelName || video.channel || '');
    var channelHandle = typeof video.channelHandle === 'string' ? video.channelHandle : '';
    var channelMatcher = buildChannelMatcher(channelName, channelHandle);
    var titleParts = title.split(/[|ㅣ]/);
    var mainTitleRaw = stripChannelFromText(titleParts[0] || '', channelMatcher);
    var fullTitleRaw = stripChannelFromText(title, channelMatcher);
    var mainTitleCompact = compactKey(mainTitleRaw);
    var mainTitleTokens = tokenizeMeaningful(mainTitleRaw);
    var titleCompact = compactKey(fullTitleRaw);
    var titleTokens = tokenizeMeaningful(fullTitleRaw);
    var videoTieSeed = String(video.id || title || channelName);

    // 1. 원본 tags 정규화·중복 제거(대소문자·앞 #·공백·기호 무시, 동의어 그룹 내 한국어 우선)
    var seenCompact = new Set();
    var seenEquivIdx = new Map();
    var items = [];
    for (var i = 0; i < video.tags.length; i += 1) {
      var clean = stripTagPrefix(video.tags[i]);
      var label = formatLabel(clean);
      var key = normalizeKey(clean);
      var compact = compactKey(clean);
      if (!clean || !label || !key || !compact) {
        continue;
      }
      if (excludeHardTags && isHardTagText(clean)) {
        continue;
      }
      if (seenCompact.has(compact)) {
        continue;
      }
      seenCompact.add(compact);
      var eqGroup = EQUIVALENT_GROUP_MAP.has(compact) ? EQUIVALENT_GROUP_MAP.get(compact) : -1;
      if (eqGroup !== -1 && seenEquivIdx.has(eqGroup)) {
        var prevIdx = seenEquivIdx.get(eqGroup);
        if (!isKoreanText(items[prevIdx].clean) && isKoreanText(clean)) {
          items[prevIdx] = {
            clean: clean,
            label: label,
            key: key,
            compact: compact,
            category: ALLOWLIST_CATEGORY_MAP.get(compact) || null,
            index: items[prevIdx].index
          };
        }
        continue;
      }
      var nextItem = {
        clean: clean,
        label: label,
        key: key,
        compact: compact,
        category: ALLOWLIST_CATEGORY_MAP.get(compact) || null,
        index: items.length
      };
      if (eqGroup !== -1) {
        seenEquivIdx.set(eqGroup, items.length);
      }
      items.push(nextItem);
    }

    if (items.length === 0) {
      return [];
    }

    // 2. 명시적 장르 태그 최대 1개 선택(제목 일치 > 한국어 > 원본 순서)
    var genreCandidates = items.filter(function (item) {
      return GENRE_ALIAS_MAP.has(item.compact) && !isChannelTag(item.clean, item.compact, channelMatcher);
    });

    var selectedGenre = null;
    if (genreCandidates.length > 0) {
      genreCandidates.sort(function (a, b) {
        var aInTitle = titleCompact && titleCompact.indexOf(a.compact) !== -1 ? 1 : 0;
        var bInTitle = titleCompact && titleCompact.indexOf(b.compact) !== -1 ? 1 : 0;
        if (bInTitle !== aInTitle) {
          return bInTitle - aInTitle;
        }
        var aKo = isKoreanText(a.clean) ? 1 : 0;
        var bKo = isKoreanText(b.clean) ? 1 : 0;
        if (bKo !== aKo) {
          return bKo - aKo;
        }
        return a.index - b.index;
      });
      selectedGenre = genreCandidates[0];
    }

    // 3. 소재·형식 후보 분류: 허용 사전(장르 복합어/홍보어 면제) vs 기존 휴리스틱
    var allowCandidates = [];
    var fallbackCandidates = [];

    for (var m = 0; m < items.length; m += 1) {
      var item = items[m];
      // 장르 1개 중복 방지(순수 명시적 장르 태그는 소재 슬롯 제외)
      if (selectedGenre && item.compact === selectedGenre.compact) {
        continue;
      }
      if (GENRE_ALIAS_MAP.has(item.compact)) {
        continue;
      }
      // 채널명·핸들 제외는 허용 사전 포함 모든 태그에 동일 적용
      if (isChannelTag(item.clean, item.compact, channelMatcher)) {
        continue;
      }

      if (item.category) {
        allowCandidates.push({
          clean: item.clean,
          label: item.label,
          compact: item.compact,
          category: item.category,
          index: item.index,
          tieHash: fnv1aHash(videoTieSeed + '|' + item.compact),
          score: scoreTitleRelevance(item, mainTitleCompact, mainTitleTokens, titleCompact, titleTokens)
        });
        continue;
      }

      if (isPromotionalOrGenericTag(item.compact)) {
        continue;
      }
      if (isGenreDuplicateTag(item.compact)) {
        continue;
      }
      var fallbackScore = scoreTitleRelevance(item, mainTitleCompact, mainTitleTokens, titleCompact, titleTokens);
      if (FALLBACK_FORMAT_TERMS.has(item.compact)) {
        fallbackScore += 10;
      }
      fallbackCandidates.push({
        clean: item.clean,
        label: item.label,
        compact: item.compact,
        category: null,
        index: item.index,
        score: fallbackScore
      });
    }

    allowCandidates.sort(compareAllowCandidates);
    fallbackCandidates.sort(compareFallbackCandidates);

    // 4. 소재·형식 최대 2개 선택:
    //    (a) 허용 사전에서 1개 선택
    //    (b) 두 번째는 서로 다른 분류의 허용 사전 후보를 우선 선택
    //    (c) 다른 분류가 없으면 같은 분류의 허용 사전 후보에서 선택
    //    (d) 허용 사전 후보가 모자라면 기존 휴리스틱으로 보충
    var selectedSubjects = [];
    var selectedCompacts = [];
    var usedCategories = new Set();

    if (allowCandidates.length > 0) {
      var firstAllow = allowCandidates[0];
      selectedSubjects.push(firstAllow);
      selectedCompacts.push(firstAllow.compact);
      usedCategories.add(firstAllow.category);

      // 서로 다른 분류 우선 탐색
      for (var d = 1; d < allowCandidates.length && selectedSubjects.length < 2; d += 1) {
        var diffCand = allowCandidates[d];
        if (usedCategories.has(diffCand.category)) {
          continue;
        }
        if (isRedundantWithSelected(diffCand.compact, selectedCompacts)) {
          continue;
        }
        selectedSubjects.push(diffCand);
        selectedCompacts.push(diffCand.compact);
        usedCategories.add(diffCand.category);
      }

      // 다른 분류 후보가 없으면 같은 분류에서 비중복 허용 사전 후보 보충
      for (var sIdx = 1; sIdx < allowCandidates.length && selectedSubjects.length < 2; sIdx += 1) {
        var sameCand = allowCandidates[sIdx];
        if (isRedundantWithSelected(sameCand.compact, selectedCompacts)) {
          continue;
        }
        selectedSubjects.push(sameCand);
        selectedCompacts.push(sameCand.compact);
      }
    }

    for (var f = 0; f < fallbackCandidates.length && selectedSubjects.length < 2; f += 1) {
      var fbCand = fallbackCandidates[f];
      if (isRedundantWithSelected(fbCand.compact, selectedCompacts)) {
        continue;
      }
      selectedSubjects.push(fbCand);
      selectedCompacts.push(fbCand.compact);
    }

    var result = [];
    if (selectedGenre) {
      result.push(selectedGenre.label);
    }
    for (var k = 0; k < selectedSubjects.length; k += 1) {
      result.push(selectedSubjects[k].label);
    }
    if (preferLabel) {
      var preferredResult = [preferLabel];
      for (var r = 0; r < result.length && preferredResult.length < 3; r += 1) {
        if (compactKey(result[r]) === preferCompact) {
          continue;
        }
        preferredResult.push(result[r]);
      }
      return preferredResult;
    }
    return result;
  }

  return {
    GENRE_GROUPS: GENRE_GROUPS,
    SUBJECT_FORMAT_DICTIONARY: SUBJECT_FORMAT_DICTIONARY,
    normalizeTagKey: normalizeKey,
    compactKey: compactKey,
    formatTagLabel: formatLabel,
    isHardTagText: isHardTagText,
    selectCardTags: selectCardTags
  };
});
