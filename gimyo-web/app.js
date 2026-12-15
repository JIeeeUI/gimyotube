(function () {
  'use strict';

  var TOAST_DURATION_MS = 6000;
  var VIDEO_HIDE_TOAST_DURATION_MS = 8000;
  var MYPAGE_TABS = ['info', 'bookmarks', 'channels'];
  var SVG_NS = 'http://www.w3.org/2000/svg';

  var API = window.GimyoApi;
  var FEED_PAGER = window.GimyoFeedPager;

  var TIME_TOKEN_RE = /\b(?:\d{1,2}:)?\d{1,2}:\d{2}\b/g;
  var LINK_BLOCK_RE = /https?:\/\/|www\./i;
  var YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
  var THUMB_ID_RE = /^[A-Za-z0-9_-]{6,20}$/;
  var MAX_PICK_COMMENT_LENGTH = 200;
  var MAX_FEATURED_TAGS = 14;
  var MAX_ACTIVE_TAGS = 14;
  var MAX_SEARCH_QUERY_LENGTH = 50;
  var COMMENT_LIMIT_CARD = 110;
  var COMMENT_LIMIT_DETAIL = 220;
  var COMMENT_LIMIT_BUCKET = 120;
  var DEFAULT_FEATURED_TAGS = ['사건사고', '실화', '미스터리'];
  var DEFAULT_FEED_POLL_MS = 20000;
  var DEFAULT_COLLECTING_NOTICE = '영상을 처음 불러오는 중이에요. 몇 분 걸릴 수 있어요.';
  var HARD_MODE_STORAGE_KEY = 'gimyo_hard_mode_v1';
  var PICK_COLLAPSED_STORAGE_KEY = 'gimyo_pick_collapsed_v1';
  var HARD_MODE_DESC = '켜면 귀신·공포·괴담 영상까지 함께 보여요. 꺼져 있으면 사건·실화·미스터리 채널만 보여요.';
  var HARD_MODE_DESC_MOBILE = '켜면 귀신·공포·괴담도 보여요';
  var STALE_RETRY_FEEDBACK_MS = 5000;
  var SEED_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

  function getTodayKstDateString() {
    var kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
    var y = kst.getUTCFullYear();
    var m = kst.getUTCMonth() + 1;
    var d = kst.getUTCDate();
    return y + '-' + (m < 10 ? '0' + m : String(m)) + '-' + (d < 10 ? '0' + d : String(d));
  }

  function readHardModeStorage() {
    try {
      return window.localStorage.getItem(HARD_MODE_STORAGE_KEY) === '1';
    } catch (e) {
      return false;
    }
  }

  function writeHardModeStorage(enabled) {
    try {
      window.localStorage.setItem(HARD_MODE_STORAGE_KEY, enabled ? '1' : '0');
    } catch (e) {
      // 저장 불가 환경 무시
    }
  }

  function readTodayPickCollapsedStorage() {
    try {
      var raw = window.localStorage.getItem(PICK_COLLAPSED_STORAGE_KEY);
      if (!raw) {
        return false;
      }
      var parsed = JSON.parse(raw);
      return Boolean(parsed && parsed.collapsed === true && parsed.date === getTodayKstDateString());
    } catch (e) {
      return false;
    }
  }

  function writeTodayPickCollapsedStorage(collapsed) {
    try {
      if (collapsed) {
        window.localStorage.setItem(PICK_COLLAPSED_STORAGE_KEY, JSON.stringify({
          date: getTodayKstDateString(),
          collapsed: true
        }));
      } else {
        window.localStorage.removeItem(PICK_COLLAPSED_STORAGE_KEY);
      }
    } catch (e) {
      // 저장 불가 환경 무시
    }
  }

  function createSessionFeedSeed() {
    var out = '';
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      var bytes = new Uint8Array(16);
      window.crypto.getRandomValues(bytes);
      for (var i = 0; i < bytes.length; i += 1) {
        out += SEED_ALPHABET.charAt(bytes[i] % SEED_ALPHABET.length);
      }
      return out;
    }
    for (var j = 0; j < 16; j += 1) {
      out += SEED_ALPHABET.charAt(Math.floor(Math.random() * SEED_ALPHABET.length));
    }
    return out;
  }

  var SESSION_FEED_SEED = createSessionFeedSeed();

  var serverState = {
    config: null,
    configError: null,
    user: null,
    myState: {
      bookmarks: [],
      myChannels: [],
      blockedChannels: [],
      hiddenVideos: []
    },
    myStateLoading: false,
    myStateError: null,
    allVideos: [],
    feedVideos: [],
    tags: DEFAULT_FEATURED_TAGS.map(function (t) { return '#' + t; }),
    feedFetchedAt: null,
    feedStale: false,
    feedCollecting: false,
    feedNotice: null,
    feedLoading: true,
    feedError: null,
    picks: {
      loading: true,
      error: null,
      date: null,
      pair: null,
      picks: {},
      myPick: null,
      featured: {},
      youtube: {},
      reportedIds: {}
    },
    detailCache: {},
    detailLoading: false,
    detailError: null,
    detailErrorCode: null,
    authBusy: false
  };

  var configRequestSeq = 0;
  var feedPollTimerId = null;
  var feedSentinelObserver = null;
  var feedPagerState = FEED_PAGER
    ? FEED_PAGER.createInitialState()
    : {
      videos: [],
      serverOffset: 0,
      hasMore: false,
      hasAppendedMore: false,
      loadingInitial: false,
      loadingMore: false,
      initialError: null,
      loadMoreError: null,
      generation: 0,
      collecting: false,
      stale: false,
      fetchedAt: null,
      notice: null
    };
  var detailRequestSeq = 0;
  var myStateRequestSeq = 0;
  var picksRequestSeq = 0;
  var gsiLoading = false;
  var gsiInitializedClientId = null;
  var gsiPromptAttempted = false;
  var initialAuthResolved = false;

  function normalizeChannelKey(name) {
    return String(name || '')
      .trim()
      .replace(/\s+/g, ' ')
      .toLowerCase();
  }

  function formatSecondsToTime(totalSeconds) {
    var sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    var pad = function (n) { return n < 10 ? '0' + n : String(n); };
    if (h > 0) {
      return h + ':' + pad(m) + ':' + pad(s);
    }
    return pad(m) + ':' + pad(s);
  }

  function formatChipTime(totalSeconds) {
    var sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    var pad = function (n) { return n < 10 ? '0' + n : String(n); };
    if (h > 0) {
      return h + ':' + pad(m) + ':' + pad(s);
    }
    return m + ':' + pad(s);
  }

  function formatViewCount(viewCount) {
    if (typeof viewCount !== 'number' || !isFinite(viewCount) || viewCount < 0) {
      return '';
    }
    var n = Math.floor(viewCount);
    if (n < 10000) {
      return '조회수 ' + n.toLocaleString('ko-KR') + '회';
    }
    if (n < 100000000) {
      var man = Math.floor(n / 1000) / 10;
      var manText = man % 1 === 0 ? String(man) : man.toFixed(1);
      return '조회수 ' + manText + '만회';
    }
    var eok = Math.floor(n / 10000000) / 10;
    var eokText = eok % 1 === 0 ? String(eok) : eok.toFixed(1);
    return '조회수 ' + eokText + '억회';
  }

  function formatRelativePublishedDate(publishedAt) {
    if (typeof publishedAt !== 'string' || !publishedAt.trim()) {
      return null;
    }
    var ms = Date.parse(publishedAt);
    if (!isFinite(ms)) {
      return null;
    }
    var KST_OFFSET_MS = 9 * 60 * 60 * 1000;
    var DAY_MS = 24 * 60 * 60 * 1000;
    var pubKst = new Date(ms + KST_OFFSET_MS);
    var pad = function (v) { return v < 10 ? '0' + v : String(v); };
    var exactTitle = pubKst.getUTCFullYear() + '.' + pad(pubKst.getUTCMonth() + 1) + '.' + pad(pubKst.getUTCDate()) + ' 게시';
    var pubDay = Math.floor((ms + KST_OFFSET_MS) / DAY_MS);
    var nowDay = Math.floor((Date.now() + KST_OFFSET_MS) / DAY_MS);
    var diffDays = Math.max(0, nowDay - pubDay);
    var label;
    if (diffDays === 0) {
      label = '오늘';
    } else if (diffDays < 7) {
      label = diffDays + '일 전';
    } else if (diffDays < 30) {
      label = Math.floor(diffDays / 7) + '주 전';
    } else if (diffDays < 365) {
      label = Math.max(1, Math.min(11, Math.floor(diffDays / 30))) + '개월 전';
    } else {
      label = Math.floor(diffDays / 365) + '년 전';
    }
    return {
      text: label,
      title: exactTitle
    };
  }

  function getEarliestCommentSecond(comment) {
    var links = comment && Array.isArray(comment.timeLinks) ? comment.timeLinks : [];
    var earliestSec = null;
    for (var i = 0; i < links.length; i += 1) {
      var sec = Number(links[i]);
      if (!isFinite(sec) || sec < 0) {
        continue;
      }
      if (earliestSec === null || sec < earliestSec) {
        earliestSec = sec;
      }
    }
    return earliestSec;
  }

  function parseTimeToSeconds(timeStr) {
    var parts = String(timeStr || '').split(':').map(function (n) { return parseInt(n, 10); });
    if (parts.some(function (n) { return isNaN(n) || n < 0; })) {
      return 0;
    }
    if (parts.length === 2) {
      return parts[0] * 60 + parts[1];
    }
    if (parts.length === 3) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    return 0;
  }

  function normalizeTagKey(tag) {
    return String(tag || '').trim().replace(/^#+/, '').replace(/\s+/g, '').toLowerCase();
  }

  function getTagDisplayName(tag) {
    return String(tag || '').trim().replace(/^#+/, '').trim();
  }

  function formatTagLabel(tag) {
    var cleaned = getTagDisplayName(tag);
    if (!cleaned) {
      return '';
    }
    return '#' + cleaned;
  }

  function getYouTubeVideoId(video) {
    if (!video) {
      return null;
    }
    if (typeof video.youtubeId === 'string' && video.youtubeId.trim()) {
      return video.youtubeId.trim();
    }
    if (typeof video.id === 'string' && YOUTUBE_ID_RE.test(video.id.trim())) {
      return video.id.trim();
    }
    return null;
  }

  function normalizeServerComment(raw) {
    var text = raw && typeof raw.text === 'string' ? raw.text : '';
    var rawLinks = raw && Array.isArray(raw.timeLinks) ? raw.timeLinks : [];
    var timeLinks = rawLinks
      .map(function (sec) { return Number(sec); })
      .filter(function (sec) { return isFinite(sec) && sec >= 0; });
    return {
      id: raw && raw.id !== undefined ? String(raw.id) : '',
      text: text,
      timeLinks: timeLinks
    };
  }

  function normalizeServerVideo(raw) {
    if (!raw || typeof raw !== 'object') {
      return null;
    }
    var id = String(raw.id || '').trim();
    var channelName = String(raw.channelName || raw.channel || '').trim();
    var durationSec = typeof raw.durationSec === 'number' && isFinite(raw.durationSec) && raw.durationSec >= 0
      ? Math.floor(raw.durationSec)
      : 0;
    var seenTags = new Set();
    var tags = (Array.isArray(raw.tags) ? raw.tags : [])
      .map(formatTagLabel)
      .filter(function (t) {
        var key = normalizeTagKey(t);
        if (!t || !key) {
          return false;
        }
        if (seenTags.has(key)) {
          return false;
        }
        seenTags.add(key);
        return true;
      });
    var comments = (Array.isArray(raw.comments) ? raw.comments : []).map(normalizeServerComment);

    return {
      id: id,
      youtubeId: getYouTubeVideoId(raw),
      title: String(raw.title || ''),
      channelId: String(raw.channelId || ''),
      channelName: channelName,
      channel: channelName,
      durationSec: durationSec,
      duration: formatSecondsToTime(durationSec),
      viewCount: (typeof raw.viewCount === 'number' && isFinite(raw.viewCount) && raw.viewCount >= 0)
        ? Math.floor(raw.viewCount)
        : null,
      publishedAt: typeof raw.publishedAt === 'string' ? raw.publishedAt : null,
      tags: tags,
      comments: comments,
      noTimestampNote: Boolean(raw.noTimestampNote)
    };
  }

  function normalizeFeaturedTags(rawTags) {
    if (rawTags === undefined || rawTags === null) {
      return DEFAULT_FEATURED_TAGS.map(formatTagLabel);
    }
    var source = Array.isArray(rawTags) ? rawTags : [];
    var seen = new Set();
    var list = [];
    source.forEach(function (t) {
      var cleaned = String(t || '').trim().replace(/^#+/, '').trim();
      if (!cleaned) {
        return;
      }
      var key = cleaned.toLowerCase();
      if (!seen.has(key) && list.length < MAX_FEATURED_TAGS) {
        seen.add(key);
        list.push(formatTagLabel(cleaned));
      }
    });
    return list;
  }

  function isTagInList(tag, list) {
    var targetKey = normalizeTagKey(tag);
    if (!targetKey || !Array.isArray(list)) {
      return false;
    }
    for (var i = 0; i < list.length; i += 1) {
      if (normalizeTagKey(list[i]) === targetKey) {
        return true;
      }
    }
    return false;
  }

  function getVideoDisplayTags(video) {
    if (!video || !Array.isArray(video.tags)) {
      return [];
    }
    return video.tags.slice(0, 3);
  }

  function normalizeSearchQuery(raw) {
    return String(raw || '').trim().replace(/\s+/g, ' ');
  }

  function hasActiveTags(tags) {
    return Array.isArray(tags) && tags.length > 0;
  }

  function hasExplicitFilter(tags, query) {
    return hasActiveTags(tags) || Boolean(query);
  }

  function hasActiveFeedFilters(tags, query, noShorts) {
    return hasExplicitFilter(tags, query) || Boolean(noShorts);
  }

  function syncTodayPickAutoCollapse() {
    if (hasExplicitFilter(uiState.activeTags, uiState.searchQuery)) {
      if (!uiState.todayPickAutoCollapsed) {
        uiState.todayPickAutoCollapsed = true;
        uiState.todayPickFilterOverride = null;
      }
    } else {
      uiState.todayPickAutoCollapsed = false;
      uiState.todayPickFilterOverride = null;
    }
  }

  function getEffectiveTodayPickCollapsed() {
    if (hasExplicitFilter(uiState.activeTags, uiState.searchQuery)) {
      if (uiState.todayPickFilterOverride === 'expanded') {
        return false;
      }
      if (uiState.todayPickFilterOverride === 'collapsed') {
        return true;
      }
      if (uiState.todayPickAutoCollapsed) {
        return true;
      }
    }
    return Boolean(uiState.todayPickCollapsed);
  }

  function getActiveTagsCopy() {
    return Array.isArray(uiState.activeTags) ? uiState.activeTags.slice() : [];
  }

  function syncSearchClearButtonVisibility() {
    if (!els.feedSearchClearBtn || !els.feedSearchInput) {
      return;
    }
    var hasText = Boolean(String(els.feedSearchInput.value || '').trim()) || Boolean(uiState.searchQuery);
    els.feedSearchClearBtn.classList.toggle('is-hidden', !hasText);
  }

  function applySearchQuery(rawInput) {
    var cleaned = normalizeSearchQuery(rawInput);
    if (cleaned.length > MAX_SEARCH_QUERY_LENGTH) {
      showInfoToast('검색어는 최대 ' + MAX_SEARCH_QUERY_LENGTH + '자까지 입력할 수 있어요.');
      return;
    }
    if (els.feedSearchInput) {
      els.feedSearchInput.value = cleaned;
    }
    syncSearchClearButtonVisibility();
    if (cleaned === uiState.searchQuery) {
      return;
    }
    uiState.searchQuery = cleaned;
    syncTodayPickAutoCollapse();
    loadFeed();
  }

  function clearSearchQuery() {
    var hadActive = Boolean(uiState.searchQuery);
    uiState.searchQuery = '';
    if (els.feedSearchInput) {
      els.feedSearchInput.value = '';
    }
    syncSearchClearButtonVisibility();
    syncTodayPickAutoCollapse();
    if (hadActive) {
      loadFeed();
    }
  }

  function toggleNoShortsFilter() {
    uiState.noShorts = !uiState.noShorts;
    loadFeed();
  }

  function clearAllFeedFilters() {
    var hadAny = hasActiveFeedFilters(uiState.activeTags, uiState.searchQuery, uiState.noShorts);
    uiState.activeTags = [];
    uiState.searchQuery = '';
    uiState.noShorts = false;
    if (els.feedSearchInput) {
      els.feedSearchInput.value = '';
    }
    syncSearchClearButtonVisibility();
    syncTodayPickAutoCollapse();
    if (hadAny) {
      loadFeed();
    }
  }

  function toggleTagFilter(tag) {
    var label = formatTagLabel(tag);
    if (!label) {
      return;
    }
    var targetKey = normalizeTagKey(label);
    var exists = isTagInList(label, uiState.activeTags);
    if (exists) {
      uiState.activeTags = uiState.activeTags.filter(function (item) {
        return normalizeTagKey(item) !== targetKey;
      });
      syncTodayPickAutoCollapse();
      loadFeed();
      return;
    }
    if (uiState.activeTags.length >= MAX_ACTIVE_TAGS) {
      showInfoToast('태그는 최대 ' + MAX_ACTIVE_TAGS + '개까지 선택할 수 있어요.');
      return;
    }
    uiState.activeTags = uiState.activeTags.concat([label]);
    syncTodayPickAutoCollapse();
    loadFeed();
  }

  function removeActiveTag(tag) {
    var targetKey = normalizeTagKey(tag);
    if (!targetKey || uiState.activeTags.length === 0) {
      return;
    }
    var next = uiState.activeTags.filter(function (item) {
      return normalizeTagKey(item) !== targetKey;
    });
    if (next.length === uiState.activeTags.length) {
      return;
    }
    uiState.activeTags = next;
    syncTodayPickAutoCollapse();
    loadFeed();
  }

  function buildYouTubeUrl(video, timeStr) {
    var seconds = parseTimeToSeconds(timeStr);
    var ytId = getYouTubeVideoId(video);
    var baseUrl;
    if (ytId) {
      baseUrl = 'https://www.youtube.com/watch?v=' + encodeURIComponent(ytId);
    } else {
      var query = video ? String(video.title || '') : '';
      baseUrl = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(query);
    }
    if (seconds > 0) {
      return baseUrl + '&t=' + encodeURIComponent(String(seconds) + 's');
    }
    return baseUrl;
  }

  function getCommentText(comment) {
    if (typeof comment === 'string') {
      return comment;
    }
    return comment && typeof comment.text === 'string' ? comment.text : '';
  }

  function isLoggedIn() {
    return Boolean(serverState.user);
  }

  function isAdminUser() {
    return Boolean(serverState.user && serverState.user.isAdmin === true);
  }

  var uiState = {
    view: 'home', // 'home' | 'detail' | 'mypage'
    mypageTab: 'info', // 'info' | 'bookmarks' | 'channels'
    detailSource: 'home', // 'home' | 'bookmarks'
    activeTags: [],
    searchQuery: '',
    noShorts: true,
    hardMode: readHardModeStorage(),
    todayPickCollapsed: readTodayPickCollapsedStorage(),
    todayPickAutoCollapsed: false,
    todayPickFilterOverride: null,
    staleRetryFailed: false,
    confirmAdminHideKey: null,
    adminHideBusyId: null,
    detailVideoId: null,
    detailTime: '00:00',
    detailCommentMode: 'links',
    detailCommentsCollapsed: false,
    detailCommentsLimitByVideo: {},
    detailUntimedOpenByVideo: {},
    detailSidebarCollapsed: false,
    autoPlayNext: true,
    pendingAutoStart: false,
    channelFeedback: '',
    pickCommentFeedback: {},
    pickCommentsOpen: {}
  };

  var toastTimerId = null;
  var staleRetryFeedbackTimerId = null;
  var lastHiddenUndo = null;
  var scrollTopRafId = null;

  // YouTube IFrame Player API 상태
  var ytApiLoading = false;
  var ytApiReady = false;
  var ytPlayer = null;
  var ytPlayerVideoId = null;
  var isPlayerMoreThanHalfVisible = false;
  var playerVisibilityObserver = null;

  var els = {
    brandHomeBtn: document.getElementById('brand-home-btn'),
    openMypageBtn: document.getElementById('open-mypage-btn'),
    openMypageLabel: document.getElementById('open-mypage-label'),

    viewHome: document.getElementById('view-home'),
    viewDetail: document.getElementById('view-detail'),
    viewMypage: document.getElementById('view-mypage'),

    hardModeSwitch: document.getElementById('hard-mode-switch'),
    hardModeDesc: document.getElementById('hard-mode-desc'),
    hardModeDescFull: document.getElementById('hard-mode-desc-full'),
    hardModeDescShort: document.getElementById('hard-mode-desc-short'),
    hardModeStateText: document.getElementById('hard-mode-state-text'),
    tagSection: document.querySelector('.tag-section'),
    feedSearchForm: document.getElementById('feed-search-form'),
    feedSearchInput: document.getElementById('feed-search-input'),
    feedSearchClearBtn: document.getElementById('feed-search-clear-btn'),
    feedSearchSubmitBtn: document.getElementById('feed-search-submit-btn'),
    noShortsToggle: document.getElementById('no-shorts-toggle'),
    tagList: document.getElementById('tag-list'),
    activeTagBar: document.getElementById('active-tag-bar'),
    activeTagLabel: document.getElementById('active-tag-label'),
    activeTagChips: document.getElementById('active-tag-chips'),
    clearTagBtn: document.getElementById('clear-tag-btn'),
    toggleTodayPickBtn: document.getElementById('toggle-today-pick-btn'),
    todayPickBody: document.getElementById('today-pick-body'),
    todayAnonNote: document.getElementById('today-anon-note'),
    todayPairGrid: document.getElementById('today-pair-grid'),
    feedHeading: document.getElementById('feed-heading'),
    feedModeBadge: document.getElementById('feed-mode-badge'),
    feedStatusNotice: document.getElementById('feed-status-notice'),
    homeVideoList: document.getElementById('home-video-list'),
    feedLoadMoreSentinel: document.getElementById('feed-load-more-sentinel'),
    feedLoadMoreStatus: document.getElementById('feed-load-more-status'),

    detailBackBtn: document.getElementById('detail-back-btn'),
    detailBookmarkBtn: document.getElementById('detail-bookmark-btn'),
    detailBookmarkLabel: document.getElementById('detail-bookmark-label'),
    detailYouTubeLink: document.getElementById('detail-youtube-link'),
    detailNextBtn: document.getElementById('detail-next-btn'),
    detailErrorBox: document.getElementById('detail-error-box'),
    detailErrorMessage: document.getElementById('detail-error-message'),
    detailRetryBtn: document.getElementById('detail-retry-btn'),
    detailLayout: document.getElementById('detail-layout'),
    sidebarHeading: document.getElementById('sidebar-heading'),
    toggleSidebarBtn: document.getElementById('toggle-sidebar-btn'),
    detailSidebarList: document.getElementById('detail-sidebar-list'),
    detailPlayerStage: document.getElementById('detail-player-stage'),
    detailPlayerPlaceholder: document.getElementById('detail-player-placeholder'),
    detailPlaceholderLabel: document.getElementById('detail-placeholder-label'),
    detailYtHost: document.getElementById('detail-yt-host'),
    autoplayNextToggle: document.getElementById('autoplay-next-toggle'),
    detailPlaybackNotice: document.getElementById('detail-playback-notice'),
    detailTitle: document.getElementById('detail-title'),
    detailChannel: document.getElementById('detail-channel'),
    detailDuration: document.getElementById('detail-duration'),
    detailTags: document.getElementById('detail-tags'),
    detailCommentsSection: document.getElementById('detail-comments-section'),
    modeLinksBtn: document.getElementById('mode-links-btn'),
    modeBucketsBtn: document.getElementById('mode-buckets-btn'),
    detailTimelinePanel: document.getElementById('detail-timeline-panel'),
    detailTimelineBars: document.getElementById('detail-timeline-bars'),
    detailTimelineTicks: document.getElementById('detail-timeline-ticks'),
    detailTimelineEnd: document.getElementById('detail-timeline-end'),
    detailBucketsGrid: document.getElementById('detail-buckets-grid'),
    commentsListHeading: document.getElementById('comments-list-heading'),
    toggleCommentsBtn: document.getElementById('toggle-comments-btn'),
    detailNoTimestampNote: document.getElementById('detail-no-timestamp-note'),
    detailCommentsBody: document.getElementById('detail-comments-body'),

    mypageBackBtn: document.getElementById('mypage-back-btn'),
    mypageTablist: document.getElementById('mypage-tablist'),
    mypageTabButtons: document.querySelectorAll('.mypage-tab-btn'),
    mypagePanels: document.getElementById('mypage-panels'),
    panelInfo: document.getElementById('panel-mypage-info'),
    panelBookmarks: document.getElementById('panel-mypage-bookmarks'),
    panelChannels: document.getElementById('panel-mypage-channels'),

    infoLoggedOutView: document.getElementById('info-logged-out-view'),
    googleSigninSection: document.getElementById('google-signin-section'),
    googleGsiBtn: document.getElementById('google-gsi-btn'),
    devLoginSection: document.getElementById('dev-login-section'),
    devLoginForm: document.getElementById('dev-login-form'),
    devLoginEmail: document.getElementById('dev-login-email'),
    devLoginSubmit: document.getElementById('dev-login-submit'),
    authUnconfiguredSection: document.getElementById('auth-unconfigured-section'),
    authNotice: document.getElementById('auth-notice'),
    infoLoggedInView: document.getElementById('info-logged-in-view'),
    authModeBadge: document.getElementById('auth-mode-badge'),
    authUserEmail: document.getElementById('auth-user-email'),
    authLoggedInActions: document.getElementById('auth-logged-in-actions'),
    logoutBtn: document.getElementById('logout-btn'),
    withdrawBtn: document.getElementById('withdraw-btn'),
    withdrawConfirmBox: document.getElementById('withdraw-confirm-box'),
    withdrawConfirmYes: document.getElementById('withdraw-confirm-yes'),
    withdrawConfirmNo: document.getElementById('withdraw-confirm-no'),
    authLoggedInNotice: document.getElementById('auth-logged-in-notice'),

    bookmarksLockedView: document.getElementById('bookmarks-locked-view'),
    bookmarksGoInfoBtn: document.getElementById('bookmarks-go-info-btn'),
    bookmarksUnlockedView: document.getElementById('bookmarks-unlocked-view'),
    bookmarksHeading: document.getElementById('bookmarks-heading'),
    playBookmarksStartBtn: document.getElementById('play-bookmarks-start-btn'),
    bookmarksList: document.getElementById('bookmarks-list'),

    channelsLockedView: document.getElementById('channels-locked-view'),
    channelsGoInfoBtn: document.getElementById('channels-go-info-btn'),
    channelsUnlockedView: document.getElementById('channels-unlocked-view'),
    channelFeedback: document.getElementById('channel-feedback'),
    addMyChannelForm: document.getElementById('add-my-channel-form'),
    myChannelInput: document.getElementById('my-channel-input'),
    myChannelHardModeNote: document.getElementById('my-channel-hard-mode-note'),
    myChannelsList: document.getElementById('my-channels-list'),
    addBlockedChannelForm: document.getElementById('add-blocked-channel-form'),
    blockedChannelInput: document.getElementById('blocked-channel-input'),
    blockedChannelsList: document.getElementById('blocked-channels-list'),
    hiddenVideosList: document.getElementById('hidden-videos-list'),
    resetStateBtn: document.getElementById('reset-state-btn'),
    resetConfirmBox: document.getElementById('reset-confirm-box'),
    resetConfirmYes: document.getElementById('reset-confirm-yes'),
    resetConfirmNo: document.getElementById('reset-confirm-no'),

    appFooter: document.getElementById('app-footer'),
    appFooterNote: document.getElementById('app-footer-note'),
    scrollTopBtn: document.getElementById('scroll-top-btn'),
    hideToast: document.getElementById('hide-toast'),
    hideToastMessage: document.getElementById('hide-toast-message'),
    hideToastUndo: document.getElementById('hide-toast-undo'),
    hideToastLogin: document.getElementById('hide-toast-login')
  };

  function clearElement(el) {
    while (el.firstChild) {
      el.removeChild(el.firstChild);
    }
  }

  function resetMyState() {
    serverState.myState = {
      bookmarks: [],
      myChannels: [],
      blockedChannels: [],
      hiddenVideos: []
    };
    serverState.myStateLoading = false;
    serverState.myStateError = null;
    uiState.confirmAdminHideKey = null;
    uiState.adminHideBusyId = null;
  }

  function isChannelBlocked(channelId, channelName) {
    if (!isLoggedIn()) {
      return false;
    }
    var idStr = String(channelId || '').trim();
    var normId = normalizeChannelKey(idStr);
    var normName = normalizeChannelKey(channelName);
    return serverState.myState.blockedChannels.some(function (entry) {
      if (idStr && entry.key === idStr) {
        return true;
      }
      if (normId && normalizeChannelKey(entry.key) === normId) {
        return true;
      }
      if (normName && (normalizeChannelKey(entry.name) === normName || normalizeChannelKey(entry.key) === normName)) {
        return true;
      }
      return false;
    });
  }

  function findMyChannelMatch(channelId, channelName) {
    var idStr = String(channelId || '').trim();
    var normName = normalizeChannelKey(channelName);
    for (var i = 0; i < serverState.myState.myChannels.length; i += 1) {
      var entry = serverState.myState.myChannels[i];
      if (idStr && entry.key === idStr) {
        return entry;
      }
      if (normName && (normalizeChannelKey(entry.name) === normName || normalizeChannelKey(entry.key) === normName)) {
        return entry;
      }
    }
    return null;
  }

  function findBlockedChannelMatch(channelId, channelName) {
    var idStr = String(channelId || '').trim();
    var normName = normalizeChannelKey(channelName);
    for (var i = 0; i < serverState.myState.blockedChannels.length; i += 1) {
      var entry = serverState.myState.blockedChannels[i];
      if (idStr && entry.key === idStr) {
        return entry;
      }
      if (normName && (normalizeChannelKey(entry.name) === normName || normalizeChannelKey(entry.key) === normName)) {
        return entry;
      }
    }
    return null;
  }

  function findBookmarkEntryById(videoId) {
    if (!videoId) {
      return null;
    }
    for (var i = 0; i < serverState.myState.bookmarks.length; i += 1) {
      if (serverState.myState.bookmarks[i].videoId === videoId) {
        return serverState.myState.bookmarks[i];
      }
    }
    return null;
  }

  function findKnownVideoById(id) {
    if (!id) {
      return null;
    }
    var cached = serverState.detailCache[id];
    if (cached && cached.video) {
      return cached.video;
    }
    for (var i = 0; i < serverState.feedVideos.length; i += 1) {
      if (serverState.feedVideos[i].id === id) {
        return serverState.feedVideos[i];
      }
    }
    for (var j = 0; j < serverState.allVideos.length; j += 1) {
      if (serverState.allVideos[j].id === id) {
        return serverState.allVideos[j];
      }
    }
    var bm = findBookmarkEntryById(id);
    if (bm && bm.video) {
      return bm.video;
    }
    if (Array.isArray(serverState.picks.pair)) {
      for (var k = 0; k < serverState.picks.pair.length; k += 1) {
        if (serverState.picks.pair[k] && serverState.picks.pair[k].id === id) {
          return serverState.picks.pair[k];
        }
      }
    }
    return null;
  }

  function getVisibleFeedVideos() {
    return serverState.feedVideos.slice();
  }

  function isBookmarked(videoId) {
    if (!isLoggedIn()) {
      return false;
    }
    return Boolean(findBookmarkEntryById(videoId));
  }

  function syncScrollTopToastOffset(toastVisible) {
    if (els.scrollTopBtn) {
      els.scrollTopBtn.classList.toggle('has-toast-open', Boolean(toastVisible));
    }
  }

  function updateScrollTopButton() {
    if (!els.scrollTopBtn) {
      return;
    }
    var threshold = Math.max(320, Math.round(window.innerHeight || 600));
    var scrollY = window.scrollY || window.pageYOffset || 0;
    var show = scrollY >= threshold;
    els.scrollTopBtn.hidden = !show;
    els.scrollTopBtn.classList.toggle('is-hidden', !show);
  }

  function scheduleScrollTopUpdate() {
    if (scrollTopRafId !== null) {
      return;
    }
    if (typeof window.requestAnimationFrame === 'function') {
      scrollTopRafId = window.requestAnimationFrame(function () {
        scrollTopRafId = null;
        updateScrollTopButton();
      });
    } else {
      updateScrollTopButton();
    }
  }

  function scrollToPageTop() {
    var reduced = Boolean(
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
    window.scrollTo({
      top: 0,
      behavior: reduced ? 'auto' : 'smooth'
    });
  }

  function dismissToast() {
    if (toastTimerId !== null) {
      window.clearTimeout(toastTimerId);
      toastTimerId = null;
    }
    lastHiddenUndo = null;
    els.hideToast.classList.add('is-hidden');
    els.hideToastMessage.textContent = '';
    els.hideToastUndo.classList.add('is-hidden');
    if (els.hideToastLogin) {
      els.hideToastLogin.classList.add('is-hidden');
    }
    syncScrollTopToastOffset(false);
  }

  function showInfoToast(message) {
    if (toastTimerId !== null) {
      window.clearTimeout(toastTimerId);
      toastTimerId = null;
    }
    lastHiddenUndo = null;
    els.hideToastMessage.textContent = message;
    els.hideToastUndo.classList.add('is-hidden');
    if (els.hideToastLogin) {
      els.hideToastLogin.classList.add('is-hidden');
    }
    els.hideToast.classList.remove('is-hidden');
    syncScrollTopToastOffset(true);
    toastTimerId = window.setTimeout(function () {
      dismissToast();
    }, TOAST_DURATION_MS);
  }

  function showLoginToast(message) {
    if (toastTimerId !== null) {
      window.clearTimeout(toastTimerId);
      toastTimerId = null;
    }
    lastHiddenUndo = null;
    els.hideToastMessage.textContent = message || '로그인이 필요해요';
    els.hideToastUndo.classList.add('is-hidden');
    if (els.hideToastLogin) {
      els.hideToastLogin.classList.remove('is-hidden');
    }
    els.hideToast.classList.remove('is-hidden');
    syncScrollTopToastOffset(true);
    toastTimerId = window.setTimeout(function () {
      dismissToast();
    }, TOAST_DURATION_MS);
  }

  function showHideToast(undoPayload) {
    if (toastTimerId !== null) {
      window.clearTimeout(toastTimerId);
      toastTimerId = null;
    }
    lastHiddenUndo = undoPayload;
    var isVideoHide = Boolean(undoPayload && undoPayload.kind === 'video');
    els.hideToastMessage.textContent = isVideoHide
      ? '이 영상을 내 화면에서 숨겼어요'
      : ('\u2018' + undoPayload.channel + '\u2019 채널을 숨겼어요');
    els.hideToastUndo.classList.remove('is-hidden');
    if (els.hideToastLogin) {
      els.hideToastLogin.classList.add('is-hidden');
    }
    els.hideToast.classList.remove('is-hidden');
    syncScrollTopToastOffset(true);
    toastTimerId = window.setTimeout(function () {
      dismissToast();
    }, isVideoHide ? VIDEO_HIDE_TOAST_DURATION_MS : TOAST_DURATION_MS);
  }

  function setAuthNotice(msg, isError) {
    if (msg) {
      els.authNotice.textContent = msg;
      els.authNotice.classList.toggle('is-error', Boolean(isError));
      els.authNotice.classList.remove('is-hidden');
    } else {
      els.authNotice.textContent = '';
      els.authNotice.classList.remove('is-error');
      els.authNotice.classList.add('is-hidden');
    }
  }

  function setAuthLoggedInNotice(msg, isError) {
    if (msg) {
      els.authLoggedInNotice.textContent = msg;
      els.authLoggedInNotice.classList.toggle('is-error', Boolean(isError));
      els.authLoggedInNotice.classList.remove('is-hidden');
    } else {
      els.authLoggedInNotice.textContent = '';
      els.authLoggedInNotice.classList.remove('is-error');
      els.authLoggedInNotice.classList.add('is-hidden');
    }
  }

  function setChannelFeedback(msg, isError) {
    uiState.channelFeedback = msg || '';
    if (msg) {
      els.channelFeedback.textContent = msg;
      els.channelFeedback.classList.toggle('is-error', Boolean(isError));
      els.channelFeedback.classList.remove('is-hidden');
    } else {
      els.channelFeedback.textContent = '';
      els.channelFeedback.classList.remove('is-error');
      els.channelFeedback.classList.add('is-hidden');
    }
  }

  function updateServerModeIndicators() {
    var cfg = serverState.config;
    var footerMsg = '';
    if (cfg && cfg.mode === 'fixture') {
      els.feedModeBadge.textContent = '샘플 데이터';
      els.feedModeBadge.classList.remove('is-hidden');
      footerMsg = '현재 샘플 데이터 모드로 동작하고 있어요.';
    } else if (cfg && cfg.mode === 'live') {
      els.feedModeBadge.classList.add('is-hidden');
      footerMsg = '';
    } else if (serverState.configError) {
      els.feedModeBadge.classList.add('is-hidden');
      footerMsg = '로컬 서버에 연결할 수 없어요.';
    } else {
      els.feedModeBadge.classList.add('is-hidden');
      footerMsg = '';
    }
    if (els.appFooterNote) {
      els.appFooterNote.textContent = footerMsg;
    }
    if (els.appFooter) {
      els.appFooter.classList.toggle('is-hidden', !footerMsg);
    }
  }

  /* ==================== 서버 API 호출 ==================== */

  function loadMyState(options) {
    var opts = options || {};
    if (!API || !isLoggedIn()) {
      resetMyState();
      return Promise.resolve();
    }

    var reqId = ++myStateRequestSeq;
    serverState.myStateLoading = true;
    serverState.myStateError = null;

    return API.state().then(
      function (res) {
        if (reqId !== myStateRequestSeq || !isLoggedIn()) {
          return;
        }
        var rawBookmarks = res && Array.isArray(res.bookmarks) ? res.bookmarks : [];
        var rawMyChannels = res && Array.isArray(res.myChannels) ? res.myChannels : [];
        var rawBlocked = res && Array.isArray(res.blockedChannels) ? res.blockedChannels : [];
        var rawHiddenVideos = res && Array.isArray(res.hiddenVideos) ? res.hiddenVideos : [];

        serverState.myState = {
          bookmarks: rawBookmarks.map(function (b) {
            return {
              videoId: String(b.videoId || ''),
              savedAt: typeof b.savedAt === 'string' ? b.savedAt : null,
              video: b.video ? normalizeServerVideo(b.video) : null
            };
          }).filter(function (b) { return Boolean(b.videoId); }),
          myChannels: rawMyChannels.map(function (c) {
            return {
              key: String(c.key || ''),
              name: String(c.name || ''),
              isDefault: Boolean(c.isDefault)
            };
          }).filter(function (c) { return Boolean(c.key); }),
          blockedChannels: rawBlocked.map(function (c) {
            return {
              key: String(c.key || ''),
              name: String(c.name || '')
            };
          }).filter(function (c) { return Boolean(c.key); }),
          hiddenVideos: rawHiddenVideos.map(function (hv) {
            return {
              videoId: String(hv.videoId || ''),
              title: typeof hv.title === 'string' ? hv.title : '',
              channelName: typeof hv.channelName === 'string' ? hv.channelName : '',
              hiddenAt: typeof hv.hiddenAt === 'string' ? hv.hiddenAt : null
            };
          }).filter(function (hv) { return Boolean(hv.videoId); })
        };
        serverState.myStateLoading = false;
        serverState.myStateError = null;
        if (!opts.skipHomeRender || uiState.view !== 'home') {
          renderAll();
        }
      },
      function (err) {
        if (reqId !== myStateRequestSeq) {
          return;
        }
        if (err && err.code === 'login_required') {
          serverState.user = null;
          resetMyState();
          renderAll();
          return;
        }
        serverState.myStateLoading = false;
        serverState.myStateError = err && err.message
          ? err.message
          : '내 정보를 불러오지 못했어요.';
        renderAll();
      }
    );
  }

  function loadConfigAndMe(options) {
    var opts = options || {};
    var onConfigLoaded = typeof opts.onConfigLoaded === 'function' ? opts.onConfigLoaded : null;

    if (!API) {
      serverState.configError = 'API 클라이언트를 불러오지 못했어요.';
      updateServerModeIndicators();
      if (onConfigLoaded) {
        onConfigLoaded(serverState.tags);
      }
      renderAll();
      return Promise.resolve();
    }

    var cfgSeq = ++configRequestSeq;
    var configReq = API.config({ hard: uiState.hardMode }).then(
      function (cfg) {
        if (cfgSeq !== configRequestSeq) {
          return;
        }
        serverState.config = cfg;
        serverState.configError = null;
        serverState.tags = normalizeFeaturedTags(cfg && cfg.featuredTags);
        if (onConfigLoaded) {
          onConfigLoaded(serverState.tags);
        } else if (uiState.view === 'home') {
          renderTags();
        }
      },
      function (err) {
        if (cfgSeq !== configRequestSeq) {
          return;
        }
        serverState.config = null;
        serverState.configError = err && err.message
          ? err.message
          : '서버 설정을 불러오지 못했어요.';
        serverState.tags = normalizeFeaturedTags(null);
        if (onConfigLoaded) {
          onConfigLoaded(serverState.tags);
        } else if (uiState.view === 'home') {
          renderTags();
        }
      }
    );

    var meReq = API.me().then(
      function (res) {
        serverState.user = res && res.user ? res.user : null;
      },
      function () {
        serverState.user = null;
      }
    );

    return Promise.all([configReq, meReq]).then(function () {
      initialAuthResolved = true;
      updateServerModeIndicators();
      if (isLoggedIn()) {
        gsiPromptAttempted = true;
        return loadMyState().then(function () {
          renderAll();
        });
      }
      resetMyState();
      renderAll();
      maybePromptGoogleOneTap();
    });
  }

  function getFeedPollDelayMs() {
    var custom = Number(window.__GIMYO_POLL_MS);
    if (isFinite(custom) && custom >= 50) {
      return Math.floor(custom);
    }
    return DEFAULT_FEED_POLL_MS;
  }

  function clearFeedPollTimer() {
    if (feedPollTimerId !== null) {
      window.clearTimeout(feedPollTimerId);
      feedPollTimerId = null;
    }
  }

  function clearStaleRetryFeedback() {
    if (staleRetryFeedbackTimerId !== null) {
      window.clearTimeout(staleRetryFeedbackTimerId);
      staleRetryFeedbackTimerId = null;
    }
    uiState.staleRetryFailed = false;
  }

  function triggerStaleRetryFeedback() {
    clearStaleRetryFeedback();
    uiState.staleRetryFailed = true;
    staleRetryFeedbackTimerId = window.setTimeout(function () {
      staleRetryFeedbackTimerId = null;
      uiState.staleRetryFailed = false;
      if (uiState.view === 'home') {
        renderFeedStatusNotice();
      }
    }, STALE_RETRY_FEEDBACK_MS);
  }

  function syncServerStateFromFeedPager(activeTags, searchQuery) {
    serverState.feedVideos = feedPagerState.videos;
    serverState.feedFetchedAt = feedPagerState.fetchedAt;
    serverState.feedStale = feedPagerState.stale;
    serverState.feedCollecting = feedPagerState.collecting;
    serverState.feedNotice = feedPagerState.notice;
    serverState.feedLoading = feedPagerState.loadingInitial;
    serverState.feedError = feedPagerState.initialError;
    var q = arguments.length >= 2 ? searchQuery : uiState.searchQuery;
    if (!hasExplicitFilter(activeTags, q)) {
      serverState.allVideos = feedPagerState.videos;
    }
  }

  function syncFeedSentinelObservation() {
    if (!feedSentinelObserver || !els.feedLoadMoreSentinel) {
      return;
    }
    feedSentinelObserver.unobserve(els.feedLoadMoreSentinel);
    if (
      FEED_PAGER &&
      uiState.view === 'home' &&
      !document.hidden &&
      FEED_PAGER.canAutoLoadMore(feedPagerState)
    ) {
      feedSentinelObserver.observe(els.feedLoadMoreSentinel);
    }
  }

  function setupFeedSentinelObserver() {
    if (feedSentinelObserver || typeof window.IntersectionObserver !== 'function' || !els.feedLoadMoreSentinel) {
      return;
    }
    feedSentinelObserver = new window.IntersectionObserver(function (entries) {
      if (!entries || entries.length === 0) {
        return;
      }
      var hit = false;
      for (var i = 0; i < entries.length; i += 1) {
        if (entries[i] && entries[i].isIntersecting) {
          hit = true;
          break;
        }
      }
      if (!hit || uiState.view !== 'home' || document.hidden) {
        return;
      }
      if (FEED_PAGER && FEED_PAGER.canAutoLoadMore(feedPagerState)) {
        loadMoreFeed();
      }
    }, {
      root: null,
      rootMargin: '0px 0px 320px 0px',
      threshold: 0
    });
  }

  function syncFeedPolling() {
    clearFeedPollTimer();
    if (!serverState.feedCollecting) {
      return;
    }
    if (uiState.view !== 'home' || document.hidden) {
      return;
    }
    if (feedPagerState.loadingInitial || feedPagerState.loadingMore) {
      return;
    }
    feedPollTimerId = window.setTimeout(function () {
      feedPollTimerId = null;
      if (!serverState.feedCollecting || uiState.view !== 'home' || document.hidden) {
        return;
      }
      if (feedPagerState.loadingInitial || feedPagerState.loadingMore) {
        return;
      }
      loadFeed({ collectingPoll: true });
    }, getFeedPollDelayMs());
  }

  function loadFeed(options) {
    var opts = options || {};
    var isCollectingPoll = Boolean(opts.collectingPoll);
    clearFeedPollTimer();

    if (!API || !FEED_PAGER) {
      feedPagerState = FEED_PAGER
        ? FEED_PAGER.applyInitialFailure(
          FEED_PAGER.beginInitialLoad(feedPagerState).state,
          feedPagerState.generation + 1,
          'API 클라이언트를 불러오지 못했어요.'
        ).state
        : feedPagerState;
      serverState.feedLoading = false;
      serverState.feedCollecting = false;
      serverState.feedError = 'API 클라이언트를 불러오지 못했어요.';
      serverState.feedVideos = [];
      renderAll();
      return Promise.resolve();
    }

    var activeTags = getActiveTagsCopy();
    var searchQuery = uiState.searchQuery;
    var noShorts = Boolean(uiState.noShorts);

    if (isCollectingPoll) {
      var pollReq = FEED_PAGER.beginCollectingPoll(feedPagerState);
      if (!pollReq.allowed) {
        return Promise.resolve();
      }
      var pollGen = pollReq.generation;
      return API.feed({
        tags: activeTags.length > 0 ? activeTags : undefined,
        q: searchQuery || undefined,
        noShorts: noShorts || undefined,
        seed: SESSION_FEED_SEED,
        hard: uiState.hardMode
      }).then(
        function (res) {
          var wasCollecting = feedPagerState.collecting;
          var rawVideos = res && Array.isArray(res.videos) ? res.videos : [];
          var normalized = rawVideos.map(normalizeServerVideo).filter(Boolean);
          var applied = FEED_PAGER.applyCollectingPollSuccess(feedPagerState, pollGen, res, normalized);
          if (!applied.applied) {
            return;
          }
          feedPagerState = applied.state;
          syncServerStateFromFeedPager(activeTags, searchQuery, noShorts);
          if (applied.replacedVideos) {
            renderAll();
          } else if (uiState.view === 'home') {
            renderFeedStatusNotice();
            renderFeedPaginationFooter();
            syncFeedSentinelObservation();
          }
          syncFeedPolling();
          if (wasCollecting && !serverState.feedCollecting && feedPagerState.videos.length > 0 && !serverState.picks.pair) {
            loadPicksToday();
          }
        },
        function (err) {
          var msg = err && err.message ? err.message : '영상을 불러오지 못했어요.';
          var failed = FEED_PAGER.applyCollectingPollFailure(feedPagerState, pollGen, msg);
          if (!failed.applied) {
            return;
          }
          feedPagerState = failed.state;
          syncServerStateFromFeedPager(activeTags, searchQuery, noShorts);
          clearFeedPollTimer();
          if (feedPagerState.videos.length === 0) {
            renderAll();
          } else if (uiState.view === 'home') {
            renderFeedStatusNotice();
            renderFeedPaginationFooter();
          }
        }
      );
    }

    var initReq = FEED_PAGER.beginInitialLoad(feedPagerState);
    feedPagerState = initReq.state;
    syncServerStateFromFeedPager(activeTags, searchQuery, noShorts);
    syncFeedSentinelObservation();
    if (uiState.view === 'home') {
      renderHome();
    }

    return API.feed({
      tags: activeTags.length > 0 ? activeTags : undefined,
      q: searchQuery || undefined,
      noShorts: noShorts || undefined,
      seed: SESSION_FEED_SEED,
      hard: uiState.hardMode
    }).then(
      function (res) {
        var wasCollecting = serverState.feedCollecting;
        var rawVideos = res && Array.isArray(res.videos) ? res.videos : [];
        var normalized = rawVideos.map(normalizeServerVideo).filter(Boolean);
        var applied = FEED_PAGER.applyInitialSuccess(feedPagerState, initReq.generation, res, normalized);
        if (!applied.applied) {
          return;
        }
        feedPagerState = applied.state;
        if (opts.fromStaleRetry && feedPagerState.stale) {
          triggerStaleRetryFeedback();
        } else {
          clearStaleRetryFeedback();
        }
        syncServerStateFromFeedPager(activeTags, searchQuery, noShorts);
        renderAll();
        syncFeedPolling();
        if (wasCollecting && !serverState.feedCollecting && feedPagerState.videos.length > 0 && !serverState.picks.pair) {
          loadPicksToday();
        }
      },
      function (err) {
        var msg = err && err.message ? err.message : '영상을 불러오지 못했어요.';
        var failed = FEED_PAGER.applyInitialFailure(feedPagerState, initReq.generation, msg);
        if (!failed.applied) {
          return;
        }
        feedPagerState = failed.state;
        syncServerStateFromFeedPager(activeTags, searchQuery, noShorts);
        clearFeedPollTimer();
        renderAll();
      }
    );
  }

  function loadMoreFeed(options) {
    if (!API || !FEED_PAGER) {
      return Promise.resolve();
    }
    var req = FEED_PAGER.beginLoadMore(feedPagerState, options);
    if (!req.allowed) {
      return Promise.resolve();
    }
    var activeTags = getActiveTagsCopy();
    var searchQuery = uiState.searchQuery;
    var noShorts = Boolean(uiState.noShorts);
    feedPagerState = req.state;
    syncFeedSentinelObservation();
    if (uiState.view === 'home') {
      renderFeedPaginationFooter();
    }

    return API.feed({
      tags: activeTags.length > 0 ? activeTags : undefined,
      q: searchQuery || undefined,
      noShorts: noShorts || undefined,
      seed: SESSION_FEED_SEED,
      hard: uiState.hardMode,
      offset: req.offset
    }).then(
      function (res) {
        var rawVideos = res && Array.isArray(res.videos) ? res.videos : [];
        var normalized = rawVideos.map(normalizeServerVideo).filter(Boolean);
        var applied = FEED_PAGER.applyLoadMoreSuccess(feedPagerState, req.generation, res, normalized);
        if (!applied.applied) {
          return;
        }
        feedPagerState = applied.state;
        syncServerStateFromFeedPager(activeTags, searchQuery, noShorts);
        if (uiState.view === 'home') {
          renderFeedStatusNotice();
          if (applied.added.length > 0) {
            var frag = document.createDocumentFragment();
            applied.added.forEach(function (video) {
              frag.appendChild(createVideoCard(video));
            });
            els.homeVideoList.appendChild(frag);
          } else if (feedPagerState.videos.length === 0) {
            renderHome();
            return;
          }
          renderFeedPaginationFooter();
          syncFeedSentinelObservation();
        }
        syncFeedPolling();
      },
      function (err) {
        var msg = err && err.message ? err.message : '영상을 더 불러오지 못했어요.';
        var failed = FEED_PAGER.applyLoadMoreFailure(feedPagerState, req.generation, msg);
        if (!failed.applied) {
          return;
        }
        feedPagerState = failed.state;
        if (uiState.view === 'home') {
          renderFeedPaginationFooter();
          syncFeedSentinelObservation();
        }
        syncFeedPolling();
      }
    );
  }

  function loadPicksToday() {
    if (!API) {
      serverState.picks.loading = false;
      serverState.picks.error = 'API 클라이언트를 불러오지 못했어요.';
      if (uiState.view === 'home') {
        renderTodayPair();
      }
      return Promise.resolve();
    }

    var reqId = ++picksRequestSeq;
    serverState.picks.loading = true;
    serverState.picks.error = null;
    if (uiState.view === 'home' && !serverState.picks.pair) {
      renderTodayPair();
    }

    return API.picksToday({ hard: uiState.hardMode }).then(
      function (res) {
        if (reqId !== picksRequestSeq) {
          return;
        }
        var rawPair = res && Array.isArray(res.pair) ? res.pair : null;
        var normPair = rawPair && rawPair.length >= 2
          ? rawPair.slice(0, 2).map(normalizeServerVideo).filter(Boolean)
          : null;
        var rawFeatured = res && res.featured && typeof res.featured === 'object' ? res.featured : {};
        var normFeatured = {};
        Object.keys(rawFeatured).forEach(function (vid) {
          var list = rawFeatured[vid];
          if (!Array.isArray(list)) {
            return;
          }
          normFeatured[vid] = list.map(function (c) {
            return {
              id: c && c.id !== undefined ? String(c.id) : '',
              text: c && typeof c.text === 'string' ? c.text : '',
              recommendCount: c && typeof c.recommendCount === 'number' && isFinite(c.recommendCount) ? c.recommendCount : 0,
              createdAt: c && typeof c.createdAt === 'string' ? c.createdAt : null,
              iRecommended: Boolean(c && c.iRecommended)
            };
          }).filter(function (c) { return Boolean(c.id); });
        });

        var rawYoutube = res && res.youtube && typeof res.youtube === 'object' ? res.youtube : {};
        var normYoutube = {};
        Object.keys(rawYoutube).forEach(function (vid) {
          var list = rawYoutube[vid];
          if (!Array.isArray(list)) {
            return;
          }
          normYoutube[vid] = list
            .map(normalizeServerComment)
            .filter(function (c) { return Boolean(c.text && c.text.trim()); })
            .slice(0, 3);
        });

        serverState.picks.date = res && typeof res.date === 'string' ? res.date : null;
        serverState.picks.pair = normPair && normPair.length === 2 ? normPair : null;
        serverState.picks.picks = res && res.picks && typeof res.picks === 'object' ? res.picks : {};
        serverState.picks.myPick = res && typeof res.myPick === 'string' && res.myPick ? res.myPick : null;
        serverState.picks.featured = normFeatured;
        serverState.picks.youtube = normYoutube;
        serverState.picks.loading = false;
        serverState.picks.error = null;
        if (uiState.view === 'home') {
          renderTodayPair();
        }
      },
      function (err) {
        if (reqId !== picksRequestSeq) {
          return;
        }
        serverState.picks.loading = false;
        serverState.picks.error = err && err.message
          ? err.message
          : '오늘의 픽을 불러오지 못했어요.';
        if (uiState.view === 'home') {
          renderTodayPair();
        }
      }
    );
  }

  function loadVideoDetail(videoId) {
    if (!API) {
      serverState.detailLoading = false;
      serverState.detailError = 'API 클라이언트를 불러오지 못했어요.';
      serverState.detailErrorCode = 'no_api';
      if (uiState.view === 'detail') {
        renderDetail();
      }
      return Promise.resolve();
    }

    var reqId = ++detailRequestSeq;
    serverState.detailLoading = true;
    serverState.detailError = null;
    serverState.detailErrorCode = null;
    if (uiState.view === 'detail' && uiState.detailVideoId === videoId) {
      renderDetail();
    }

    return API.video(videoId).then(
      function (res) {
        if (reqId !== detailRequestSeq || uiState.detailVideoId !== videoId) {
          return;
        }
        var video = normalizeServerVideo(res && res.video);
        var comments = (res && Array.isArray(res.comments) ? res.comments : []).map(normalizeServerComment);
        if (video) {
          serverState.detailCache[videoId] = {
            video: video,
            comments: comments
          };
        }
        serverState.detailLoading = false;
        serverState.detailError = null;
        serverState.detailErrorCode = null;
        if (uiState.view === 'detail') {
          renderDetail();
        }
      },
      function (err) {
        if (reqId !== detailRequestSeq || uiState.detailVideoId !== videoId) {
          return;
        }
        serverState.detailLoading = false;
        serverState.detailErrorCode = err && err.code ? err.code : 'unknown';
        if (serverState.detailErrorCode === 'not_found') {
          delete serverState.detailCache[videoId];
          if (FEED_PAGER) {
            feedPagerState = FEED_PAGER.removeVideoById(feedPagerState, videoId);
            syncServerStateFromFeedPager(uiState.activeTags);
          } else {
            serverState.feedVideos = serverState.feedVideos.filter(function (v) { return v && v.id !== videoId; });
          }
          serverState.allVideos = serverState.allVideos.filter(function (v) { return v && v.id !== videoId; });
          serverState.myState.bookmarks = serverState.myState.bookmarks.map(function (b) {
            return b && b.videoId === videoId ? { videoId: b.videoId, savedAt: b.savedAt, video: null } : b;
          });
          if (Array.isArray(serverState.picks.pair) && serverState.picks.pair.some(function (v) { return v && v.id === videoId; })) {
            serverState.picks.pair = null;
          }
          serverState.detailError = '이 영상을 더 이상 볼 수 없어요';
        } else {
          serverState.detailError = err && err.message
            ? err.message
            : '영상 정보를 불러오지 못했어요.';
        }
        if (uiState.view === 'detail') {
          renderDetail();
        }
      }
    );
  }

  /* ==================== 구글 로그인 / 시험용 이메일 로그인 / 로그아웃 / 탈퇴 ==================== */

  function onLoggedInSuccess(userObj) {
    serverState.user = userObj || null;
    serverState.picks.reportedIds = {};
    uiState.pickCommentFeedback = {};
    setAuthNotice('', false);
    setAuthLoggedInNotice('', false);
    els.withdrawConfirmBox.classList.add('is-hidden');
    loadMyState();
    loadFeed();
    loadPicksToday();
    renderAll();
  }

  function handleGoogleCredentialResponse(response) {
    if (serverState.authBusy) {
      return;
    }
    var credential = response && typeof response.credential === 'string' ? response.credential : '';
    if (!credential) {
      setAuthNotice('구글 로그인 인증 정보를 받지 못했어요.', true);
      return;
    }
    serverState.authBusy = true;
    setAuthNotice('로그인하는 중이에요...', false);

    API.loginGoogle(credential).then(
      function (res) {
        serverState.authBusy = false;
        onLoggedInSuccess(res && res.user);
      },
      function (err) {
        serverState.authBusy = false;
        setAuthNotice(err && err.message ? err.message : '구글 로그인에 실패했어요.', true);
      }
    );
  }

  function ensureGsiInitialized(clientId) {
    if (!clientId || !window.google || !window.google.accounts || !window.google.accounts.id) {
      return false;
    }
    if (gsiInitializedClientId !== clientId) {
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: handleGoogleCredentialResponse,
        use_fedcm_for_prompt: true
      });
      gsiInitializedClientId = clientId;
    }
    return true;
  }

  function disableGoogleAutoSelectSafely() {
    if (
      window.google &&
      window.google.accounts &&
      window.google.accounts.id &&
      typeof window.google.accounts.id.disableAutoSelect === 'function'
    ) {
      try {
        window.google.accounts.id.disableAutoSelect();
      } catch (e) {
        // 무시
      }
    }
  }

  function renderGoogleSignInButtonNow(clientId) {
    if (!ensureGsiInitialized(clientId)) {
      return;
    }
    clearElement(els.googleGsiBtn);
    window.google.accounts.id.renderButton(els.googleGsiBtn, {
      theme: 'outline',
      size: 'large',
      text: 'continue_with',
      locale: 'ko'
    });
  }

  function loadGoogleGsiScript(clientId, showErrorOnFail) {
    if (!clientId || gsiLoading) {
      return;
    }
    gsiLoading = true;
    var script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.addEventListener('load', function () {
      gsiLoading = false;
      if (!isLoggedIn() && serverState.config && serverState.config.googleClientId === clientId) {
        if (uiState.view === 'mypage' && uiState.mypageTab === 'info') {
          renderGoogleSignInButtonNow(clientId);
        }
        maybePromptGoogleOneTap();
      }
    });
    script.addEventListener('error', function () {
      gsiLoading = false;
      if (showErrorOnFail) {
        setAuthNotice('구글 로그인 버튼을 불러오지 못했어요. 네트워크 연결을 확인해 주세요.', true);
      }
    });
    document.head.appendChild(script);
  }

  function maybePromptGoogleOneTap() {
    if (!initialAuthResolved || gsiPromptAttempted || isLoggedIn()) {
      return;
    }
    if (uiState.view !== 'home' && uiState.view !== 'mypage') {
      return;
    }
    var clientId = serverState.config && serverState.config.googleClientId;
    if (!clientId) {
      return;
    }
    if (window.google && window.google.accounts && window.google.accounts.id) {
      if (!ensureGsiInitialized(clientId)) {
        return;
      }
      gsiPromptAttempted = true;
      if (typeof window.google.accounts.id.prompt === 'function') {
        try {
          window.google.accounts.id.prompt(function () {
            // 거절·건너뜀·FedCM 미지원은 오류 없이 조용히 넘긴다.
          });
        } catch (e) {
          // 무시
        }
      }
      return;
    }
    loadGoogleGsiScript(clientId, false);
  }

  function mountGoogleSignInButton(clientId) {
    if (!clientId) {
      return;
    }
    if (window.google && window.google.accounts && window.google.accounts.id) {
      renderGoogleSignInButtonNow(clientId);
      return;
    }
    loadGoogleGsiScript(clientId, true);
  }

  function handleDevLoginSubmit(event) {
    event.preventDefault();
    if (serverState.authBusy) {
      return;
    }
    var email = String(els.devLoginEmail.value || '').trim();
    if (!email) {
      setAuthNotice('이메일 주소를 입력해 주세요.', true);
      return;
    }

    serverState.authBusy = true;
    els.devLoginSubmit.disabled = true;
    setAuthNotice('', false);

    API.loginDev(email).then(
      function (res) {
        serverState.authBusy = false;
        els.devLoginSubmit.disabled = false;
        els.devLoginEmail.value = '';
        onLoggedInSuccess(res && res.user);
      },
      function (err) {
        serverState.authBusy = false;
        els.devLoginSubmit.disabled = false;
        setAuthNotice(err && err.message ? err.message : '로그인에 실패했어요.', true);
      }
    );
  }

  function handleLogout() {
    if (serverState.authBusy) {
      return;
    }
    serverState.authBusy = true;
    els.logoutBtn.disabled = true;
    setAuthLoggedInNotice('', false);

    API.logout().then(
      function () {
        serverState.authBusy = false;
        els.logoutBtn.disabled = false;
        serverState.user = null;
        gsiPromptAttempted = true;
        disableGoogleAutoSelectSafely();
        resetMyState();
        serverState.picks.reportedIds = {};
        uiState.pickCommentFeedback = {};
        els.withdrawConfirmBox.classList.add('is-hidden');
        dismissToast();
        setAuthNotice('로그아웃했어요.', false);
        loadFeed();
        loadPicksToday();
        renderAll();
      },
      function (err) {
        serverState.authBusy = false;
        els.logoutBtn.disabled = false;
        setAuthLoggedInNotice(err && err.message ? err.message : '로그아웃에 실패했어요.', true);
      }
    );
  }

  function handleWithdrawAccount() {
    if (serverState.authBusy || !isLoggedIn()) {
      return;
    }
    serverState.authBusy = true;
    els.withdrawConfirmYes.disabled = true;
    setAuthLoggedInNotice('', false);

    API.deleteAccount().then(
      function () {
        serverState.authBusy = false;
        els.withdrawConfirmYes.disabled = false;
        serverState.user = null;
        gsiPromptAttempted = true;
        disableGoogleAutoSelectSafely();
        resetMyState();
        serverState.picks.reportedIds = {};
        uiState.pickCommentFeedback = {};
        els.withdrawConfirmBox.classList.add('is-hidden');
        dismissToast();
        setAuthNotice('탈퇴가 완료되어 모든 기록을 지웠어요.', false);
        loadFeed();
        loadPicksToday();
        renderAll();
      },
      function (err) {
        serverState.authBusy = false;
        els.withdrawConfirmYes.disabled = false;
        setAuthLoggedInNotice(err && err.message ? err.message : '탈퇴 처리에 실패했어요.', true);
      }
    );
  }

  /* ==================== 내 데이터 서버 연동 (북마크 · 채널 · 차단 · 초기화) ==================== */

  function toggleBookmark(videoId) {
    if (!isLoggedIn()) {
      showLoginToast('로그인이 필요해요');
      return;
    }
    var saved = isBookmarked(videoId);
    var req = saved ? API.removeBookmark(videoId) : API.addBookmark(videoId);
    req.then(
      function () {
        return loadMyState();
      },
      function (err) {
        showInfoToast(err && err.message ? err.message : '보관함 변경에 실패했어요.');
      }
    );
  }

  function removeBookmarkById(videoId) {
    if (!isLoggedIn()) {
      showLoginToast('로그인이 필요해요');
      return;
    }
    API.removeBookmark(videoId).then(
      function () {
        return loadMyState();
      },
      function (err) {
        showInfoToast(err && err.message ? err.message : '보관함에서 빼지 못했어요.');
      }
    );
  }

  function moveVisibleBookmark(videoId, direction) {
    if (!isLoggedIn()) {
      return;
    }
    var visibleEntries = getVisibleBookmarkEntries();
    var visIdx = -1;
    for (var i = 0; i < visibleEntries.length; i += 1) {
      if (visibleEntries[i].videoId === videoId) {
        visIdx = i;
        break;
      }
    }
    var targetVisIdx = visIdx + direction;
    if (visIdx === -1 || targetVisIdx < 0 || targetVisIdx >= visibleEntries.length) {
      return;
    }

    var idA = visibleEntries[visIdx].videoId;
    var idB = visibleEntries[targetVisIdx].videoId;
    var allBookmarks = serverState.myState.bookmarks.slice();
    var rawIdxA = -1;
    var rawIdxB = -1;
    for (var j = 0; j < allBookmarks.length; j += 1) {
      if (allBookmarks[j].videoId === idA) {
        rawIdxA = j;
      } else if (allBookmarks[j].videoId === idB) {
        rawIdxB = j;
      }
    }
    if (rawIdxA === -1 || rawIdxB === -1) {
      return;
    }

    var tmp = allBookmarks[rawIdxA];
    allBookmarks[rawIdxA] = allBookmarks[rawIdxB];
    allBookmarks[rawIdxB] = tmp;

    var orderedIds = allBookmarks.map(function (b) { return b.videoId; });
    API.reorderBookmarks(orderedIds).then(
      function () {
        serverState.myState.bookmarks = allBookmarks;
        renderAll();
      },
      function (err) {
        showInfoToast(err && err.message ? err.message : '순서를 바꾸지 못했어요.');
        loadMyState();
      }
    );
  }

  function getVisibleBookmarkEntries() {
    if (!isLoggedIn()) {
      return [];
    }
    var result = [];
    serverState.myState.bookmarks.forEach(function (entry) {
      if (entry.video) {
        if (isChannelBlocked(entry.video.channelId, entry.video.channelName)) {
          return;
        }
        result.push({
          kind: 'video',
          videoId: entry.videoId,
          savedAt: entry.savedAt,
          video: entry.video
        });
      } else {
        result.push({
          kind: 'missing',
          videoId: entry.videoId,
          savedAt: entry.savedAt,
          video: null
        });
      }
    });
    return result;
  }

  function addMyChannel(rawInput) {
    if (!isLoggedIn()) {
      showLoginToast('로그인이 필요해요');
      return;
    }
    var input = String(rawInput || '').trim().replace(/\s+/g, ' ');
    if (!input) {
      setChannelFeedback('추가할 채널 이름이나 주소를 입력해 주세요.', true);
      return;
    }
    if (findBlockedChannelMatch(input, input)) {
      setChannelFeedback('차단한 채널 목록에 있습니다. 먼저 차단을 해제해 주세요.', true);
      return;
    }

    var prevKeys = new Set(serverState.myState.myChannels.map(function (c) { return c.key; }));

    API.addChannel(input).then(
      function (res) {
        var ch = res && res.channel ? res.channel : null;
        var addedKey = ch ? String(ch.key || '') : '';
        var addedName = ch ? String(ch.name || input) : input;
        if (addedKey && prevKeys.has(addedKey)) {
          setChannelFeedback('이미 내 채널에 있는 채널입니다.', false);
        } else {
          setChannelFeedback('내 채널에 추가했습니다: ' + addedName, false);
        }
        return Promise.all([loadMyState(), loadFeed()]);
      },
      function (err) {
        setChannelFeedback(err && err.message ? err.message : '채널을 추가하지 못했어요.', true);
      }
    );
  }

  function removeMyChannel(entry) {
    if (!isLoggedIn()) {
      showLoginToast('로그인이 필요해요');
      return;
    }
    var key = entry && entry.key ? entry.key : '';
    var name = entry && entry.name ? entry.name : key;
    if (!key) {
      return;
    }
    API.removeChannel(key).then(
      function () {
        setChannelFeedback('내 채널에서 뺐습니다: ' + name, false);
        return Promise.all([loadMyState(), loadFeed()]);
      },
      function (err) {
        setChannelFeedback(err && err.message ? err.message : '내 채널에서 빼지 못했어요.', true);
      }
    );
  }

  function blockChannel(rawInput, fromHomeCard, channelId) {
    if (!isLoggedIn()) {
      showLoginToast('로그인이 필요해요');
      return;
    }
    var name = String(rawInput || '').trim().replace(/\s+/g, ' ');
    if (!name) {
      setChannelFeedback('숨길 채널 이름을 입력해 주세요.', true);
      return;
    }
    if (!fromHomeCard && findBlockedChannelMatch(channelId, name)) {
      setChannelFeedback('이미 차단한 채널 목록에 있습니다.', false);
      return;
    }

    var myMatch = findMyChannelMatch(channelId, name);
    var wasInMyChannels = Boolean(myMatch);
    var displayName = myMatch ? myMatch.name : name;
    var sendChannel = (channelId && String(channelId).trim()) || (myMatch ? myMatch.key : name);

    API.blockChannel(sendChannel).then(
      function () {
        return Promise.all([loadMyState(), loadFeed()]).then(function () {
          var blockedMatch = findBlockedChannelMatch(sendChannel, displayName);
          var blockedKey = blockedMatch ? blockedMatch.key : sendChannel;

          if (fromHomeCard) {
            showHideToast({
              kind: 'channel',
              channel: displayName,
              blockedKey: blockedKey,
              wasInMyChannels: wasInMyChannels,
              restoreInput: myMatch ? myMatch.key : displayName
            });
          } else if (wasInMyChannels) {
            setChannelFeedback('차단한 채널에 추가했고 내 채널에서 뺐습니다: ' + displayName, false);
          } else {
            setChannelFeedback('차단한 채널에 추가했습니다: ' + displayName, false);
          }
        });
      },
      function (err) {
        var msg = err && err.message ? err.message : '채널을 숨기지 못했어요.';
        if (fromHomeCard) {
          showInfoToast(msg);
        } else {
          setChannelFeedback(msg, true);
        }
      }
    );
  }

  function hideVideoForMe(video) {
    if (!video || !video.id) {
      return;
    }
    if (!isLoggedIn()) {
      showLoginToast('로그인 후 사용할 수 있어요');
      return;
    }
    if (!API || typeof API.hideVideoForMe !== 'function') {
      return;
    }
    var videoId = video.id;
    API.hideVideoForMe(videoId).then(
      function () {
        if (FEED_PAGER) {
          feedPagerState = FEED_PAGER.removeVideoById(feedPagerState, videoId);
          syncServerStateFromFeedPager(uiState.activeTags);
        } else {
          serverState.feedVideos = serverState.feedVideos.filter(function (v) {
            return v && v.id !== videoId;
          });
        }
        serverState.allVideos = serverState.allVideos.filter(function (v) {
          return v && v.id !== videoId;
        });

        var removedDirectly = false;
        if (uiState.view === 'home' && els.homeVideoList && feedPagerState.videos.length > 0) {
          var cards = els.homeVideoList.querySelectorAll('.video-card');
          for (var i = 0; i < cards.length; i += 1) {
            if (cards[i].getAttribute('data-video-id') === videoId) {
              cards[i].parentNode.removeChild(cards[i]);
              removedDirectly = true;
              break;
            }
          }
        }
        if (removedDirectly) {
          renderFeedPaginationFooter();
          syncFeedSentinelObservation();
        } else if (uiState.view === 'home') {
          renderHome();
        }

        showHideToast({
          kind: 'video',
          videoId: videoId
        });
        loadMyState({ skipHomeRender: true });
      },
      function (err) {
        showInfoToast(err && err.message ? err.message : '영상을 숨기지 못했어요.');
      }
    );
  }

  function unhideVideoForMe(entry) {
    if (!isLoggedIn()) {
      showLoginToast('로그인 후 사용할 수 있어요');
      return;
    }
    var videoId = entry && entry.videoId ? entry.videoId : '';
    if (!videoId || !API || typeof API.unhideVideoForMe !== 'function') {
      return;
    }
    API.unhideVideoForMe(videoId).then(
      function () {
        setChannelFeedback('영상을 다시 보이게 했어요.', false);
        return Promise.all([loadMyState(), loadFeed()]);
      },
      function (err) {
        setChannelFeedback(err && err.message ? err.message : '다시 보기에 실패했어요.', true);
      }
    );
  }

  function reportVideoForMe(video) {
    if (!video || !video.id) {
      return;
    }
    if (!isLoggedIn()) {
      showLoginToast('로그인 후 사용할 수 있어요');
      return;
    }
    if (!API || typeof API.reportVideo !== 'function') {
      return;
    }
    API.reportVideo(video.id).then(
      function () {
        showInfoToast('제보했어요. 운영자가 확인할게요.');
      },
      function (err) {
        var msg = err && err.message ? err.message : '제보하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
        showInfoToast(msg);
      }
    );
  }

  function undoLastHiddenChannel() {
    if (!lastHiddenUndo || !isLoggedIn()) {
      return;
    }
    var payload = lastHiddenUndo;
    dismissToast();

    if (payload.kind === 'video') {
      if (!API || typeof API.unhideVideoForMe !== 'function') {
        return;
      }
      API.unhideVideoForMe(payload.videoId).then(
        function () {
          return Promise.all([loadMyState(), loadFeed()]);
        },
        function (err) {
          showInfoToast(err && err.message ? err.message : '되돌리기에 실패했어요.');
          loadMyState();
          loadFeed();
        }
      );
      return;
    }

    API.unblockChannel(payload.blockedKey).then(
      function () {
        if (payload.wasInMyChannels && payload.restoreInput) {
          return API.addChannel(payload.restoreInput);
        }
        return null;
      }
    ).then(
      function () {
        return Promise.all([loadMyState(), loadFeed()]);
      },
      function (err) {
        showInfoToast(err && err.message ? err.message : '되돌리기에 실패했어요.');
        loadMyState();
        loadFeed();
      }
    );
  }

  function unblockChannel(entry) {
    if (!isLoggedIn()) {
      showLoginToast('로그인이 필요해요');
      return;
    }
    var key = entry && entry.key ? entry.key : '';
    var name = entry && entry.name ? entry.name : key;
    if (!key) {
      return;
    }
    API.unblockChannel(key).then(
      function () {
        setChannelFeedback('차단을 해제했습니다: ' + name, false);
        return Promise.all([loadMyState(), loadFeed()]);
      },
      function (err) {
        setChannelFeedback(err && err.message ? err.message : '차단을 해제하지 못했어요.', true);
      }
    );
  }

  function resetChannelsOnly() {
    if (!isLoggedIn()) {
      return;
    }
    API.resetChannels().then(
      function () {
        dismissToast();
        els.resetConfirmBox.classList.add('is-hidden');
        setChannelFeedback('채널 설정을 처음 상태로 되돌렸습니다.', false);
        return Promise.all([loadMyState(), loadFeed()]);
      },
      function (err) {
        setChannelFeedback(err && err.message ? err.message : '채널 설정을 되돌리지 못했어요.', true);
      }
    );
  }

  /* ==================== 오늘의 픽 · 기묘튜브 댓글 · 추천 · 신고 ==================== */

  function getActivePickedVideoId() {
    if (isLoggedIn()) {
      return serverState.picks.myPick;
    }
    return null;
  }

  function executeAdminHideVideo(videoId, source) {
    if (!videoId || !isAdminUser() || !API || typeof API.adminHideVideo !== 'function') {
      return;
    }
    if (uiState.adminHideBusyId === videoId) {
      return;
    }
    uiState.adminHideBusyId = videoId;
    renderHome();

    API.adminHideVideo(videoId).then(
      function () {
        uiState.adminHideBusyId = null;
        uiState.confirmAdminHideKey = null;
        if (FEED_PAGER) {
          feedPagerState = FEED_PAGER.removeVideoById(feedPagerState, videoId);
          syncServerStateFromFeedPager(uiState.activeTags);
        } else {
          serverState.feedVideos = serverState.feedVideos.filter(function (v) {
            return v && v.id !== videoId;
          });
        }
        serverState.allVideos = serverState.allVideos.filter(function (v) {
          return v && v.id !== videoId;
        });
        var inTodayPair = Array.isArray(serverState.picks.pair) &&
          serverState.picks.pair.some(function (v) { return v && v.id === videoId; });
        showInfoToast('영상을 숨겼어요. 운영자 화면에서 복원할 수 있어요.');
        renderHome();
        if (source === 'pick' || inTodayPair) {
          loadPicksToday();
        }
      },
      function (err) {
        uiState.adminHideBusyId = null;
        uiState.confirmAdminHideKey = null;
        var msg = err && err.message ? err.message : '영상을 숨기지 못했어요.';
        showInfoToast(msg);
        renderHome();
      }
    );
  }

  function createAdminHideConfirmBox(videoId, source) {
    var box = document.createElement('div');
    box.className = 'reset-confirm-box admin-hide-confirm';
    box.setAttribute('data-admin-hide-confirm', videoId);

    var text = document.createElement('p');
    text.className = 'reset-confirm-text';
    text.textContent = '이 영상을 홈과 오늘의 픽에서 숨길까요?';
    box.appendChild(text);

    var actions = document.createElement('div');
    actions.className = 'reset-confirm-actions';

    var yesBtn = document.createElement('button');
    yesBtn.type = 'button';
    yesBtn.className = 'amber-btn';
    yesBtn.textContent = uiState.adminHideBusyId === videoId ? '숨기는 중…' : '숨기기 확인';
    yesBtn.disabled = uiState.adminHideBusyId === videoId;
    yesBtn.setAttribute('data-admin-hide-confirm-yes', videoId);
    yesBtn.addEventListener('click', function () {
      executeAdminHideVideo(videoId, source);
    });
    actions.appendChild(yesBtn);

    var noBtn = document.createElement('button');
    noBtn.type = 'button';
    noBtn.className = 'secondary-btn';
    noBtn.textContent = '취소';
    noBtn.disabled = uiState.adminHideBusyId === videoId;
    noBtn.addEventListener('click', function () {
      uiState.confirmAdminHideKey = null;
      renderHome();
    });
    actions.appendChild(noBtn);

    box.appendChild(actions);
    return box;
  }

  function selectTodayPick(videoId) {
    if (!videoId) {
      return;
    }
    if (!isLoggedIn()) {
      showLoginToast('로그인이 필요해요');
      return;
    }

    if (serverState.picks.myPick) {
      return;
    }

    API.pick(videoId).then(
      function (res) {
        if (res && res.picks && typeof res.picks === 'object') {
          serverState.picks.picks = res.picks;
        }
        serverState.picks.myPick = res && typeof res.myPick === 'string' ? res.myPick : videoId;
        renderTodayPair();
      },
      function (err) {
        showInfoToast(err && err.message ? err.message : '오늘의 픽을 저장하지 못했어요.');
        loadPicksToday();
      }
    );
  }

  function recommendGimyoComment(videoId, comment) {
    if (!isLoggedIn()) {
      showLoginToast('로그인이 필요해요');
      return;
    }
    if (!comment || !comment.id) {
      return;
    }
    if (comment.iRecommended) {
      uiState.pickCommentFeedback[videoId] = '이미 추천했어요';
      showInfoToast('이미 추천했어요');
      renderTodayPair();
      return;
    }

    API.recommend(comment.id).then(
      function (res) {
        if (res && typeof res.recommendCount === 'number' && isFinite(res.recommendCount)) {
          comment.recommendCount = res.recommendCount;
        } else {
          comment.recommendCount = (comment.recommendCount || 0) + 1;
        }
        comment.iRecommended = true;
        renderTodayPair();
        loadPicksToday();
      },
      function (err) {
        if (err && err.code === 'already_recommended') {
          comment.iRecommended = true;
          uiState.pickCommentFeedback[videoId] = '이미 추천했어요';
          showInfoToast('이미 추천했어요');
          renderTodayPair();
          return;
        }
        var msg = err && err.message ? err.message : '추천하지 못했어요.';
        uiState.pickCommentFeedback[videoId] = msg;
        showInfoToast(msg);
        renderTodayPair();
      }
    );
  }

  function reportGimyoComment(videoId, comment) {
    if (!isLoggedIn()) {
      showLoginToast('로그인이 필요해요');
      return;
    }
    if (!comment || !comment.id) {
      return;
    }
    if (serverState.picks.reportedIds[comment.id]) {
      uiState.pickCommentFeedback[videoId] = '이미 신고했어요';
      showInfoToast('이미 신고했어요');
      renderTodayPair();
      return;
    }

    API.report(comment.id).then(
      function () {
        serverState.picks.reportedIds[comment.id] = true;
        uiState.pickCommentFeedback[videoId] = '신고가 접수됐어요.';
        showInfoToast('신고가 접수됐어요.');
        loadPicksToday();
        renderTodayPair();
      },
      function (err) {
        var msg = err && err.message ? err.message : '신고 접수에 실패했어요.';
        uiState.pickCommentFeedback[videoId] = msg;
        showInfoToast(msg);
        renderTodayPair();
      }
    );
  }

  function submitGimyoComment(videoId, rawText, inputEl, submitBtn) {
    if (!isLoggedIn()) {
      showLoginToast('로그인이 필요해요');
      return;
    }
    var text = String(rawText || '').trim();
    if (!text) {
      uiState.pickCommentFeedback[videoId] = '댓글 내용을 입력해 주세요.';
      renderTodayPair();
      return;
    }
    if (Array.from(text).length > MAX_PICK_COMMENT_LENGTH) {
      uiState.pickCommentFeedback[videoId] = '댓글은 최대 200자까지 남길 수 있어요.';
      renderTodayPair();
      return;
    }
    if (LINK_BLOCK_RE.test(text)) {
      uiState.pickCommentFeedback[videoId] = '링크(http, www)가 포함된 댓글은 남길 수 없어요.';
      renderTodayPair();
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
    }

    API.postComment(videoId, text).then(
      function () {
        if (submitBtn) {
          submitBtn.disabled = false;
        }
        if (inputEl) {
          inputEl.value = '';
        }
        uiState.pickCommentFeedback[videoId] = '댓글을 남겼어요.';
        renderTodayPair();
        loadPicksToday();
      },
      function (err) {
        if (submitBtn) {
          submitBtn.disabled = false;
        }
        uiState.pickCommentFeedback[videoId] = err && err.message
          ? err.message
          : '댓글을 남기지 못했어요.';
        renderTodayPair();
      }
    );
  }

  /* ==================== 공통 DOM 요소 생성 ==================== */

  function createReportIconSvgElement() {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'report-svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '12');
    svg.setAttribute('height', '12');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    var dome = document.createElementNS(SVG_NS, 'path');
    dome.setAttribute('d', 'M7 18v-5a5 5 0 0 1 10 0v5');
    svg.appendChild(dome);

    var base = document.createElementNS(SVG_NS, 'path');
    base.setAttribute('d', 'M5 18h14');
    svg.appendChild(base);

    var rayTop = document.createElementNS(SVG_NS, 'path');
    rayTop.setAttribute('d', 'M12 2v2');
    svg.appendChild(rayTop);

    var rayLeft = document.createElementNS(SVG_NS, 'path');
    rayLeft.setAttribute('d', 'M4.93 5.93l1.41 1.41');
    svg.appendChild(rayLeft);

    var rayRight = document.createElementNS(SVG_NS, 'path');
    rayRight.setAttribute('d', 'M19.07 5.93l-1.41 1.41');
    svg.appendChild(rayRight);

    return svg;
  }

  function createBookmarkSvgElement(filled) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'bookmark-svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '15');
    svg.setAttribute('height', '15');
    svg.setAttribute('fill', filled ? 'currentColor' : 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    var path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z');
    svg.appendChild(path);
    return svg;
  }

  function createPlayTriangleSvgElement() {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'card-play-svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    var poly = document.createElementNS(SVG_NS, 'polygon');
    poly.setAttribute('points', '6,4 20,12 6,20');
    svg.appendChild(poly);
    return svg;
  }

  function createMoreDotsSvgElement() {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'card-more-svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    [5, 12, 19].forEach(function (cx) {
      var c = document.createElementNS(SVG_NS, 'circle');
      c.setAttribute('cx', String(cx));
      c.setAttribute('cy', '12');
      c.setAttribute('r', '1.8');
      svg.appendChild(c);
    });
    return svg;
  }

  function createExternalArrowSvgElement() {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'card-yt-ext-svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '10');
    svg.setAttribute('height', '10');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.4');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    var p1 = document.createElementNS(SVG_NS, 'path');
    p1.setAttribute('d', 'M7 17L17 7');
    svg.appendChild(p1);
    var p2 = document.createElementNS(SVG_NS, 'path');
    p2.setAttribute('d', 'M8 7h9v9');
    svg.appendChild(p2);
    return svg;
  }

  function createChevronSvgElement() {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'card-comments-chevron');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '13');
    svg.setAttribute('height', '13');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    var path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M6 9l6 6 6-6');
    svg.appendChild(path);
    return svg;
  }

  function createBookmarkIconButton(videoId) {
    var saved = isBookmarked(videoId);
    var label = saved ? '보관함에서 빼기' : '보관함에 담기';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bookmark-btn card-bookmark-icon-btn';
    btn.setAttribute('aria-pressed', saved ? 'true' : 'false');
    btn.setAttribute('aria-label', label);
    btn.title = label;
    btn.setAttribute('data-bookmark-video-id', videoId);
    btn.appendChild(createBookmarkSvgElement(saved));
    btn.addEventListener('click', function () {
      toggleBookmark(videoId);
    });
    return btn;
  }

  function createCardWatchPrimaryButton(video) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'card-watch-primary-btn';
    btn.appendChild(createPlayTriangleSvgElement());
    var txt = document.createElement('span');
    txt.textContent = '바로 보기';
    btn.appendChild(txt);
    btn.addEventListener('click', function () {
      openDetail(video.id, '00:00', { source: 'home' });
    });
    return btn;
  }

  function createCardWatchIconButton(video) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'card-watch-icon-btn card-icon-action-btn';
    btn.setAttribute('aria-label', '바로 보기');
    btn.title = '바로 보기';
    btn.setAttribute('data-tooltip', '바로 보기');
    btn.appendChild(createPlayTriangleSvgElement());
    var txt = document.createElement('span');
    txt.className = 'card-icon-sr-label';
    txt.textContent = '바로 보기';
    btn.appendChild(txt);
    btn.addEventListener('click', function () {
      openDetail(video.id, '00:00', { source: 'home' });
    });
    return btn;
  }

  function createCardYouTubeIconLink(video) {
    var a = document.createElement('a');
    a.className = 'card-yt-primary-btn is-secondary card-yt-icon-btn card-icon-action-btn';
    a.href = buildYouTubeUrl(video, '00:00');
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.setAttribute('aria-label', '유튜브에서 보기 (새 창)');
    a.title = '유튜브에서 보기 (새 창)';
    a.setAttribute('data-tooltip', '유튜브에서 보기 (새 창)');
    a.appendChild(createPlayTriangleSvgElement());
    var txt = document.createElement('span');
    txt.className = 'card-icon-sr-label';
    txt.textContent = '유튜브에서 보기';
    a.appendChild(txt);
    a.appendChild(createExternalArrowSvgElement());
    return a;
  }

  var activeCardMenu = null;

  function closeActiveCardMenu(restoreFocus) {
    if (!activeCardMenu) {
      return;
    }
    var prev = activeCardMenu;
    activeCardMenu = null;
    prev.menuEl.classList.add('is-hidden');
    prev.menuEl.hidden = true;
    prev.triggerBtn.setAttribute('aria-expanded', 'false');
    if (prev.cardEl) {
      prev.cardEl.classList.remove('has-open-menu');
    }
    if (restoreFocus && prev.triggerBtn && typeof prev.triggerBtn.focus === 'function') {
      prev.triggerBtn.focus();
    }
  }

  function openCardMenu(cardEl, triggerBtn, menuEl, videoId, focusTarget) {
    if (activeCardMenu && activeCardMenu.menuEl === menuEl) {
      closeActiveCardMenu(false);
      return;
    }
    closeActiveCardMenu(false);
    activeCardMenu = {
      cardEl: cardEl,
      triggerBtn: triggerBtn,
      menuEl: menuEl,
      videoId: videoId
    };
    menuEl.hidden = false;
    menuEl.classList.remove('is-hidden');
    triggerBtn.setAttribute('aria-expanded', 'true');
    if (cardEl) {
      cardEl.classList.add('has-open-menu');
    }

    var items = Array.prototype.slice.call(menuEl.querySelectorAll('[role="menuitem"]'));
    if (items.length > 0) {
      if (focusTarget === 'last') {
        items[items.length - 1].focus();
      } else if (focusTarget === 'first') {
        items[0].focus();
      }
    }
  }

  // scope 'pick': 오늘의 픽 쌍은 모두에게 같아서 개인 숨기기 항목은 넣지 않는다.
  function createCardOverflowMenu(video, cardEl, scope) {
    var isPickScope = scope === 'pick';
    var wrap = document.createElement('div');
    wrap.className = 'card-more-wrap';

    var menuId = (isPickScope ? 'pick-menu-' : 'card-menu-') + String(video.id || '').replace(/[^A-Za-z0-9_-]/g, '_');

    var triggerBtn = document.createElement('button');
    triggerBtn.type = 'button';
    triggerBtn.className = 'card-more-btn';
    triggerBtn.setAttribute('aria-label', '더보기');
    triggerBtn.title = '더보기';
    triggerBtn.setAttribute('aria-haspopup', 'menu');
    triggerBtn.setAttribute('aria-expanded', 'false');
    triggerBtn.setAttribute('aria-controls', menuId);
    triggerBtn.appendChild(createMoreDotsSvgElement());

    var menuEl = document.createElement('div');
    menuEl.id = menuId;
    menuEl.className = 'card-more-menu is-hidden';
    menuEl.setAttribute('role', 'menu');
    menuEl.hidden = true;

    function addMenuItem(label, actionKey, isDanger, onSelect) {
      var item = document.createElement('button');
      item.type = 'button';
      item.className = 'card-menu-item' + (isDanger ? ' is-danger' : '');
      item.setAttribute('role', 'menuitem');
      item.tabIndex = -1;
      item.setAttribute('data-menu-action', actionKey);
      item.textContent = label;
      item.addEventListener('click', function (event) {
        event.stopPropagation();
        closeActiveCardMenu(false);
        onSelect();
      });
      menuEl.appendChild(item);
      return item;
    }

    if (!isPickScope) {
      addMenuItem('이 영상 안 보기', 'hide-video', false, function () {
        if (!isLoggedIn()) {
          showLoginToast('로그인 후 사용할 수 있어요');
          return;
        }
        hideVideoForMe(video);
      });

      addMenuItem('이 채널 안 보기', 'hide-channel', false, function () {
        if (!isLoggedIn()) {
          showLoginToast('로그인 후 사용할 수 있어요');
          return;
        }
        blockChannel(video.channelName, true, video.channelId);
      });
    }

    addMenuItem('공포 영상이 아니에요 (관리자에게 제보)', 'report-video', false, function () {
      if (!isLoggedIn()) {
        showLoginToast('로그인 후 사용할 수 있어요');
        return;
      }
      reportVideoForMe(video);
    });

    // 운영자 전용 메뉴 항목은 isAdminUser()일 때만 DOM에 생성한다(보안은 서버 가드가 맡는다).
    if (isAdminUser()) {
      var divider = document.createElement('div');
      divider.className = 'card-menu-divider';
      divider.setAttribute('role', 'separator');
      menuEl.appendChild(divider);

      addMenuItem('이 영상 숨기기(모두에게)', 'admin-hide-video', true, function () {
        var hideKey = (isPickScope ? 'pick:' : 'home:') + video.id;
        uiState.confirmAdminHideKey = uiState.confirmAdminHideKey === hideKey ? null : hideKey;
        if (isPickScope) {
          renderTodayPair();
        } else {
          renderHome();
        }
      });
    }

    triggerBtn.addEventListener('click', function (event) {
      event.stopPropagation();
      var isOpen = activeCardMenu && activeCardMenu.menuEl === menuEl;
      if (isOpen) {
        closeActiveCardMenu(false);
      } else {
        openCardMenu(cardEl, triggerBtn, menuEl, video.id, event.detail === 0 ? 'first' : null);
      }
    });

    triggerBtn.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        openCardMenu(cardEl, triggerBtn, menuEl, video.id, 'first');
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        openCardMenu(cardEl, triggerBtn, menuEl, video.id, 'last');
      } else if (event.key === 'Escape' && activeCardMenu && activeCardMenu.menuEl === menuEl) {
        event.preventDefault();
        closeActiveCardMenu(true);
      }
    });

    menuEl.addEventListener('keydown', function (event) {
      var items = Array.prototype.slice.call(menuEl.querySelectorAll('[role="menuitem"]'));
      if (items.length === 0) {
        return;
      }
      var idx = items.indexOf(document.activeElement);
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        items[(idx + 1 + items.length) % items.length].focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        items[(idx - 1 + items.length) % items.length].focus();
      } else if (event.key === 'Home') {
        event.preventDefault();
        items[0].focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        items[items.length - 1].focus();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        closeActiveCardMenu(true);
      } else if (event.key === 'Tab') {
        closeActiveCardMenu(false);
      }
    });

    wrap.appendChild(triggerBtn);
    wrap.appendChild(menuEl);
    return wrap;
  }

  function truncateCommentText(text, maxCodePoints) {
    var str = String(text || '');
    if (typeof maxCodePoints !== 'number' || !isFinite(maxCodePoints) || maxCodePoints < 2) {
      return str;
    }
    var cps = Array.from(str);
    if (cps.length <= maxCodePoints) {
      return str;
    }
    var cutUtf16 = cps.slice(0, maxCodePoints - 1).join('').length;
    TIME_TOKEN_RE.lastIndex = 0;
    var match;
    while ((match = TIME_TOKEN_RE.exec(str)) !== null) {
      var start = match.index;
      var end = start + match[0].length;
      if (start < cutUtf16 && cutUtf16 < end) {
        cutUtf16 = start;
        break;
      }
      if (start >= cutUtf16) {
        break;
      }
    }
    var head = str.slice(0, cutUtf16).replace(/\s+$/, '');
    return head + '…';
  }

  function buildCommentParagraph(commentText, onTimeClick, maxCodePoints, className) {
    var p = document.createElement('p');
    p.className = className || 'comment-line';

    var renderedText = maxCodePoints ? truncateCommentText(commentText, maxCodePoints) : String(commentText || '');
    var lastIndex = 0;
    TIME_TOKEN_RE.lastIndex = 0;
    var match;
    while ((match = TIME_TOKEN_RE.exec(renderedText)) !== null) {
      if (match.index > lastIndex) {
        p.appendChild(document.createTextNode(renderedText.slice(lastIndex, match.index)));
      }
      var timeStr = match[0];
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'time-link';
      btn.textContent = timeStr;
      btn.addEventListener('click', (function (ts) {
        return function (event) {
          event.stopPropagation();
          onTimeClick(ts);
        };
      })(timeStr));
      p.appendChild(btn);
      lastIndex = match.index + timeStr.length;
    }

    if (lastIndex < renderedText.length) {
      p.appendChild(document.createTextNode(renderedText.slice(lastIndex)));
    }
    return p;
  }

  function formatMinuteBucketLabel(totalMinutes) {
    var padded = totalMinutes < 10 ? '0' + totalMinutes : String(totalMinutes);
    return padded + '분대';
  }

  function computeMinuteBuckets(comments) {
    var countsByMinute = {};
    var firstTimeByMinute = {};
    var previewByMinute = {};
    var previewIdByMinute = {};
    var seenCommentIds = new Set();

    (Array.isArray(comments) ? comments : []).forEach(function (comment, idx) {
      var cid = comment && comment.id ? String(comment.id) : ('idx:' + idx);
      if (seenCommentIds.has(cid)) {
        return;
      }
      var earliestSec = getEarliestCommentSecond(comment);
      if (earliestSec === null) {
        return;
      }
      seenCommentIds.add(cid);
      var minute = Math.floor(earliestSec / 60);
      countsByMinute[minute] = (countsByMinute[minute] || 0) + 1;
      if (!firstTimeByMinute[minute]) {
        firstTimeByMinute[minute] = formatSecondsToTime(earliestSec);
        previewByMinute[minute] = getCommentText(comment);
        previewIdByMinute[minute] = cid;
      }
    });

    return Object.keys(countsByMinute)
      .map(function (key) {
        var minute = parseInt(key, 10);
        return {
          minute: minute,
          count: countsByMinute[minute],
          sampleTime: firstTimeByMinute[minute],
          previewText: previewByMinute[minute],
          previewCommentId: previewIdByMinute[minute]
        };
      })
      .sort(function (a, b) {
        return a.minute - b.minute;
      });
  }

  function buildThumbnailUrl(videoId) {
    var id = typeof videoId === 'string' ? videoId.trim() : '';
    if (!THUMB_ID_RE.test(id)) {
      return null;
    }
    return 'https://i.ytimg.com/vi/' + encodeURIComponent(id) + '/hqdefault.jpg';
  }

  function attachThumbnailImage(container, videoId) {
    var url = buildThumbnailUrl(videoId);
    if (!url) {
      return;
    }
    var img = document.createElement('img');
    img.className = 'thumb-img';
    img.alt = '';
    img.loading = 'lazy';

    function handleLoad() {
      // YouTube hqdefault.jpg는 없는 영상 ID에도 120x90 대체 이미지를 반환하므로 자리표시로 처리
      if (img.naturalWidth > 120 && img.naturalHeight > 90) {
        container.classList.add('has-thumb-img');
      } else {
        handleError();
      }
    }

    function handleError() {
      container.classList.remove('has-thumb-img');
      if (img.parentNode === container) {
        container.removeChild(img);
      }
    }

    img.addEventListener('load', handleLoad);
    img.addEventListener('error', handleError);
    img.src = url;
    container.appendChild(img);

    if (img.complete && img.naturalWidth > 0) {
      handleLoad();
    }
  }

  function createThumbnailPlaceholder(durationText, options) {
    var opts = options || {};
    var box = document.createElement('div');
    box.className = 'thumb-placeholder';

    if (opts.videoId) {
      attachThumbnailImage(box, opts.videoId);
    }

    if (opts.slotLabel) {
      var slot = document.createElement('span');
      slot.className = 'thumb-slot-badge ' + (opts.slotLabel === 'A' ? 'slot-a' : 'slot-b');
      slot.textContent = opts.slotLabel;
      box.appendChild(slot);
    }

    if (opts.isPicked) {
      var pickedBadge = document.createElement('span');
      pickedBadge.className = 'thumb-picked-badge';
      pickedBadge.textContent = '내 픽';
      box.appendChild(pickedBadge);
    }

    var label = document.createElement('span');
    label.className = 'thumb-placeholder-text';
    label.textContent = '썸네일 자리표시';
    box.appendChild(label);

    var dur = document.createElement('span');
    dur.className = 'thumb-duration';
    dur.textContent = durationText;
    box.appendChild(dur);

    return box;
  }

  /* ==================== YouTube IFrame Player API ==================== */

  function setPlaybackNotice(msg) {
    if (msg) {
      els.detailPlaybackNotice.textContent = msg;
      els.detailPlaybackNotice.classList.remove('is-hidden');
    } else {
      els.detailPlaybackNotice.textContent = '';
      els.detailPlaybackNotice.classList.add('is-hidden');
    }
  }

  function destroyYouTubePlayer() {
    if (ytPlayer) {
      try {
        if (typeof ytPlayer.stopVideo === 'function') {
          ytPlayer.stopVideo();
        }
        if (typeof ytPlayer.destroy === 'function') {
          ytPlayer.destroy();
        }
      } catch (e) {
        // 무시
      }
      ytPlayer = null;
      ytPlayerVideoId = null;
    }
    clearElement(els.detailYtHost);
    els.detailYtHost.classList.add('is-hidden');
    els.detailPlayerPlaceholder.classList.remove('is-hidden');
  }

  function pauseYouTubePlayer() {
    uiState.pendingAutoStart = false;
    if (ytPlayer && typeof ytPlayer.pauseVideo === 'function') {
      try {
        ytPlayer.pauseVideo();
      } catch (e) {
        // 무시
      }
    }
  }

  function canAutoPlayNow() {
    return uiState.view === 'detail' &&
      !document.hidden &&
      isPlayerMoreThanHalfVisible;
  }

  function tryStartYouTubePlaybackIfAllowed() {
    if (!uiState.pendingAutoStart || !ytPlayer) {
      return;
    }
    if (!canAutoPlayNow()) {
      return;
    }
    uiState.pendingAutoStart = false;
    try {
      if (typeof ytPlayer.playVideo === 'function') {
        ytPlayer.playVideo();
      }
    } catch (e) {
      // 브라우저 정책 차단 시 수동 재생
    }
  }

  function handleYouTubePlayerEnded() {
    if (!uiState.autoPlayNext) {
      return;
    }
    if (!canAutoPlayNow()) {
      return;
    }
    var contextItems = getDetailContextEntries();
    var nextEntry = getNextDetailEntry(uiState.detailVideoId, contextItems);
    if (!nextEntry) {
      if (uiState.detailSource === 'bookmarks') {
        setPlaybackNotice('보관함의 마지막 영상이에요.');
      }
      return;
    }
    if (nextEntry.kind === 'missing') {
      setPlaybackNotice('다음 항목은 재생할 수 없는 영상이라 자동 재생을 멈췄어요. 보관함에서 직접 빼 주세요.');
      return;
    }
    openDetail(nextEntry.videoId, '00:00', {
      source: uiState.detailSource,
      keepMode: uiState.detailCommentMode,
      autoStart: true
    });
  }

  function loadYouTubeIframeApi(onReadyCallback) {
    if (window.YT && typeof window.YT.Player === 'function') {
      ytApiReady = true;
      onReadyCallback();
      return;
    }
    var prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function () {
      ytApiReady = true;
      if (typeof prevReady === 'function') {
        try { prevReady(); } catch (e) {}
      }
      onReadyCallback();
    };
    if (!ytApiLoading) {
      ytApiLoading = true;
      var tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      var firstScript = document.getElementsByTagName('script')[0];
      if (firstScript && firstScript.parentNode) {
        firstScript.parentNode.insertBefore(tag, firstScript);
      } else {
        document.head.appendChild(tag);
      }
    }
  }

  function mountYouTubePlayerForVideo(video, startSeconds) {
    var targetYtId = getYouTubeVideoId(video);
    if (!video || !targetYtId) {
      destroyYouTubePlayer();
      return;
    }

    els.detailPlayerPlaceholder.classList.add('is-hidden');
    els.detailYtHost.classList.remove('is-hidden');

    if (ytPlayer && ytPlayerVideoId === targetYtId && typeof ytPlayer.seekTo === 'function') {
      if (startSeconds > 0) {
        try { ytPlayer.seekTo(startSeconds, true); } catch (e) {}
      }
      tryStartYouTubePlaybackIfAllowed();
      return;
    }

    var createOrLoad = function () {
      if (uiState.view !== 'detail' || uiState.detailVideoId !== video.id) {
        return;
      }
      if (ytPlayer && typeof ytPlayer.loadVideoById === 'function' && typeof ytPlayer.cueVideoById === 'function') {
        ytPlayerVideoId = targetYtId;
        try {
          if (uiState.pendingAutoStart && canAutoPlayNow()) {
            uiState.pendingAutoStart = false;
            ytPlayer.loadVideoById({ videoId: targetYtId, startSeconds: startSeconds });
          } else {
            ytPlayer.cueVideoById({ videoId: targetYtId, startSeconds: startSeconds });
          }
        } catch (e) {
          // 무시
        }
        return;
      }

      clearElement(els.detailYtHost);
      var mountDiv = document.createElement('div');
      mountDiv.id = 'yt-player-instance';
      els.detailYtHost.appendChild(mountDiv);

      ytPlayerVideoId = targetYtId;
      try {
        ytPlayer = new window.YT.Player('yt-player-instance', {
          videoId: targetYtId,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 0,
            rel: 0,
            playsinline: 1,
            start: startSeconds > 0 ? startSeconds : 0
          },
          events: {
            onReady: function () {
              tryStartYouTubePlaybackIfAllowed();
            },
            onStateChange: function (event) {
              if (event && event.data === 0) {
                handleYouTubePlayerEnded();
              }
            },
            onError: function () {
              setPlaybackNotice('이 환경에서는 YouTube 임베드 재생이 제한됐어요. 아래 유튜브에서 보기 링크를 이용해 주세요.');
            }
          }
        });
      } catch (e) {
        setPlaybackNotice('YouTube 플레이어를 불러오지 못했어요.');
      }
    };

    loadYouTubeIframeApi(createOrLoad);
  }

  function setupPlayerVisibilityObserver() {
    if (typeof window.IntersectionObserver !== 'function') {
      isPlayerMoreThanHalfVisible = true;
      return;
    }
    if (playerVisibilityObserver) {
      playerVisibilityObserver.disconnect();
    }
    playerVisibilityObserver = new window.IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          var nowVisible = entry.isIntersecting && entry.intersectionRatio > 0.5;
          isPlayerMoreThanHalfVisible = nowVisible;
          if (!nowVisible) {
            pauseYouTubePlayer();
          } else {
            tryStartYouTubePlaybackIfAllowed();
          }
        });
      },
      { threshold: [0, 0.5, 0.501, 0.75, 1] }
    );
    playerVisibilityObserver.observe(els.detailPlayerStage);
  }

  /* ==================== 렌더링: 홈 ==================== */

  function renderHardModeSwitch() {
    var isOn = Boolean(uiState.hardMode);
    if (els.myChannelHardModeNote) {
      els.myChannelHardModeNote.classList.toggle('is-hidden', isOn);
    }
    if (!els.hardModeSwitch) {
      return;
    }
    els.hardModeSwitch.setAttribute('aria-checked', isOn ? 'true' : 'false');
    if (els.hardModeStateText) {
      els.hardModeStateText.textContent = isOn ? '켜짐' : '꺼짐';
    }
    if (els.hardModeDescFull) {
      els.hardModeDescFull.textContent = HARD_MODE_DESC;
    }
    if (els.hardModeDescShort) {
      els.hardModeDescShort.textContent = HARD_MODE_DESC_MOBILE;
    }
    if (els.hardModeDesc && !els.hardModeDescFull && !els.hardModeDescShort) {
      els.hardModeDesc.textContent = HARD_MODE_DESC;
    }
  }

  function applyTodayPickCollapseState() {
    var collapsed = getEffectiveTodayPickCollapsed();
    if (els.toggleTodayPickBtn) {
      els.toggleTodayPickBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      els.toggleTodayPickBtn.textContent = collapsed ? '펼치기' : '접기';
    }
    if (els.todayPickBody) {
      els.todayPickBody.hidden = collapsed;
      els.todayPickBody.classList.toggle('is-hidden', collapsed);
      if ('inert' in els.todayPickBody) {
        els.todayPickBody.inert = collapsed;
      }
    }
  }

  function renderTags() {
    clearElement(els.tagList);

    var visibleTags = Array.isArray(serverState.tags) ? serverState.tags : [];
    var activeTags = getActiveTagsCopy();
    var searchQuery = uiState.searchQuery;
    var noShorts = Boolean(uiState.noShorts);
    var hasSelectedTags = activeTags.length > 0;
    var showActiveBar = hasExplicitFilter(activeTags, searchQuery);

    if (els.feedSearchInput && document.activeElement !== els.feedSearchInput) {
      els.feedSearchInput.value = searchQuery;
    }
    syncSearchClearButtonVisibility();
    if (els.noShortsToggle) {
      els.noShortsToggle.classList.toggle('is-active', noShorts);
      els.noShortsToggle.setAttribute('aria-pressed', noShorts ? 'true' : 'false');
    }

    var hasTags = visibleTags.length > 0;
    els.tagList.classList.toggle('is-hidden', !hasTags);
    if (els.tagSection) {
      els.tagSection.classList.remove('is-hidden');
    }

    var activeKeySet = new Set(activeTags.map(normalizeTagKey));
    visibleTags.forEach(function (tag) {
      var isActive = activeKeySet.has(normalizeTagKey(tag));
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tag-btn' + (isActive ? ' is-active' : '');
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      btn.textContent = tag;
      btn.addEventListener('click', function () {
        toggleTagFilter(tag);
      });
      els.tagList.appendChild(btn);
    });

    if (els.activeTagChips) {
      clearElement(els.activeTagChips);
    }

    if (showActiveBar) {
      if (hasSelectedTags && !searchQuery && !noShorts) {
        els.activeTagLabel.textContent = '선택한 태그 · 하나라도 포함';
      } else if (hasSelectedTags) {
        els.activeTagLabel.textContent = '적용된 필터 · 태그는 하나라도 포함';
      } else {
        els.activeTagLabel.textContent = '적용된 필터';
      }

      if (els.activeTagChips) {
        if (searchQuery) {
          var qChip = document.createElement('span');
          qChip.className = 'active-tag-chip is-search-chip';

          var qText = document.createElement('span');
          qText.className = 'active-tag-chip-text';
          qText.textContent = '검색: ' + searchQuery;
          qChip.appendChild(qText);

          var qRemoveBtn = document.createElement('button');
          qRemoveBtn.type = 'button';
          qRemoveBtn.className = 'active-tag-remove-btn';
          qRemoveBtn.textContent = '×';
          qRemoveBtn.setAttribute('aria-label', '검색어 ' + searchQuery + ' 해제');
          qRemoveBtn.addEventListener('click', function () {
            clearSearchQuery();
          });
          qChip.appendChild(qRemoveBtn);
          els.activeTagChips.appendChild(qChip);
        }

        if (noShorts) {
          var nsChip = document.createElement('span');
          nsChip.className = 'active-tag-chip is-noshorts-chip';

          var nsText = document.createElement('span');
          nsText.className = 'active-tag-chip-text';
          nsText.textContent = '쇼츠 제외';
          nsChip.appendChild(nsText);

          var nsRemoveBtn = document.createElement('button');
          nsRemoveBtn.type = 'button';
          nsRemoveBtn.className = 'active-tag-remove-btn';
          nsRemoveBtn.textContent = '×';
          nsRemoveBtn.setAttribute('aria-label', '쇼츠 제외 해제');
          nsRemoveBtn.addEventListener('click', function () {
            toggleNoShortsFilter();
          });
          nsChip.appendChild(nsRemoveBtn);
          els.activeTagChips.appendChild(nsChip);
        }

        activeTags.forEach(function (tag) {
          var chip = document.createElement('span');
          chip.className = 'active-tag-chip';

          var textSpan = document.createElement('span');
          textSpan.className = 'active-tag-chip-text';
          textSpan.textContent = tag;
          chip.appendChild(textSpan);

          var removeBtn = document.createElement('button');
          removeBtn.type = 'button';
          removeBtn.className = 'active-tag-remove-btn';
          removeBtn.textContent = '×';
          removeBtn.setAttribute('aria-label', getTagDisplayName(tag) + ' 태그 해제');
          removeBtn.addEventListener('click', (function (t) {
            return function () {
              removeActiveTag(t);
            };
          })(tag));
          chip.appendChild(removeBtn);

          els.activeTagChips.appendChild(chip);
        });
      }
      els.activeTagBar.classList.remove('is-hidden');

      var headingParts = [];
      if (searchQuery) {
        headingParts.push('"' + searchQuery + '"');
      }
      if (hasSelectedTags) {
        headingParts.push(activeTags.length <= 3 ? activeTags.join(', ') : (activeTags.length + '개 태그'));
      }
      if (noShorts) {
        headingParts.push('쇼츠 제외');
      }
      els.feedHeading.textContent = '검색 결과 (' + headingParts.join(' · ') + ')';
    } else {
      els.activeTagLabel.textContent = '';
      els.activeTagBar.classList.add('is-hidden');
      els.feedHeading.textContent = '기묘튜브 영상';
    }
  }

  function renderTodayPair() {
    if (activeCardMenu && activeCardMenu.cardEl && activeCardMenu.cardEl.classList.contains('today-card')) {
      closeActiveCardMenu(false);
    }
    applyTodayPickCollapseState();
    clearElement(els.todayPairGrid);

    var picksState = serverState.picks;
    els.todayAnonNote.classList.toggle('is-hidden', isLoggedIn() || !picksState.pair);

    if (picksState.error && !picksState.pair) {
      var errBox = document.createElement('div');
      errBox.className = 'error-state';
      errBox.setAttribute('role', 'alert');

      var errText = document.createElement('p');
      errText.className = 'error-state-text';
      errText.textContent = picksState.error;
      errBox.appendChild(errText);

      var retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'secondary-btn';
      retryBtn.textContent = '다시 시도';
      retryBtn.addEventListener('click', function () {
        loadPicksToday();
      });
      errBox.appendChild(retryBtn);

      els.todayPairGrid.appendChild(errBox);
      return;
    }

    if (picksState.loading && !picksState.pair) {
      var loading = document.createElement('div');
      loading.className = 'empty-state';
      loading.textContent = '오늘의 픽을 불러오는 중이에요...';
      els.todayPairGrid.appendChild(loading);
      return;
    }

    var pairVideos = Array.isArray(picksState.pair) ? picksState.pair : [];
    if (pairVideos.length < 2) {
      var empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = '오늘의 픽 후보가 아직 준비되지 않았어요.';
      els.todayPairGrid.appendChild(empty);
      return;
    }

    var activePickedId = getActivePickedVideoId();
    var alreadyPickedToday = Boolean(activePickedId);

    pairVideos.forEach(function (video, index) {
      var slotLabel = index === 0 ? 'A' : 'B';
      var isPicked = activePickedId === video.id;

      var card = document.createElement('article');
      card.className = 'today-card ' + (index === 0 ? 'is-slot-a' : 'is-slot-b') + (isPicked ? ' is-picked' : '');
      card.setAttribute('data-today-video-id', video.id);

      var openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'today-card-link';
      openBtn.addEventListener('click', function () {
        openDetail(video.id, '00:00', { source: 'home' });
      });

      openBtn.appendChild(createThumbnailPlaceholder(video.duration, {
        videoId: video.id,
        slotLabel: slotLabel,
        isPicked: isPicked
      }));

      var title = document.createElement('h3');
      title.className = 'today-title';
      title.textContent = slotLabel + '. ' + video.title;
      title.title = slotLabel + '. ' + video.title;
      openBtn.appendChild(title);

      var ch = document.createElement('span');
      ch.className = 'today-channel';
      ch.textContent = video.channelName;
      ch.title = video.channelName;
      openBtn.appendChild(ch);

      card.appendChild(openBtn);

      var footer = document.createElement('div');
      footer.className = 'pick-footer';

      var counts = document.createElement('div');
      counts.className = 'pick-counts';

      var rawPickCount = picksState.picks && typeof picksState.picks[video.id] === 'number'
        ? picksState.picks[video.id]
        : 0;
      var gimyoPicks = document.createElement('span');
      gimyoPicks.className = 'gimyo-pick-count';
      gimyoPicks.textContent = '기묘튜브 픽 ' + rawPickCount.toLocaleString('ko-KR');
      counts.appendChild(gimyoPicks);

      footer.appendChild(counts);

      var actions = document.createElement('div');
      actions.className = 'pick-actions';

      var pickBtn = document.createElement('button');
      pickBtn.type = 'button';
      pickBtn.className = 'pick-btn' + (isPicked ? ' is-picked' : '');
      if (isPicked) {
        pickBtn.textContent = '내 픽';
      } else if (alreadyPickedToday) {
        pickBtn.textContent = '선택 완료';
      } else {
        pickBtn.textContent = '내 픽으로 선택';
      }
      pickBtn.disabled = alreadyPickedToday;
      pickBtn.setAttribute('data-pick-video-id', video.id);
      pickBtn.addEventListener('click', function () {
        selectTodayPick(video.id);
      });

      // [내 픽으로 선택(주)] + [▶ 바로 보기 아이콘] + [▶↗ 유튜브 아이콘] + [북마크 아이콘] + [⋯]
      var actionRow = document.createElement('div');
      actionRow.className = 'card-action-row';
      actionRow.appendChild(pickBtn);
      actionRow.appendChild(createCardWatchIconButton(video));
      actionRow.appendChild(createCardYouTubeIconLink(video));
      actionRow.appendChild(createBookmarkIconButton(video.id));
      actionRow.appendChild(createCardOverflowMenu(video, card, 'pick'));
      actions.appendChild(actionRow);

      footer.appendChild(actions);
      if (isAdminUser() && uiState.confirmAdminHideKey === 'pick:' + video.id) {
        footer.appendChild(createAdminHideConfirmBox(video.id, 'pick'));
      }
      card.appendChild(footer);
      card.appendChild(createPickCommentsFold(video));
      els.todayPairGrid.appendChild(card);
    });
  }

  // 유튜브 댓글 + 기묘튜브 댓글을 피드 카드와 같은 접힘 영역 하나로 묶는다(펼침 상태는 재렌더 후에도 유지).
  function createPickCommentsFold(video) {
    var ytComments = serverState.picks.youtube && Array.isArray(serverState.picks.youtube[video.id])
      ? serverState.picks.youtube[video.id]
      : [];
    var featured = Array.isArray(serverState.picks.featured[video.id])
      ? serverState.picks.featured[video.id]
      : [];
    var expanded = Boolean(uiState.pickCommentsOpen[video.id]);

    var section = document.createElement('div');
    section.className = 'card-comments-section';

    var panelId = 'pick-comments-' + String(video.id || '').replace(/[^A-Za-z0-9_-]/g, '_');

    var toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'card-comments-toggle' + (expanded ? ' is-expanded' : '');
    toggleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    toggleBtn.setAttribute('aria-controls', panelId);

    var countSpan = document.createElement('span');
    countSpan.className = 'card-comments-count';
    countSpan.textContent = '댓글 ' + (ytComments.length + featured.length) + '개';
    toggleBtn.appendChild(countSpan);

    var toggleRight = document.createElement('span');
    toggleRight.className = 'card-comments-toggle-right';
    var toggleLabel = document.createElement('span');
    toggleLabel.className = 'card-comments-toggle-label';
    toggleLabel.textContent = expanded ? '댓글 접기' : '댓글 더 보기';
    toggleRight.appendChild(toggleLabel);
    toggleRight.appendChild(createChevronSvgElement());
    toggleBtn.appendChild(toggleRight);

    var panel = document.createElement('div');
    panel.id = panelId;
    panel.className = 'card-comments-panel pick-comments-panel' + (expanded ? '' : ' is-hidden');
    panel.hidden = !expanded;
    var ytBox = createPickYouTubeCommentsBox(video);
    if (ytBox) {
      panel.appendChild(ytBox);
    }
    panel.appendChild(createPickCommentsBox(video));

    toggleBtn.addEventListener('click', function () {
      expanded = !expanded;
      uiState.pickCommentsOpen[video.id] = expanded;
      toggleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      toggleBtn.classList.toggle('is-expanded', expanded);
      toggleLabel.textContent = expanded ? '댓글 접기' : '댓글 더 보기';
      panel.hidden = !expanded;
      panel.classList.toggle('is-hidden', !expanded);
    });

    section.appendChild(toggleBtn);
    section.appendChild(panel);
    return section;
  }

  function createPickYouTubeCommentsBox(video) {
    var ytComments = serverState.picks.youtube && Array.isArray(serverState.picks.youtube[video.id])
      ? serverState.picks.youtube[video.id]
      : [];
    if (ytComments.length === 0) {
      return null;
    }

    var box = document.createElement('div');
    box.className = 'pick-yt-comments-box';
    box.setAttribute('data-pick-yt-comments-video-id', video.id);

    var head = document.createElement('div');
    head.className = 'pick-comments-head';

    var title = document.createElement('span');
    title.className = 'pick-yt-comments-title';
    title.textContent = 'YouTube 댓글';
    head.appendChild(title);
    box.appendChild(head);

    var listWrap = document.createElement('div');
    listWrap.className = 'pick-comments-list';
    ytComments.forEach(function (comment) {
      var p = buildCommentParagraph(
        getCommentText(comment),
        function (timeStr) {
          openDetail(video.id, timeStr, { source: 'home' });
        },
        COMMENT_LIMIT_CARD,
        'pick-yt-comment-line'
      );
      listWrap.appendChild(p);
    });
    box.appendChild(listWrap);
    return box;
  }

  function createPickCommentsBox(video) {
    var box = document.createElement('div');
    box.className = 'pick-comments-box';
    box.setAttribute('data-pick-comments-video-id', video.id);

    var head = document.createElement('div');
    head.className = 'pick-comments-head';

    var title = document.createElement('span');
    title.className = 'pick-comments-title';
    title.textContent = '기묘튜브 댓글';
    head.appendChild(title);

    box.appendChild(head);

    var listWrap = document.createElement('div');
    listWrap.className = 'pick-comments-list';

    var featuredComments = Array.isArray(serverState.picks.featured[video.id])
      ? serverState.picks.featured[video.id]
      : [];

    if (featuredComments.length === 0) {
      var empty = document.createElement('p');
      empty.className = 'pick-comment-empty';
      empty.textContent = '아직 댓글이 없어요';
      listWrap.appendChild(empty);
    } else {
      featuredComments.forEach(function (comment) {
        var item = document.createElement('div');
        item.className = 'pick-comment-item';
        item.setAttribute('data-pick-comment-id', comment.id);

        var textP = document.createElement('p');
        textP.className = 'pick-comment-text';
        textP.textContent = truncateCommentText(comment.text, COMMENT_LIMIT_CARD);
        item.appendChild(textP);

        var actRow = document.createElement('div');
        actRow.className = 'pick-comment-actions';

        var recDone = isLoggedIn() && Boolean(comment.iRecommended);
        var recBtn = document.createElement('button');
        recBtn.type = 'button';
        recBtn.className = 'recommend-btn';
        recBtn.setAttribute('aria-pressed', recDone ? 'true' : 'false');
        recBtn.setAttribute('data-recommend-comment-id', comment.id);
        recBtn.textContent = '추천 ' + (comment.recommendCount || 0).toLocaleString('ko-KR');
        recBtn.addEventListener('click', function () {
          recommendGimyoComment(video.id, comment);
        });
        actRow.appendChild(recBtn);

        var repDone = isLoggedIn() && Boolean(serverState.picks.reportedIds[comment.id]);
        var repBtn = document.createElement('button');
        repBtn.type = 'button';
        repBtn.className = 'report-btn';
        repBtn.setAttribute('aria-pressed', repDone ? 'true' : 'false');
        repBtn.setAttribute('aria-label', '댓글 신고');
        repBtn.setAttribute('title', '신고');
        repBtn.setAttribute('data-report-comment-id', comment.id);
        repBtn.appendChild(createReportIconSvgElement());
        var repLabel = document.createElement('span');
        repLabel.textContent = '신고';
        repBtn.appendChild(repLabel);
        repBtn.addEventListener('click', function () {
          reportGimyoComment(video.id, comment);
        });
        actRow.appendChild(repBtn);

        item.appendChild(actRow);
        listWrap.appendChild(item);
      });
    }
    box.appendChild(listWrap);

    if (!isLoggedIn()) {
      var lockRow = document.createElement('div');
      lockRow.className = 'pick-comment-locked';

      var lockMsg = document.createElement('span');
      lockMsg.textContent = '댓글 쓰기는 로그인이 필요해요';
      lockRow.appendChild(lockMsg);

      var goBtn = document.createElement('button');
      goBtn.type = 'button';
      goBtn.className = 'text-action-btn';
      goBtn.textContent = '내 정보로 가기';
      goBtn.addEventListener('click', function () {
        navigateToMypage('info');
      });
      lockRow.appendChild(goBtn);

      box.appendChild(lockRow);
    } else {
      var form = document.createElement('form');
      form.className = 'pick-comment-form';
      form.setAttribute('data-pick-comment-form', video.id);

      var input = document.createElement('input');
      input.type = 'text';
      input.className = 'pick-comment-input';
      input.placeholder = '댓글 쓰기 (최대 200자)';
      input.autocomplete = 'off';
      input.setAttribute('aria-label', '기묘튜브 댓글 쓰기');
      form.appendChild(input);

      var submitBtn = document.createElement('button');
      submitBtn.type = 'submit';
      submitBtn.className = 'pick-comment-submit';
      submitBtn.textContent = '등록';
      form.appendChild(submitBtn);

      form.addEventListener('submit', function (event) {
        event.preventDefault();
        submitGimyoComment(video.id, input.value, input, submitBtn);
      });
      box.appendChild(form);
    }

    var fbText = uiState.pickCommentFeedback[video.id];
    if (fbText) {
      var fb = document.createElement('p');
      fb.className = 'pick-comment-feedback';
      fb.setAttribute('role', 'status');
      fb.setAttribute('aria-live', 'polite');
      fb.textContent = fbText;
      box.appendChild(fb);
    }

    return box;
  }

  function createVideoCard(video) {
    var card = document.createElement('article');
    card.className = 'video-card';
    card.setAttribute('data-video-id', video.id);
    card.setAttribute('data-channel', video.channelName);

    var previewComments = Array.isArray(video.comments) ? video.comments.slice(0, 2) : [];

    // 1. 썸네일 (우하단 길이 칩 유지)
    var thumbWrap = document.createElement('div');
    thumbWrap.className = 'card-thumb-wrap';

    var thumbBtn = document.createElement('button');
    thumbBtn.type = 'button';
    thumbBtn.className = 'video-thumb-btn';
    thumbBtn.setAttribute('aria-label', video.title + ' 상세 열기');
    thumbBtn.addEventListener('click', function () {
      openDetail(video.id, '00:00', { source: 'home' });
    });
    thumbBtn.appendChild(createThumbnailPlaceholder(video.duration, { videoId: video.id }));
    thumbWrap.appendChild(thumbBtn);
    card.appendChild(thumbWrap);

    // 2. 제목 + 채널·길이
    var titleBtn = document.createElement('button');
    titleBtn.type = 'button';
    titleBtn.className = 'video-title-btn';
    titleBtn.addEventListener('click', function () {
      openDetail(video.id, '00:00', { source: 'home' });
    });

    var title = document.createElement('h3');
    title.className = 'video-card-title';
    title.textContent = video.title;
    title.title = video.title;
    titleBtn.appendChild(title);

    var meta = document.createElement('div');
    meta.className = 'video-card-meta';

    var channelLine = document.createElement('div');
    channelLine.className = 'video-card-channel-line';
    var chSpan = document.createElement('span');
    chSpan.className = 'video-card-channel';
    chSpan.textContent = video.channelName;
    chSpan.title = video.channelName;
    channelLine.appendChild(chSpan);
    meta.appendChild(channelLine);

    var statsLine = document.createElement('div');
    statsLine.className = 'video-card-stats-line';
    var statItems = [];
    if (video.duration) {
      var durSpan = document.createElement('span');
      durSpan.className = 'video-card-duration-meta';
      durSpan.textContent = video.duration;
      statItems.push(durSpan);
    }
    var viewText = formatViewCount(video.viewCount);
    if (viewText) {
      var viewSpan = document.createElement('span');
      viewSpan.className = 'video-card-views';
      viewSpan.textContent = viewText;
      statItems.push(viewSpan);
    }
    var relDate = formatRelativePublishedDate(video.publishedAt);
    if (relDate) {
      var dateSpan = document.createElement('span');
      dateSpan.className = 'video-card-date';
      dateSpan.textContent = relDate.text;
      dateSpan.title = relDate.title;
      statItems.push(dateSpan);
    }
    statItems.forEach(function (el, idx) {
      if (idx > 0) {
        var dot = document.createElement('span');
        dot.className = 'video-card-meta-dot';
        dot.setAttribute('aria-hidden', 'true');
        dot.textContent = '·';
        statsLine.appendChild(dot);
      }
      statsLine.appendChild(el);
    });
    meta.appendChild(statsLine);
    titleBtn.appendChild(meta);
    card.appendChild(titleBtn);

    // 3. 태그 칩 (서버 표준 태그 최대 3개, 0개여도 한 줄 높이 확보)
    var displayTags = getVideoDisplayTags(video);
    var miniTags = document.createElement('div');
    miniTags.className = 'mini-tags';
    if (displayTags.length === 0) {
      miniTags.setAttribute('aria-hidden', 'true');
    } else {
      displayTags.forEach(function (t) {
        var isActiveTag = isTagInList(t, uiState.activeTags);
        var tagBtn = document.createElement('button');
        tagBtn.type = 'button';
        tagBtn.className = 'mini-tag mini-tag-btn' + (isActiveTag ? ' is-active' : '');
        tagBtn.setAttribute('aria-pressed', isActiveTag ? 'true' : 'false');
        tagBtn.textContent = t;
        tagBtn.addEventListener('click', function () {
          toggleTagFilter(t);
        });
        miniTags.appendChild(tagBtn);
      });
    }
    card.appendChild(miniTags);

    // 4. 버튼 줄: ▶ 바로 보기 (주 버튼) + ▶↗ 유튜브 아이콘 + 북마크 아이콘 + ⋯ 메뉴
    var actionRow = document.createElement('div');
    actionRow.className = 'card-action-row';
    actionRow.appendChild(createCardWatchPrimaryButton(video));
    actionRow.appendChild(createCardYouTubeIconLink(video));
    actionRow.appendChild(createBookmarkIconButton(video.id));
    actionRow.appendChild(createCardOverflowMenu(video, card));
    card.appendChild(actionRow);

    if (isAdminUser() && uiState.confirmAdminHideKey === 'home:' + video.id) {
      card.appendChild(createAdminHideConfirmBox(video.id, 'home'));
    }

    // 5. 맨 아래 관련 댓글 N개 접힘 토글 (댓글 0개면 표시 안 함, 기본 접힘)
    if (previewComments.length > 0) {
      var commentsSection = document.createElement('div');
      commentsSection.className = 'card-comments-section';

      var panelId = 'card-comments-' + String(video.id || '').replace(/[^A-Za-z0-9_-]/g, '_');

      var toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'card-comments-toggle';
      toggleBtn.setAttribute('aria-expanded', 'false');
      toggleBtn.setAttribute('aria-controls', panelId);

      var countSpan = document.createElement('span');
      countSpan.className = 'card-comments-count';
      countSpan.textContent = '관련 댓글 ' + previewComments.length + '개';
      toggleBtn.appendChild(countSpan);

      var toggleRight = document.createElement('span');
      toggleRight.className = 'card-comments-toggle-right';
      var toggleLabel = document.createElement('span');
      toggleLabel.className = 'card-comments-toggle-label';
      toggleLabel.textContent = '댓글 더 보기';
      toggleRight.appendChild(toggleLabel);
      toggleRight.appendChild(createChevronSvgElement());
      toggleBtn.appendChild(toggleRight);

      var panel = document.createElement('div');
      panel.id = panelId;
      panel.className = 'card-comments-panel is-hidden';
      panel.hidden = true;

      if (video.noTimestampNote) {
        var noTs = document.createElement('p');
        noTs.className = 'no-timestamp-note';
        noTs.textContent = '시각이 있는 댓글이 없어요';
        panel.appendChild(noTs);
      }

      previewComments.forEach(function (comment) {
        var p = buildCommentParagraph(getCommentText(comment), function (timeStr) {
          openDetail(video.id, timeStr, { source: 'home' });
        }, COMMENT_LIMIT_CARD);
        panel.appendChild(p);
      });

      var expanded = false;
      toggleBtn.addEventListener('click', function () {
        expanded = !expanded;
        toggleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        toggleBtn.classList.toggle('is-expanded', expanded);
        toggleLabel.textContent = expanded ? '댓글 접기' : '댓글 더 보기';
        panel.hidden = !expanded;
        panel.classList.toggle('is-hidden', !expanded);
      });

      commentsSection.appendChild(toggleBtn);
      commentsSection.appendChild(panel);
      card.appendChild(commentsSection);
    } else {
      // 댓글 0개 카드도 같은 줄 카드와 접힘 높이를 맞추기 위해 빈 하단 영역 높이만 확보(토글 없음)
      var emptyCommentsSpacer = document.createElement('div');
      emptyCommentsSpacer.className = 'card-comments-section card-comments-placeholder';
      emptyCommentsSpacer.setAttribute('aria-hidden', 'true');
      card.appendChild(emptyCommentsSpacer);
    }

    return card;
  }

  function formatFetchedAtKst(isoStr) {
    if (!isoStr || typeof isoStr !== 'string') {
      return '';
    }
    var ms = Date.parse(isoStr);
    if (!isFinite(ms)) {
      return '';
    }
    var kst = new Date(ms + 9 * 60 * 60 * 1000);
    var pad = function (n) { return n < 10 ? '0' + n : String(n); };
    return pad(kst.getUTCMonth() + 1) + '/' + pad(kst.getUTCDate()) + ' ' +
      pad(kst.getUTCHours()) + ':' + pad(kst.getUTCMinutes());
  }

  function renderFeedStatusNotice() {
    clearElement(els.feedStatusNotice);
    els.feedStatusNotice.classList.remove('is-stale');

    var isEmptyCollecting = serverState.feedCollecting && serverState.feedVideos.length === 0;
    if (isEmptyCollecting) {
      els.feedStatusNotice.classList.add('is-hidden');
      return;
    }

    if (serverState.feedNotice) {
      var noticeText = document.createElement('span');
      noticeText.className = 'feed-status-notice-text';
      noticeText.textContent = serverState.feedNotice;
      els.feedStatusNotice.appendChild(noticeText);
      els.feedStatusNotice.classList.remove('is-hidden');
      return;
    }

    if (serverState.feedCollecting) {
      var collectingText = document.createElement('span');
      collectingText.className = 'feed-status-notice-text';
      collectingText.textContent = '새 영상을 불러오는 중이에요. 잠시 뒤 자동으로 새로고침돼요.';
      els.feedStatusNotice.appendChild(collectingText);
      els.feedStatusNotice.classList.remove('is-hidden');
      return;
    }

    if (serverState.feedStale) {
      els.feedStatusNotice.classList.add('is-stale');
      var fetchedLabel = formatFetchedAtKst(serverState.feedFetchedAt);
      var staleText = document.createElement('span');
      staleText.className = 'feed-status-notice-text';
      if (uiState.staleRetryFailed) {
        staleText.textContent = fetchedLabel
          ? ('다시 시도했지만 아직 불러오지 못했어요. (' + fetchedLabel + ' 기준 저장 목록)')
          : '다시 시도했지만 아직 불러오지 못했어요.';
      } else {
        staleText.textContent = fetchedLabel
          ? ('최신 영상을 불러오지 못해 ' + fetchedLabel + ' 기준 저장 목록을 보여 드려요.')
          : '최신 영상을 불러오지 못해 저장된 목록을 보여 드려요.';
      }
      els.feedStatusNotice.appendChild(staleText);

      var retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'feed-status-retry-btn';
      retryBtn.textContent = '다시 시도';
      retryBtn.addEventListener('click', function () {
        loadFeed({ fromStaleRetry: true });
      });
      els.feedStatusNotice.appendChild(retryBtn);

      els.feedStatusNotice.classList.remove('is-hidden');
      return;
    }

    els.feedStatusNotice.classList.add('is-hidden');
  }

  function renderFeedPaginationFooter() {
    if (!els.feedLoadMoreStatus) {
      return;
    }
    clearElement(els.feedLoadMoreStatus);
    els.feedLoadMoreStatus.classList.remove('is-error');

    if (serverState.feedError || serverState.feedLoading) {
      els.feedLoadMoreStatus.classList.add('is-hidden');
      return;
    }
    if (serverState.feedCollecting && serverState.feedVideos.length === 0) {
      els.feedLoadMoreStatus.classList.add('is-hidden');
      return;
    }

    if (feedPagerState.loadingMore) {
      var loadingText = document.createElement('p');
      loadingText.className = 'feed-load-more-text';
      loadingText.textContent = '더 불러오는 중이에요...';
      els.feedLoadMoreStatus.appendChild(loadingText);
      els.feedLoadMoreStatus.classList.remove('is-hidden');
      return;
    }

    if (feedPagerState.loadMoreError) {
      els.feedLoadMoreStatus.classList.add('is-error');
      var errText = document.createElement('p');
      errText.className = 'feed-load-more-text';
      errText.textContent = feedPagerState.loadMoreError;
      els.feedLoadMoreStatus.appendChild(errText);

      var retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'secondary-btn';
      retryBtn.textContent = '다시 시도';
      retryBtn.addEventListener('click', function () {
        loadMoreFeed({ retry: true });
      });
      els.feedLoadMoreStatus.appendChild(retryBtn);
      els.feedLoadMoreStatus.classList.remove('is-hidden');
      return;
    }

    if (feedPagerState.hasMore) {
      if (typeof window.IntersectionObserver !== 'function') {
        var manualMoreBtn = document.createElement('button');
        manualMoreBtn.type = 'button';
        manualMoreBtn.className = 'secondary-btn';
        manualMoreBtn.textContent = '더 보기';
        manualMoreBtn.addEventListener('click', function () {
          loadMoreFeed();
        });
        els.feedLoadMoreStatus.appendChild(manualMoreBtn);
        els.feedLoadMoreStatus.classList.remove('is-hidden');
      } else {
        els.feedLoadMoreStatus.classList.add('is-hidden');
      }
      return;
    }

    if (serverState.feedVideos.length > 0 && !serverState.feedCollecting) {
      var endText = document.createElement('p');
      endText.className = 'feed-load-more-text';
      endText.textContent = '여기까지예요.';
      els.feedLoadMoreStatus.appendChild(endText);
      els.feedLoadMoreStatus.classList.remove('is-hidden');
      return;
    }

    els.feedLoadMoreStatus.classList.add('is-hidden');
  }

  function renderHome() {
    closeActiveCardMenu(false);
    renderHardModeSwitch();
    renderTags();
    renderTodayPair();
    renderFeedStatusNotice();

    var isEmptyCollecting = serverState.feedCollecting && serverState.feedVideos.length === 0;

    clearElement(els.homeVideoList);

    if (serverState.feedError) {
      var errBox = document.createElement('div');
      errBox.className = 'error-state';
      errBox.setAttribute('role', 'alert');

      var errText = document.createElement('p');
      errText.className = 'error-state-text';
      errText.textContent = serverState.feedError;
      errBox.appendChild(errText);

      var retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'secondary-btn';
      retryBtn.textContent = '다시 시도';
      retryBtn.addEventListener('click', function () {
        loadConfigAndMe();
        loadFeed();
        loadPicksToday();
      });
      errBox.appendChild(retryBtn);

      els.homeVideoList.appendChild(errBox);
      renderFeedPaginationFooter();
      syncFeedSentinelObservation();
      return;
    }

    if (isEmptyCollecting) {
      var collectingBox = document.createElement('div');
      collectingBox.className = 'empty-state';
      collectingBox.setAttribute('role', 'status');
      collectingBox.setAttribute('aria-live', 'polite');
      collectingBox.textContent = serverState.feedNotice || DEFAULT_COLLECTING_NOTICE;
      els.homeVideoList.appendChild(collectingBox);
      renderFeedPaginationFooter();
      syncFeedSentinelObservation();
      return;
    }

    if (serverState.feedLoading && serverState.feedVideos.length === 0) {
      var loading = document.createElement('div');
      loading.className = 'empty-state';
      loading.textContent = '영상을 불러오는 중이에요...';
      els.homeVideoList.appendChild(loading);
      renderFeedPaginationFooter();
      syncFeedSentinelObservation();
      return;
    }

    var videos = getVisibleFeedVideos();

    if (videos.length === 0 && !feedPagerState.hasMore && !feedPagerState.loadingMore) {
      var empty = document.createElement('div');
      empty.className = 'empty-state';
      if (hasActiveFeedFilters(uiState.activeTags, uiState.searchQuery, uiState.noShorts)) {
        var filterDescParts = [];
        if (uiState.searchQuery) {
          filterDescParts.push('검색어 "' + uiState.searchQuery + '"');
        }
        if (uiState.activeTags.length > 0) {
          filterDescParts.push('선택한 태그(' + uiState.activeTags.join(', ') + ')');
        }
        if (uiState.noShorts) {
          filterDescParts.push('쇼츠 제외');
        }
        var emptyMsg = document.createElement('p');
        emptyMsg.className = 'empty-state-text';
        emptyMsg.textContent = filterDescParts.join(' · ') + ' 조건에 맞는 기묘튜브 영상이 없어요.';
        empty.appendChild(emptyMsg);

        var clearEmptyBtn = document.createElement('button');
        clearEmptyBtn.type = 'button';
        clearEmptyBtn.className = 'secondary-btn empty-clear-tags-btn';
        clearEmptyBtn.textContent = '필터 해제';
        clearEmptyBtn.addEventListener('click', function () {
          clearAllFeedFilters();
        });
        empty.appendChild(clearEmptyBtn);
      } else {
        empty.textContent = '표시할 영상이 없습니다. 내 페이지 > 내 채널 관리에서 내 채널을 확인해 주세요.';
      }
      els.homeVideoList.appendChild(empty);
      renderFeedPaginationFooter();
      syncFeedSentinelObservation();
      return;
    }

    videos.forEach(function (video) {
      els.homeVideoList.appendChild(createVideoCard(video));
    });
    renderFeedPaginationFooter();
    syncFeedSentinelObservation();
  }

  /* ==================== 렌더링: 상세 ==================== */

  function getDetailContextEntries() {
    if (uiState.detailSource === 'bookmarks' && isLoggedIn()) {
      return getVisibleBookmarkEntries();
    }
    return getVisibleFeedVideos().map(function (v) {
      return {
        kind: 'video',
        videoId: v.id,
        video: v
      };
    });
  }

  function getNextDetailEntry(currentVideoId, entries) {
    if (entries.length === 0) {
      return null;
    }
    var idx = -1;
    for (var i = 0; i < entries.length; i += 1) {
      if (entries[i].videoId === currentVideoId) {
        idx = i;
        break;
      }
    }

    if (uiState.detailSource === 'bookmarks') {
      if (idx === -1 || idx + 1 >= entries.length) {
        return null;
      }
      return entries[idx + 1];
    }

    if (entries.length <= 1) {
      return null;
    }
    if (idx === -1) {
      return entries[0];
    }
    return entries[(idx + 1) % entries.length];
  }

  function updateDetailSelectedTime(video, timeStr, seekPlayer) {
    uiState.detailTime = timeStr || '00:00';
    if (video) {
      els.detailYouTubeLink.href = buildYouTubeUrl(video, uiState.detailTime);
      if (seekPlayer && getYouTubeVideoId(video) && ytPlayer && typeof ytPlayer.seekTo === 'function') {
        try {
          ytPlayer.seekTo(parseTimeToSeconds(uiState.detailTime), true);
        } catch (e) {
          // 무시
        }
      }
    }
  }

  function renderDetailSidebar(entries, currentVideoId) {
    var listLabel = (uiState.detailSource === 'bookmarks' && isLoggedIn()) ? '내 보관함 목록' : '영상 목록';
    els.sidebarHeading.textContent = listLabel + ' (' + entries.length + '개)';
    els.toggleSidebarBtn.setAttribute('aria-expanded', uiState.detailSidebarCollapsed ? 'false' : 'true');
    els.toggleSidebarBtn.textContent = uiState.detailSidebarCollapsed ? '펼치기' : '접기';
    els.detailSidebarList.classList.toggle('is-hidden', uiState.detailSidebarCollapsed);

    clearElement(els.detailSidebarList);
    if (entries.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = '표시할 영상 목록이 없습니다.';
      els.detailSidebarList.appendChild(empty);
      return;
    }

    entries.forEach(function (entry) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sidebar-item' +
        (entry.videoId === currentVideoId ? ' is-current' : '') +
        (entry.kind === 'missing' ? ' is-missing' : '');
      btn.setAttribute('data-sidebar-video-id', entry.videoId);
      btn.addEventListener('click', function () {
        openDetail(entry.videoId, '00:00', {
          source: uiState.detailSource,
          keepMode: uiState.detailCommentMode
        });
      });

      var top = document.createElement('div');
      top.className = 'sidebar-item-top';

      var thumb = document.createElement('div');
      thumb.className = 'sidebar-thumb';
      if (entry.kind === 'video') {
        attachThumbnailImage(thumb, entry.video.id);
        var thumbDur = document.createElement('span');
        thumbDur.className = 'mini-thumb-duration';
        thumbDur.textContent = entry.video.duration;
        thumb.appendChild(thumbDur);
      } else {
        thumb.textContent = '없음';
      }
      top.appendChild(thumb);

      var body = document.createElement('div');
      body.className = 'sidebar-item-body';

      var title = document.createElement('p');
      title.className = 'sidebar-item-title';
      title.textContent = entry.kind === 'video' ? entry.video.title : '재생할 수 없는 영상';
      body.appendChild(title);

      if (entry.kind === 'video') {
        var metaLine = document.createElement('p');
        metaLine.className = 'sidebar-item-meta';
        var chSpan = document.createElement('span');
        chSpan.className = 'sidebar-item-channel';
        chSpan.textContent = entry.video.channelName;
        metaLine.appendChild(chSpan);
        if (entry.video.duration) {
          var sepSpan = document.createElement('span');
          sepSpan.setAttribute('aria-hidden', 'true');
          sepSpan.textContent = '·';
          metaLine.appendChild(sepSpan);
          var durSpan = document.createElement('span');
          durSpan.className = 'sidebar-item-duration';
          durSpan.textContent = entry.video.duration;
          metaLine.appendChild(durSpan);
        }
        body.appendChild(metaLine);
      } else {
        var missingNote = document.createElement('p');
        missingNote.className = 'sidebar-item-meta';
        missingNote.textContent = '재생할 수 없는 영상이에요';
        body.appendChild(missingNote);
      }

      top.appendChild(body);
      btn.appendChild(top);

      if (entry.kind === 'video') {
        var sidebarTags = getVideoDisplayTags(entry.video).slice(0, 2);
        if (sidebarTags.length > 0) {
          var tagsWrap = document.createElement('div');
          tagsWrap.className = 'sidebar-item-tags';
          sidebarTags.forEach(function (tagText) {
            var tagChip = document.createElement('span');
            tagChip.className = 'sidebar-item-tag';
            tagChip.textContent = tagText;
            tagsWrap.appendChild(tagChip);
          });
          btn.appendChild(tagsWrap);
        }
      }

      els.detailSidebarList.appendChild(btn);
    });
  }

  function renderDetailTimeline(video, buckets) {
    clearElement(els.detailTimelineBars);
    if (els.detailTimelineTicks) {
      clearElement(els.detailTimelineTicks);
    }
    clearElement(els.detailBucketsGrid);
    els.detailTimelineEnd.textContent = video.duration ? ('총 ' + video.duration) : '';

    var totalMinutes = Math.floor((video.durationSec || 0) / 60);
    var maxBucketMinute = buckets.reduce(function (acc, b) {
      return b.minute > acc ? b.minute : acc;
    }, 0);
    var slotCount = Math.max(totalMinutes + 1, maxBucketMinute + 1, 10);

    var bucketMap = {};
    var maxCount = 1;
    buckets.forEach(function (b) {
      bucketMap[b.minute] = b;
      if (b.count > maxCount) {
        maxCount = b.count;
      }
    });

    for (var m = 0; m < slotCount; m += 1) {
      var bInfo = bucketMap[m];
      var count = bInfo ? bInfo.count : 0;

      var slotBtn = document.createElement('button');
      slotBtn.type = 'button';
      slotBtn.className = 'timeline-bar-slot' +
        (count >= 2 ? ' has-many' : (count === 1 ? ' has-mentions' : ''));
      slotBtn.setAttribute('aria-label', formatMinuteBucketLabel(m) + ' 댓글 ' + count + '개 언급');

      var fill = document.createElement('span');
      fill.className = 'timeline-bar-fill';
      var pct = count === 0 ? 8 : Math.max(24, Math.round((count / maxCount) * 100));
      fill.style.height = pct + '%';
      slotBtn.appendChild(fill);

      if (bInfo) {
        slotBtn.addEventListener('click', (function (ts) {
          return function () {
            updateDetailSelectedTime(video, ts, true);
          };
        })(bInfo.sampleTime));
      } else {
        slotBtn.disabled = true;
      }

      els.detailTimelineBars.appendChild(slotBtn);
    }

    if (els.detailTimelineTicks) {
      var tickStep = Math.max(1, Math.ceil(slotCount / 6));
      for (var tm = 0; tm < slotCount; tm += tickStep) {
        var tick = document.createElement('span');
        tick.className = 'timeline-tick-label';
        var pctLeft = ((tm + 0.5) / slotCount) * 100;
        if (tm === 0) {
          tick.classList.add('is-start');
          tick.style.left = '0%';
        } else if (pctLeft > 92) {
          tick.classList.add('is-end');
          tick.style.left = '100%';
        } else {
          tick.style.left = pctLeft.toFixed(2) + '%';
        }
        tick.textContent = tm + '분';
        els.detailTimelineTicks.appendChild(tick);
      }
    }

    if (buckets.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = '시각이 언급된 댓글이 없습니다.';
      els.detailBucketsGrid.appendChild(empty);
      return;
    }

    buckets.forEach(function (bucket) {
      var card = document.createElement('div');
      card.className = 'bucket-card';

      var head = document.createElement('div');
      head.className = 'bucket-card-head';

      var countText = document.createElement('span');
      countText.className = 'bucket-count-text';
      countText.textContent = formatMinuteBucketLabel(bucket.minute) + ' 댓글 ' + bucket.count + '개 언급';
      head.appendChild(countText);

      var jumpBtn = document.createElement('button');
      jumpBtn.type = 'button';
      jumpBtn.className = 'jump-from-btn';
      jumpBtn.textContent = '여기부터 보기';
      jumpBtn.addEventListener('click', function () {
        updateDetailSelectedTime(video, bucket.sampleTime, true);
      });
      head.appendChild(jumpBtn);

      card.appendChild(head);

      if (bucket.previewText) {
        var preview = buildCommentParagraph(
          bucket.previewText,
          function (timeStr) {
            updateDetailSelectedTime(video, timeStr, true);
          },
          COMMENT_LIMIT_BUCKET,
          'bucket-preview'
        );
        if (bucket.previewCommentId) {
          preview.setAttribute('data-bucket-comment-id', bucket.previewCommentId);
        }
        card.appendChild(preview);
      }

      els.detailBucketsGrid.appendChild(card);
    });
  }

  function renderDetail() {
    var videoId = uiState.detailVideoId;
    var cached = videoId ? serverState.detailCache[videoId] : null;
    var knownVideo = cached ? cached.video : findKnownVideoById(videoId);
    var bookmarkEntry = uiState.detailSource === 'bookmarks' ? findBookmarkEntryById(videoId) : null;

    var isMissingBookmark = Boolean(
      bookmarkEntry && !bookmarkEntry.video && !knownVideo
    ) || Boolean(
      !knownVideo &&
      !serverState.detailLoading &&
      uiState.detailSource === 'bookmarks' &&
      isBookmarked(videoId)
    );

    var isNotFoundError = serverState.detailErrorCode === 'not_found';

    if (isNotFoundError) {
      destroyYouTubePlayer();
      els.detailLayout.classList.add('is-hidden');
      els.detailErrorBox.classList.remove('is-hidden');
      els.detailErrorMessage.textContent = '이 영상을 더 이상 볼 수 없어요';
      els.detailRetryBtn.classList.add('is-hidden');
      els.detailYouTubeLink.classList.add('is-hidden');
      els.detailNextBtn.classList.add('is-hidden');
      els.detailNextBtn.onclick = null;
      return;
    }

    if (!knownVideo && serverState.detailError && !isMissingBookmark) {
      destroyYouTubePlayer();
      els.detailLayout.classList.add('is-hidden');
      els.detailErrorBox.classList.remove('is-hidden');
      els.detailErrorMessage.textContent = serverState.detailError;
      els.detailRetryBtn.classList.remove('is-hidden');
      els.detailYouTubeLink.classList.add('is-hidden');
      els.detailNextBtn.classList.add('is-hidden');
      els.detailNextBtn.onclick = null;
      return;
    }

    els.detailErrorBox.classList.add('is-hidden');
    els.detailLayout.classList.remove('is-hidden');

    var contextEntries = getDetailContextEntries();
    renderDetailSidebar(contextEntries, videoId);

    var saved = isBookmarked(videoId);
    els.detailBookmarkBtn.setAttribute('aria-pressed', saved ? 'true' : 'false');
    els.detailBookmarkLabel.textContent = saved ? '보관함에서 빼기' : '보관함에 담기';

    els.autoplayNextToggle.checked = uiState.autoPlayNext;

    var nextEntry = getNextDetailEntry(videoId, contextEntries);
    if (uiState.detailSource === 'bookmarks' && isLoggedIn()) {
      els.detailNextBtn.classList.remove('is-hidden');
      if (nextEntry) {
        els.detailNextBtn.disabled = false;
        els.detailNextBtn.textContent = '다음 영상';
        els.detailNextBtn.onclick = function () {
          openDetail(nextEntry.videoId, '00:00', {
            source: 'bookmarks',
            keepMode: uiState.detailCommentMode
          });
        };
      } else {
        els.detailNextBtn.disabled = true;
        els.detailNextBtn.textContent = '마지막 영상';
        els.detailNextBtn.onclick = null;
      }
    } else if (nextEntry) {
      els.detailNextBtn.classList.remove('is-hidden');
      els.detailNextBtn.disabled = false;
      els.detailNextBtn.textContent = '다음 영상';
      els.detailNextBtn.onclick = function () {
        openDetail(nextEntry.videoId, '00:00', {
          source: 'home',
          keepMode: uiState.detailCommentMode
        });
      };
    } else {
      els.detailNextBtn.classList.add('is-hidden');
      els.detailNextBtn.onclick = null;
    }

    if (isMissingBookmark) {
      destroyYouTubePlayer();
      els.detailPlaceholderLabel.textContent = '재생할 수 없는 영상';
      setPlaybackNotice('재생할 수 없는 영상이에요. 내 보관함에서 직접 빼 주세요.');
      els.detailYouTubeLink.classList.add('is-hidden');
      els.detailTitle.textContent = '재생할 수 없는 영상';
      els.detailChannel.textContent = '영상 ID: ' + videoId;
      els.detailDuration.textContent = '';
      clearElement(els.detailTags);
      els.detailCommentsSection.classList.add('is-hidden');
      return;
    }

    if (!knownVideo) {
      destroyYouTubePlayer();
      els.detailPlaceholderLabel.textContent = '영상 정보를 불러오는 중이에요...';
      setPlaybackNotice('');
      els.detailYouTubeLink.classList.add('is-hidden');
      els.detailTitle.textContent = '불러오는 중...';
      els.detailChannel.textContent = '';
      els.detailDuration.textContent = '';
      clearElement(els.detailTags);
      els.detailCommentsSection.classList.add('is-hidden');
      return;
    }

    var video = knownVideo;
    els.detailYouTubeLink.classList.remove('is-hidden');
    els.detailCommentsSection.classList.remove('is-hidden');
    els.detailPlaceholderLabel.textContent = '영상 재생 영역 자리표시';
    setPlaybackNotice(serverState.detailError ? serverState.detailError : '');

    updateDetailSelectedTime(video, uiState.detailTime, false);

    if (getYouTubeVideoId(video)) {
      mountYouTubePlayerForVideo(video, parseTimeToSeconds(uiState.detailTime));
    } else {
      destroyYouTubePlayer();
    }

    els.detailTitle.textContent = video.title;
    els.detailChannel.textContent = video.channelName;
    els.detailDuration.textContent = '길이 ' + video.duration;

    clearElement(els.detailTags);
    getVideoDisplayTags(video).forEach(function (t) {
      var span = document.createElement('span');
      span.className = 'mini-tag';
      span.textContent = t;
      els.detailTags.appendChild(span);
    });

    var comments = Array.isArray(cached ? cached.comments : video.comments)
      ? (cached ? cached.comments : video.comments)
      : [];
    var isBucketsMode = uiState.detailCommentMode === 'buckets';
    els.modeLinksBtn.classList.toggle('is-active', !isBucketsMode);
    els.modeLinksBtn.setAttribute('aria-pressed', !isBucketsMode ? 'true' : 'false');
    els.modeBucketsBtn.classList.toggle('is-active', isBucketsMode);
    els.modeBucketsBtn.setAttribute('aria-pressed', isBucketsMode ? 'true' : 'false');

    if (isBucketsMode) {
      var buckets = computeMinuteBuckets(comments);
      renderDetailTimeline(video, buckets);
      els.detailTimelinePanel.classList.remove('is-hidden');
    } else {
      els.detailTimelinePanel.classList.add('is-hidden');
    }

    var timedItems = [];
    var untimedComments = [];
    comments.forEach(function (comment, idx) {
      var earliestSec = getEarliestCommentSecond(comment);
      if (earliestSec !== null) {
        timedItems.push({ comment: comment, earliestSec: earliestSec, origIdx: idx });
      } else {
        untimedComments.push(comment);
      }
    });
    timedItems.sort(function (a, b) {
      if (a.earliestSec !== b.earliestSec) {
        return a.earliestSec - b.earliestSec;
      }
      return a.origIdx - b.origIdx;
    });

    var isLoadingComments = !cached && serverState.detailLoading && comments.length === 0;
    els.commentsListHeading.textContent = '시간이 적힌 댓글 ' + timedItems.length + '개 (전체 ' + comments.length + '개)';
    els.toggleCommentsBtn.setAttribute('aria-expanded', uiState.detailCommentsCollapsed ? 'false' : 'true');
    els.toggleCommentsBtn.textContent = uiState.detailCommentsCollapsed ? '펼치기' : '접기';
    var showNoTimestampNote = !uiState.detailCommentsCollapsed && !isLoadingComments && comments.length > 0 && timedItems.length === 0;
    els.detailNoTimestampNote.classList.toggle('is-hidden', !showNoTimestampNote);
    els.detailCommentsBody.classList.toggle('is-hidden', uiState.detailCommentsCollapsed);

    clearElement(els.detailCommentsBody);
    if (isLoadingComments) {
      var loadingNote = document.createElement('p');
      loadingNote.className = 'no-timestamp-note';
      loadingNote.textContent = '댓글을 불러오는 중이에요...';
      els.detailCommentsBody.appendChild(loadingNote);
    } else if (comments.length === 0) {
      var emptyNote = document.createElement('p');
      emptyNote.className = 'no-timestamp-note';
      emptyNote.textContent = '표시할 댓글이 없어요.';
      els.detailCommentsBody.appendChild(emptyNote);
    } else {
      if (timedItems.length > 0) {
        var timedList = document.createElement('div');
        timedList.className = 'detail-timed-list';
        var currentLimit = uiState.detailCommentsLimitByVideo[video.id] || 10;
        var visibleTimed = timedItems.slice(0, currentLimit);

        visibleTimed.forEach(function (item) {
          var row = document.createElement('div');
          row.className = 'detail-comment-row';
          row.setAttribute('data-earliest-sec', String(item.earliestSec));

          var chipTime = formatChipTime(item.earliestSec);
          var chipBtn = document.createElement('button');
          chipBtn.type = 'button';
          chipBtn.className = 'comment-time-chip';
          chipBtn.setAttribute('aria-label', chipTime + ' 시각으로 이동');
          chipBtn.addEventListener('click', (function (ts) {
            return function () {
              updateDetailSelectedTime(video, ts, true);
            };
          })(chipTime));

          var chipPill = document.createElement('span');
          chipPill.className = 'comment-time-chip-pill';
          chipPill.textContent = chipTime;
          chipBtn.appendChild(chipPill);
          row.appendChild(chipBtn);

          var p = buildCommentParagraph(
            getCommentText(item.comment),
            function (timeStr) {
              updateDetailSelectedTime(video, timeStr, true);
            },
            COMMENT_LIMIT_DETAIL,
            'detail-comment-text'
          );
          row.appendChild(p);
          timedList.appendChild(row);
        });

        els.detailCommentsBody.appendChild(timedList);

        if (timedItems.length > currentLimit) {
          var remainingCount = timedItems.length - currentLimit;
          var moreBtn = document.createElement('button');
          moreBtn.type = 'button';
          moreBtn.className = 'detail-comments-more-btn';
          moreBtn.textContent = '더 보기 (' + remainingCount + '개 남음)';
          moreBtn.setAttribute('aria-label', '시간이 적힌 댓글 더 보기 (' + remainingCount + '개 남음)');
          moreBtn.addEventListener('click', (function (vid, nextLimit) {
            return function () {
              uiState.detailCommentsLimitByVideo[vid] = nextLimit;
              renderDetail();
            };
          })(video.id, currentLimit + 10));
          els.detailCommentsBody.appendChild(moreBtn);
        }
      }

      if (untimedComments.length > 0) {
        var untimedGroup = document.createElement('div');
        untimedGroup.className = 'detail-untimed-group';

        var untimedOpen = Boolean(uiState.detailUntimedOpenByVideo[video.id]);
        var untimedToggle = document.createElement('button');
        untimedToggle.type = 'button';
        untimedToggle.className = 'detail-untimed-toggle';
        untimedToggle.setAttribute('aria-expanded', untimedOpen ? 'true' : 'false');
        untimedToggle.setAttribute('aria-controls', 'detail-untimed-comments-panel');
        untimedToggle.textContent = untimedOpen
          ? ('시간 없는 댓글 ' + untimedComments.length + '개 접기')
          : ('시간 없는 댓글 ' + untimedComments.length + '개 보기');
        untimedToggle.addEventListener('click', (function (vid) {
          return function () {
            uiState.detailUntimedOpenByVideo[vid] = !uiState.detailUntimedOpenByVideo[vid];
            renderDetail();
          };
        })(video.id));
        untimedGroup.appendChild(untimedToggle);

        var untimedPanel = document.createElement('div');
        untimedPanel.id = 'detail-untimed-comments-panel';
        untimedPanel.className = 'detail-untimed-panel';
        untimedPanel.hidden = !untimedOpen;
        untimedComments.forEach(function (comment) {
          var row = document.createElement('div');
          row.className = 'detail-comment-row is-untimed';
          var p = buildCommentParagraph(
            getCommentText(comment),
            function (timeStr) {
              updateDetailSelectedTime(video, timeStr, true);
            },
            COMMENT_LIMIT_DETAIL,
            'detail-comment-text'
          );
          row.appendChild(p);
          untimedPanel.appendChild(row);
        });
        untimedGroup.appendChild(untimedPanel);
        els.detailCommentsBody.appendChild(untimedGroup);
      }
    }
  }

  /* ==================== 렌더링: 내 페이지 ==================== */

  // 이 링크는 편의일 뿐이며 운영자 접근 통제는 서버 가드가 맡는다.
  function syncAdminManageLink() {
    if (!els.authLoggedInActions) {
      return;
    }
    var existing = document.getElementById('admin-manage-link');
    if (isAdminUser()) {
      if (!existing) {
        var link = document.createElement('a');
        link.id = 'admin-manage-link';
        link.href = '/admin.html';
        link.className = 'accent-btn admin-home-link';
        link.textContent = '운영자 관리';
        els.authLoggedInActions.appendChild(link);
      }
    } else if (existing && existing.parentNode) {
      existing.parentNode.removeChild(existing);
    }
  }

  function renderInfoTab() {
    var logged = isLoggedIn();
    els.infoLoggedOutView.classList.toggle('is-hidden', logged);
    els.infoLoggedInView.classList.toggle('is-hidden', !logged);
    syncAdminManageLink();

    if (logged) {
      els.authUserEmail.textContent = serverState.user && serverState.user.email
        ? serverState.user.email
        : '';
      var isDevOnly = Boolean(serverState.config && !serverState.config.googleClientId && serverState.config.devLogin);
      els.authModeBadge.classList.toggle('is-hidden', !isDevOnly);
      return;
    }

    var cfg = serverState.config;
    if (!cfg) {
      els.googleSigninSection.classList.add('is-hidden');
      els.devLoginSection.classList.add('is-hidden');
      els.authUnconfiguredSection.classList.add('is-hidden');
      if (serverState.configError) {
        setAuthNotice(serverState.configError, true);
      } else {
        setAuthNotice('서버 설정을 불러오는 중이에요.', false);
      }
      return;
    }

    if (els.authNotice.textContent === '서버 설정을 불러오는 중이에요.') {
      setAuthNotice('', false);
    }

    if (cfg.googleClientId) {
      els.googleSigninSection.classList.remove('is-hidden');
      els.devLoginSection.classList.add('is-hidden');
      els.authUnconfiguredSection.classList.add('is-hidden');
      mountGoogleSignInButton(cfg.googleClientId);
    } else if (cfg.devLogin) {
      els.googleSigninSection.classList.add('is-hidden');
      els.devLoginSection.classList.remove('is-hidden');
      els.authUnconfiguredSection.classList.add('is-hidden');
    } else {
      els.googleSigninSection.classList.add('is-hidden');
      els.devLoginSection.classList.add('is-hidden');
      els.authUnconfiguredSection.classList.remove('is-hidden');
    }
  }

  function renderBookmarksTab() {
    var logged = isLoggedIn();
    els.bookmarksLockedView.classList.toggle('is-hidden', logged);
    els.bookmarksUnlockedView.classList.toggle('is-hidden', !logged);
    if (!logged) {
      return;
    }

    clearElement(els.bookmarksList);

    if (serverState.myStateError) {
      els.bookmarksHeading.textContent = '내 보관함';
      els.playBookmarksStartBtn.disabled = true;
      var errBox = document.createElement('div');
      errBox.className = 'error-state';
      errBox.setAttribute('role', 'alert');
      var errText = document.createElement('p');
      errText.className = 'error-state-text';
      errText.textContent = serverState.myStateError;
      errBox.appendChild(errText);
      var retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'secondary-btn';
      retryBtn.textContent = '다시 시도';
      retryBtn.addEventListener('click', function () {
        loadMyState();
      });
      errBox.appendChild(retryBtn);
      els.bookmarksList.appendChild(errBox);
      return;
    }

    var entries = getVisibleBookmarkEntries();
    els.bookmarksHeading.textContent = '내 보관함 (' + entries.length + '개)';
    els.playBookmarksStartBtn.disabled = entries.length === 0;

    if (serverState.myStateLoading && entries.length === 0) {
      var loading = document.createElement('div');
      loading.className = 'empty-state';
      loading.textContent = '보관함을 불러오는 중이에요...';
      els.bookmarksList.appendChild(loading);
      return;
    }

    if (entries.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = '보관함에 담은 영상이 없어요. 영상 카드나 상세 화면에서 담아 보세요.';
      els.bookmarksList.appendChild(empty);
      return;
    }

    entries.forEach(function (entry, index) {
      var row = document.createElement('article');
      row.className = 'bookmark-row' + (entry.kind === 'missing' ? ' is-missing' : '');
      row.setAttribute('data-bookmark-row-id', entry.videoId);

      var mainBtn = document.createElement('button');
      mainBtn.type = 'button';
      mainBtn.className = 'bookmark-row-main';
      mainBtn.addEventListener('click', function () {
        openDetail(entry.videoId, '00:00', { source: 'bookmarks' });
      });

      var thumb = document.createElement('div');
      thumb.className = 'bookmark-thumb';
      if (entry.kind === 'video') {
        attachThumbnailImage(thumb, entry.video.id);
        var bmDur = document.createElement('span');
        bmDur.className = 'mini-thumb-duration';
        bmDur.textContent = entry.video.duration;
        thumb.appendChild(bmDur);
      } else {
        thumb.textContent = '재생 불가';
      }
      mainBtn.appendChild(thumb);

      var info = document.createElement('div');
      info.className = 'bookmark-info';

      var title = document.createElement('h4');
      title.className = 'bookmark-title';
      title.textContent = entry.kind === 'video' ? entry.video.title : '재생할 수 없는 영상';
      info.appendChild(title);

      var meta = document.createElement('div');
      meta.className = 'bookmark-meta';

      var sub = document.createElement('span');
      if (entry.kind === 'video') {
        sub.textContent = entry.video.channelName + ' · 길이 ' + entry.video.duration;
      } else {
        sub.textContent = '재생할 수 없는 영상 (' + entry.videoId + ')';
      }
      meta.appendChild(sub);

      info.appendChild(meta);
      mainBtn.appendChild(info);
      row.appendChild(mainBtn);

      var controls = document.createElement('div');
      controls.className = 'bookmark-row-controls';

      var upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'order-btn';
      upBtn.textContent = '위로';
      upBtn.disabled = index === 0;
      upBtn.addEventListener('click', function () {
        moveVisibleBookmark(entry.videoId, -1);
      });
      controls.appendChild(upBtn);

      var downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'order-btn';
      downBtn.textContent = '아래로';
      downBtn.disabled = index === entries.length - 1;
      downBtn.addEventListener('click', function () {
        moveVisibleBookmark(entry.videoId, 1);
      });
      controls.appendChild(downBtn);

      var removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'item-action-btn';
      removeBtn.textContent = '빼기';
      removeBtn.addEventListener('click', function () {
        removeBookmarkById(entry.videoId);
      });
      controls.appendChild(removeBtn);

      row.appendChild(controls);
      els.bookmarksList.appendChild(row);
    });
  }

  function renderChannelsTab() {
    var logged = isLoggedIn();
    els.channelsLockedView.classList.toggle('is-hidden', logged);
    els.channelsUnlockedView.classList.toggle('is-hidden', !logged);
    if (!logged) {
      return;
    }

    if (els.myChannelHardModeNote) {
      els.myChannelHardModeNote.classList.toggle('is-hidden', Boolean(uiState.hardMode));
    }

    if (serverState.myStateError) {
      setChannelFeedback(serverState.myStateError, true);
    }

    var myChannels = serverState.myState.myChannels;
    var blockedChannels = serverState.myState.blockedChannels;

    clearElement(els.myChannelsList);
    if (myChannels.length === 0) {
      var emptyMy = document.createElement('li');
      emptyMy.className = 'empty-state';
      emptyMy.textContent = '내 채널이 비어 있습니다. 위 입력창에서 채널을 추가해 보세요.';
      els.myChannelsList.appendChild(emptyMy);
    } else {
      myChannels.forEach(function (entry) {
        var li = document.createElement('li');
        li.className = 'channel-item';
        li.setAttribute('data-channel-key', entry.key);

        var infoWrap = document.createElement('div');
        infoWrap.className = 'channel-item-info';

        var span = document.createElement('span');
        span.className = 'channel-name';
        span.textContent = entry.name;
        infoWrap.appendChild(span);

        li.appendChild(infoWrap);

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'item-action-btn';
        btn.textContent = '빼기';
        btn.addEventListener('click', function () {
          removeMyChannel(entry);
        });
        li.appendChild(btn);

        els.myChannelsList.appendChild(li);
      });
    }

    clearElement(els.blockedChannelsList);
    if (blockedChannels.length === 0) {
      var emptyBlocked = document.createElement('li');
      emptyBlocked.className = 'empty-state';
      emptyBlocked.textContent = '차단한 채널이 없습니다.';
      els.blockedChannelsList.appendChild(emptyBlocked);
    } else {
      blockedChannels.forEach(function (entry) {
        var li = document.createElement('li');
        li.className = 'channel-item';
        li.setAttribute('data-blocked-key', entry.key);

        var infoWrap = document.createElement('div');
        infoWrap.className = 'channel-item-info';

        var span = document.createElement('span');
        span.className = 'channel-name';
        span.textContent = entry.name;
        infoWrap.appendChild(span);

        li.appendChild(infoWrap);

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'item-action-btn';
        btn.textContent = '해제';
        btn.addEventListener('click', function () {
          unblockChannel(entry);
        });
        li.appendChild(btn);

        els.blockedChannelsList.appendChild(li);
      });
    }

    if (els.hiddenVideosList) {
      var hiddenVideos = Array.isArray(serverState.myState.hiddenVideos)
        ? serverState.myState.hiddenVideos
        : [];
      clearElement(els.hiddenVideosList);
      if (hiddenVideos.length === 0) {
        var emptyHiddenVideos = document.createElement('li');
        emptyHiddenVideos.className = 'empty-state';
        emptyHiddenVideos.textContent = '숨긴 영상이 없어요.';
        els.hiddenVideosList.appendChild(emptyHiddenVideos);
      } else {
        hiddenVideos.forEach(function (entry) {
          var li = document.createElement('li');
          li.className = 'channel-item';
          li.setAttribute('data-hidden-video-id', entry.videoId);

          var infoWrap = document.createElement('div');
          infoWrap.className = 'channel-item-info hidden-video-item-info';

          var titleSpan = document.createElement('span');
          titleSpan.className = 'channel-name';
          titleSpan.textContent = entry.title ? entry.title : '삭제된 영상';
          infoWrap.appendChild(titleSpan);

          if (entry.channelName) {
            var chMeta = document.createElement('span');
            chMeta.className = 'hidden-video-channel-meta';
            chMeta.textContent = entry.channelName;
            infoWrap.appendChild(chMeta);
          }

          li.appendChild(infoWrap);

          var unhideBtn = document.createElement('button');
          unhideBtn.type = 'button';
          unhideBtn.className = 'item-action-btn';
          unhideBtn.textContent = '다시 보기';
          unhideBtn.addEventListener('click', function () {
            unhideVideoForMe(entry);
          });
          li.appendChild(unhideBtn);

          els.hiddenVideosList.appendChild(li);
        });
      }
    }
  }

  function renderMypage() {
    els.mypageTabButtons.forEach(function (btn) {
      var tab = btn.getAttribute('data-mypage-tab');
      var active = tab === uiState.mypageTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
      btn.tabIndex = active ? 0 : -1;
    });

    els.panelInfo.classList.toggle('is-hidden', uiState.mypageTab !== 'info');
    els.panelBookmarks.classList.toggle('is-hidden', uiState.mypageTab !== 'bookmarks');
    els.panelChannels.classList.toggle('is-hidden', uiState.mypageTab !== 'channels');

    if (uiState.mypageTab === 'info') {
      renderInfoTab();
    } else if (uiState.mypageTab === 'bookmarks') {
      renderBookmarksTab();
    } else if (uiState.mypageTab === 'channels') {
      renderChannelsTab();
    }
  }

  function updateViewVisibility() {
    closeActiveCardMenu(false);
    var leavingDetail = uiState.view !== 'detail';
    if (leavingDetail) {
      destroyYouTubePlayer();
      uiState.pendingAutoStart = false;
    }

    els.viewHome.classList.toggle('is-hidden', uiState.view !== 'home');
    els.viewDetail.classList.toggle('is-hidden', uiState.view !== 'detail');
    els.viewMypage.classList.toggle('is-hidden', uiState.view !== 'mypage');
    els.openMypageBtn.classList.toggle('is-active', uiState.view === 'mypage');
    syncFeedPolling();
    syncFeedSentinelObservation();
    scheduleScrollTopUpdate();
    maybePromptGoogleOneTap();
  }

  function syncHeaderAuthButton() {
    if (!els.openMypageBtn) {
      return;
    }
    var loggedIn = isLoggedIn();
    els.openMypageBtn.classList.toggle('is-logged-out', !loggedIn);
    els.openMypageBtn.setAttribute('aria-label', loggedIn ? '내 페이지' : '로그인');
    els.openMypageBtn.title = loggedIn ? '내 페이지' : '로그인';
    if (els.openMypageLabel) {
      els.openMypageLabel.classList.toggle('is-hidden', loggedIn);
      els.openMypageLabel.textContent = '로그인';
    }
  }

  function renderAll() {
    updateViewVisibility();
    syncHeaderAuthButton();
    syncAdminManageLink();
    if (uiState.view === 'home') {
      renderHome();
    } else if (uiState.view === 'detail') {
      renderDetail();
    } else if (uiState.view === 'mypage') {
      renderMypage();
    }
  }

  /* ==================== 라우팅 / 내비게이션 ==================== */

  var suppressedHashCount = 0;

  function setHashSilently(hashStr, replace) {
    try {
      if (window.location.hash !== hashStr) {
        if (window.history && typeof window.history.pushState === 'function') {
          if (replace && typeof window.history.replaceState === 'function') {
            window.history.replaceState(null, '', hashStr);
          } else {
            window.history.pushState(null, '', hashStr);
          }
        } else {
          suppressedHashCount += 1;
          window.location.hash = hashStr;
        }
      }
    } catch (e) {
      try {
        if (window.location.hash !== hashStr) {
          suppressedHashCount += 1;
          window.location.hash = hashStr;
        }
      } catch (e2) {
        // 무시
      }
    }
  }

  function navigateToHome() {
    uiState.view = 'home';
    setHashSilently('#home');
    renderAll();
    window.scrollTo(0, 0);
  }

  function navigateToMypage(tabName, options) {
    var opts = options || {};
    var tab = MYPAGE_TABS.indexOf(tabName) !== -1 ? tabName : 'info';
    uiState.view = 'mypage';
    uiState.mypageTab = tab;
    if (tab === 'channels') {
      els.resetConfirmBox.classList.add('is-hidden');
    }
    if (tab === 'info') {
      els.withdrawConfirmBox.classList.add('is-hidden');
    }
    if (!opts.skipHash) {
      setHashSilently('#mypage/' + tab, Boolean(opts.replaceHash));
    }
    renderAll();
    if (opts.focusTab) {
      var targetBtn = document.getElementById('tab-mypage-' + tab);
      if (targetBtn) {
        targetBtn.focus();
      }
    }
    if (!opts.keepScroll) {
      window.scrollTo(0, 0);
    }
  }

  function openDetail(videoId, timeStr, options) {
    var opts = options || {};
    if (!videoId) {
      navigateToHome();
      return;
    }
    var source = opts.source || uiState.detailSource || 'home';
    uiState.detailSource = source;
    uiState.detailVideoId = videoId;
    uiState.detailTime = timeStr || '00:00';
    uiState.detailCommentMode = opts.keepMode || 'links';
    uiState.detailCommentsCollapsed = uiState.detailCommentMode === 'buckets';
    uiState.pendingAutoStart = Boolean(opts.autoStart);
    uiState.view = 'detail';
    serverState.detailError = null;
    serverState.detailErrorCode = null;
    if (!opts.skipHash) {
      setHashSilently('#detail/' + encodeURIComponent(videoId));
    }
    renderAll();

    // 보관함에서 재생 불가(video:null) 항목을 연 경우 불필요한 404 호출 생략
    var bmEntry = source === 'bookmarks' ? findBookmarkEntryById(videoId) : null;
    if (!(bmEntry && !bmEntry.video)) {
      loadVideoDetail(videoId);
    }
    window.scrollTo(0, 0);
  }

  function applyHash() {
    var hash = window.location.hash || '#home';
    if (hash === '#channels') {
      navigateToMypage('channels', { replaceHash: true });
      return;
    }
    if (hash === '#mypage' || hash === '#mypage/') {
      navigateToMypage('info', { replaceHash: true });
      return;
    }
    if (hash.indexOf('#mypage/') === 0) {
      var tab = hash.slice('#mypage/'.length);
      if (MYPAGE_TABS.indexOf(tab) !== -1) {
        navigateToMypage(tab, { skipHash: true });
      } else {
        navigateToMypage('info', { replaceHash: true });
      }
      return;
    }
    if (hash.indexOf('#detail/') === 0) {
      var id = '';
      try {
        id = decodeURIComponent(hash.slice('#detail/'.length));
      } catch (e) {
        id = '';
      }
      if (id) {
        openDetail(id, uiState.detailVideoId === id ? uiState.detailTime : '00:00', {
          source: uiState.detailSource || 'home',
          keepMode: uiState.detailCommentMode,
          skipHash: true
        });
        return;
      }
      uiState.view = 'home';
      renderAll();
      return;
    }
    uiState.view = 'home';
    renderAll();
  }

  /* ==================== 이벤트 연결 ==================== */

  els.brandHomeBtn.addEventListener('click', function () {
    navigateToHome();
  });

  els.openMypageBtn.addEventListener('click', function () {
    setChannelFeedback('', false);
    setAuthNotice('', false);
    setAuthLoggedInNotice('', false);
    navigateToMypage('info');
  });

  if (els.hardModeSwitch) {
    els.hardModeSwitch.addEventListener('click', function () {
      uiState.hardMode = !uiState.hardMode;
      writeHardModeStorage(uiState.hardMode);
      renderHardModeSwitch();
      loadPicksToday();

      if (!uiState.hardMode && uiState.activeTags.length > 0) {
        loadConfigAndMe({
          onConfigLoaded: function (nextTags) {
            if (!uiState.hardMode && uiState.activeTags.length > 0) {
              var kept = [];
              var removed = [];
              uiState.activeTags.forEach(function (t) {
                if (isTagInList(t, nextTags)) {
                  kept.push(t);
                } else {
                  removed.push(t);
                }
              });
              if (removed.length > 0) {
                uiState.activeTags = kept;
                syncTodayPickAutoCollapse();
                showInfoToast('하드 모드 (공포·괴담 포함)를 꺼서 쓸 수 없는 태그(' + removed.join(', ') + ')를 해제했어요.');
              }
            }
            if (uiState.view === 'home') {
              renderTags();
            }
            loadFeed();
          }
        });
      } else {
        loadConfigAndMe();
        loadFeed();
      }
    });
  }

  if (els.toggleTodayPickBtn) {
    els.toggleTodayPickBtn.addEventListener('click', function () {
      if (hasExplicitFilter(uiState.activeTags, uiState.searchQuery)) {
        var currentCollapsed = getEffectiveTodayPickCollapsed();
        uiState.todayPickFilterOverride = currentCollapsed ? 'expanded' : 'collapsed';
      } else {
        uiState.todayPickCollapsed = !uiState.todayPickCollapsed;
        writeTodayPickCollapsedStorage(uiState.todayPickCollapsed);
      }
      applyTodayPickCollapseState();
    });
  }

  if (els.feedSearchForm) {
    els.feedSearchForm.addEventListener('submit', function (event) {
      event.preventDefault();
      applySearchQuery(els.feedSearchInput ? els.feedSearchInput.value : '');
    });
  }

  if (els.feedSearchInput) {
    els.feedSearchInput.addEventListener('input', function () {
      syncSearchClearButtonVisibility();
    });
  }

  if (els.feedSearchClearBtn) {
    els.feedSearchClearBtn.addEventListener('click', function () {
      clearSearchQuery();
      if (els.feedSearchInput) {
        els.feedSearchInput.focus();
      }
    });
  }

  if (els.noShortsToggle) {
    els.noShortsToggle.addEventListener('click', function () {
      toggleNoShortsFilter();
    });
  }

  els.clearTagBtn.addEventListener('click', function () {
    clearAllFeedFilters();
  });

  els.detailBackBtn.addEventListener('click', function () {
    if (uiState.detailSource === 'bookmarks') {
      navigateToMypage('bookmarks');
    } else {
      navigateToHome();
    }
  });

  els.detailRetryBtn.addEventListener('click', function () {
    if (uiState.detailVideoId) {
      loadVideoDetail(uiState.detailVideoId);
    }
  });

  els.detailBookmarkBtn.addEventListener('click', function () {
    if (uiState.detailVideoId) {
      toggleBookmark(uiState.detailVideoId);
    }
  });

  els.autoplayNextToggle.addEventListener('change', function () {
    uiState.autoPlayNext = Boolean(els.autoplayNextToggle.checked);
  });

  els.toggleSidebarBtn.addEventListener('click', function () {
    uiState.detailSidebarCollapsed = !uiState.detailSidebarCollapsed;
    renderDetail();
  });

  els.toggleCommentsBtn.addEventListener('click', function () {
    uiState.detailCommentsCollapsed = !uiState.detailCommentsCollapsed;
    renderDetail();
  });

  els.modeLinksBtn.addEventListener('click', function () {
    uiState.detailCommentMode = 'links';
    uiState.detailCommentsCollapsed = false;
    renderDetail();
  });

  els.modeBucketsBtn.addEventListener('click', function () {
    uiState.detailCommentMode = 'buckets';
    uiState.detailCommentsCollapsed = true;
    renderDetail();
  });

  els.mypageBackBtn.addEventListener('click', function () {
    navigateToHome();
  });

  els.mypageTabButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var tab = btn.getAttribute('data-mypage-tab');
      navigateToMypage(tab, { keepScroll: true });
    });
  });

  els.mypageTablist.addEventListener('keydown', function (event) {
    var currentIdx = MYPAGE_TABS.indexOf(uiState.mypageTab);
    if (currentIdx === -1) {
      return;
    }
    var nextIdx = null;
    if (event.key === 'ArrowRight') {
      nextIdx = (currentIdx + 1) % MYPAGE_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIdx = (currentIdx - 1 + MYPAGE_TABS.length) % MYPAGE_TABS.length;
    } else if (event.key === 'Home') {
      nextIdx = 0;
    } else if (event.key === 'End') {
      nextIdx = MYPAGE_TABS.length - 1;
    }
    if (nextIdx !== null) {
      event.preventDefault();
      navigateToMypage(MYPAGE_TABS[nextIdx], { focusTab: true, keepScroll: true });
    }
  });

  // 모바일 가로 스와이프
  var swipeStartX = 0;
  var swipeStartY = 0;
  var swipeTracking = false;

  els.mypagePanels.addEventListener('touchstart', function (event) {
    if (!event.touches || event.touches.length !== 1) {
      swipeTracking = false;
      return;
    }
    var targetTag = event.target && event.target.tagName ? event.target.tagName.toUpperCase() : '';
    if (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT') {
      swipeTracking = false;
      return;
    }
    swipeStartX = event.touches[0].clientX;
    swipeStartY = event.touches[0].clientY;
    swipeTracking = true;
  }, { passive: true });

  els.mypagePanels.addEventListener('touchend', function (event) {
    if (!swipeTracking || !event.changedTouches || event.changedTouches.length !== 1) {
      swipeTracking = false;
      return;
    }
    swipeTracking = false;
    var dx = event.changedTouches[0].clientX - swipeStartX;
    var dy = event.changedTouches[0].clientY - swipeStartY;
    if (Math.abs(dx) < 50 || Math.abs(dx) <= Math.abs(dy) * 1.5) {
      return;
    }
    var idx = MYPAGE_TABS.indexOf(uiState.mypageTab);
    if (idx === -1) {
      return;
    }
    if (dx < 0 && idx + 1 < MYPAGE_TABS.length) {
      navigateToMypage(MYPAGE_TABS[idx + 1], { keepScroll: true });
    } else if (dx > 0 && idx - 1 >= 0) {
      navigateToMypage(MYPAGE_TABS[idx - 1], { keepScroll: true });
    }
  }, { passive: true });

  // 내 정보: 시험용 이메일 로그인 / 로그아웃 / 탈퇴
  els.devLoginForm.addEventListener('submit', handleDevLoginSubmit);
  els.logoutBtn.addEventListener('click', handleLogout);
  els.withdrawBtn.addEventListener('click', function () {
    els.withdrawConfirmBox.classList.toggle('is-hidden');
  });
  els.withdrawConfirmYes.addEventListener('click', handleWithdrawAccount);
  els.withdrawConfirmNo.addEventListener('click', function () {
    els.withdrawConfirmBox.classList.add('is-hidden');
  });

  // 잠금 화면에서 '내 정보로 가기'
  els.bookmarksGoInfoBtn.addEventListener('click', function () {
    navigateToMypage('info');
  });

  els.channelsGoInfoBtn.addEventListener('click', function () {
    navigateToMypage('info');
  });

  // 내 보관함: 처음부터 재생
  els.playBookmarksStartBtn.addEventListener('click', function () {
    if (!isLoggedIn()) {
      showLoginToast('로그인이 필요해요');
      return;
    }
    var entries = getVisibleBookmarkEntries();
    if (entries.length === 0) {
      return;
    }
    openDetail(entries[0].videoId, '00:00', {
      source: 'bookmarks',
      autoStart: entries[0].kind === 'video'
    });
  });

  // 내 채널 관리
  els.addMyChannelForm.addEventListener('submit', function (event) {
    event.preventDefault();
    addMyChannel(els.myChannelInput.value);
    els.myChannelInput.value = '';
  });

  els.addBlockedChannelForm.addEventListener('submit', function (event) {
    event.preventDefault();
    blockChannel(els.blockedChannelInput.value, false);
    els.blockedChannelInput.value = '';
  });

  els.resetStateBtn.addEventListener('click', function () {
    els.resetConfirmBox.classList.toggle('is-hidden');
  });

  els.resetConfirmYes.addEventListener('click', function () {
    resetChannelsOnly();
  });

  els.resetConfirmNo.addEventListener('click', function () {
    els.resetConfirmBox.classList.add('is-hidden');
  });

  els.hideToastUndo.addEventListener('click', function () {
    undoLastHiddenChannel();
  });

  if (els.hideToastLogin) {
    els.hideToastLogin.addEventListener('click', function () {
      dismissToast();
      setAuthNotice('', false);
      navigateToMypage('info');
    });
  }

  document.addEventListener('click', function (event) {
    if (!activeCardMenu) {
      return;
    }
    if (
      activeCardMenu.menuEl.contains(event.target) ||
      activeCardMenu.triggerBtn.contains(event.target)
    ) {
      return;
    }
    closeActiveCardMenu(false);
  });

  document.addEventListener('keydown', function (event) {
    if (activeCardMenu && event.key === 'Escape') {
      event.preventDefault();
      closeActiveCardMenu(true);
    }
  });

  if (els.scrollTopBtn) {
    els.scrollTopBtn.addEventListener('click', function () {
      scrollToPageTop();
    });
  }

  window.addEventListener('scroll', scheduleScrollTopUpdate, { passive: true });
  window.addEventListener('resize', scheduleScrollTopUpdate, { passive: true });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      pauseYouTubePlayer();
      clearFeedPollTimer();
      syncFeedSentinelObservation();
    } else {
      syncFeedPolling();
      syncFeedSentinelObservation();
    }
  });

  var lastPopstateHashes = null;
  var lastPopstateTimer = null;

  function clearPopstateDedup() {
    lastPopstateHashes = null;
    if (lastPopstateTimer) {
      clearTimeout(lastPopstateTimer);
      lastPopstateTimer = null;
    }
  }

  function handlePopState() {
    if (suppressedHashCount > 0) {
      suppressedHashCount -= 1;
      return;
    }
    clearPopstateDedup();
    var beforeHash = window.location.hash;
    applyHash();
    lastPopstateHashes = [beforeHash, window.location.hash];
    lastPopstateTimer = setTimeout(clearPopstateDedup, 50);
  }

  function handleHashChange() {
    if (suppressedHashCount > 0) {
      suppressedHashCount -= 1;
      return;
    }
    if (lastPopstateHashes && lastPopstateHashes.indexOf(window.location.hash) !== -1) {
      clearPopstateDedup();
      return;
    }
    applyHash();
  }

  window.addEventListener('popstate', handlePopState);
  window.addEventListener('hashchange', handleHashChange);

  setupPlayerVisibilityObserver();
  setupFeedSentinelObserver();
  applyHash();
  updateScrollTopButton();
  loadConfigAndMe();
  loadFeed();
  loadPicksToday();
})();
