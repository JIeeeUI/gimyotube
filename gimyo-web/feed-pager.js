(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.GimyoFeedPager = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MAX_FEED_OFFSET = 10000;

  function createInitialState() {
    return {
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
  }

  function cloneState(state, patch) {
    var base = state || createInitialState();
    var out = {
      videos: Array.isArray(base.videos) ? base.videos : [],
      serverOffset: typeof base.serverOffset === 'number' && isFinite(base.serverOffset) && base.serverOffset >= 0
        ? Math.min(MAX_FEED_OFFSET, Math.floor(base.serverOffset))
        : 0,
      hasMore: Boolean(base.hasMore),
      hasAppendedMore: Boolean(base.hasAppendedMore),
      loadingInitial: Boolean(base.loadingInitial),
      loadingMore: Boolean(base.loadingMore),
      initialError: base.initialError || null,
      loadMoreError: base.loadMoreError || null,
      generation: typeof base.generation === 'number' && isFinite(base.generation) ? base.generation : 0,
      collecting: Boolean(base.collecting),
      stale: Boolean(base.stale),
      fetchedAt: typeof base.fetchedAt === 'string' ? base.fetchedAt : null,
      notice: typeof base.notice === 'string' && base.notice ? base.notice : null
    };
    if (patch && typeof patch === 'object') {
      var keys = Object.keys(patch);
      for (var i = 0; i < keys.length; i += 1) {
        out[keys[i]] = patch[keys[i]];
      }
    }
    return out;
  }

  function dedupeVideos(existingVideos, incomingVideos) {
    var existing = Array.isArray(existingVideos) ? existingVideos : [];
    var incoming = Array.isArray(incomingVideos) ? incomingVideos : [];
    var seen = Object.create(null);
    var merged = [];
    var added = [];

    for (var i = 0; i < existing.length; i += 1) {
      var ev = existing[i];
      if (!ev || typeof ev.id !== 'string' || !ev.id) {
        continue;
      }
      if (!seen[ev.id]) {
        seen[ev.id] = true;
        merged.push(ev);
      }
    }

    for (var j = 0; j < incoming.length; j += 1) {
      var iv = incoming[j];
      if (!iv || typeof iv.id !== 'string' || !iv.id) {
        continue;
      }
      if (!seen[iv.id]) {
        seen[iv.id] = true;
        merged.push(iv);
        added.push(iv);
      }
    }

    return {
      merged: merged,
      added: added
    };
  }

  function formatOffsetQueryValue(offset) {
    if (typeof offset !== 'number' || !isFinite(offset)) {
      return null;
    }
    var n = Math.floor(offset);
    if (n <= 0 || n > MAX_FEED_OFFSET) {
      return null;
    }
    return String(n);
  }

  function getRawCount(response, normalizedVideos) {
    if (response && Array.isArray(response.videos)) {
      return response.videos.length;
    }
    return Array.isArray(normalizedVideos) ? normalizedVideos.length : 0;
  }

  function computeHasMore(response, rawCount, nextOffset) {
    return Boolean(response && response.hasMore === true) && rawCount > 0 && nextOffset < MAX_FEED_OFFSET;
  }

  function extractMeta(response, fallbackFetchedAt) {
    return {
      fetchedAt: response && typeof response.fetchedAt === 'string'
        ? response.fetchedAt
        : (fallbackFetchedAt || null),
      stale: Boolean(response && response.stale),
      collecting: Boolean(response && response.collecting),
      notice: response && typeof response.notice === 'string' && response.notice ? response.notice : null
    };
  }

  function beginInitialLoad(state) {
    var base = cloneState(state);
    var nextGeneration = base.generation + 1;
    var nextState = cloneState(base, {
      videos: [],
      serverOffset: 0,
      hasMore: false,
      hasAppendedMore: false,
      loadingInitial: true,
      loadingMore: false,
      initialError: null,
      loadMoreError: null,
      generation: nextGeneration
    });
    return {
      state: nextState,
      generation: nextGeneration
    };
  }

  function applyInitialSuccess(state, reqGeneration, response, normalizedVideos) {
    var base = cloneState(state);
    if (reqGeneration !== base.generation) {
      return {
        applied: false,
        stale: true,
        state: base,
        added: []
      };
    }
    var rawCount = getRawCount(response, normalizedVideos);
    var deduped = dedupeVideos([], normalizedVideos);
    var nextOffset = Math.min(MAX_FEED_OFFSET, rawCount);
    var hasMore = computeHasMore(response, rawCount, nextOffset);
    var meta = extractMeta(response, null);

    var nextState = cloneState(base, {
      videos: deduped.merged,
      serverOffset: nextOffset,
      hasMore: hasMore,
      hasAppendedMore: false,
      loadingInitial: false,
      loadingMore: false,
      initialError: null,
      loadMoreError: null,
      fetchedAt: meta.fetchedAt,
      stale: meta.stale,
      collecting: meta.collecting,
      notice: meta.notice
    });

    return {
      applied: true,
      stale: false,
      state: nextState,
      added: deduped.added
    };
  }

  function applyInitialFailure(state, reqGeneration, errorMessage) {
    var base = cloneState(state);
    if (reqGeneration !== base.generation) {
      return {
        applied: false,
        stale: true,
        state: base
      };
    }
    var nextState = cloneState(base, {
      videos: [],
      serverOffset: 0,
      hasMore: false,
      hasAppendedMore: false,
      loadingInitial: false,
      loadingMore: false,
      collecting: false,
      initialError: errorMessage || '영상을 불러오지 못했어요.',
      loadMoreError: null
    });
    return {
      applied: true,
      stale: false,
      state: nextState
    };
  }

  function beginCollectingPoll(state) {
    var base = cloneState(state);
    if (base.loadingInitial || base.loadingMore) {
      return {
        allowed: false,
        state: base,
        generation: base.generation
      };
    }
    return {
      allowed: true,
      state: base,
      generation: base.generation
    };
  }

  function applyCollectingPollSuccess(state, reqGeneration, response, normalizedVideos) {
    var base = cloneState(state);
    if (reqGeneration !== base.generation) {
      return {
        applied: false,
        stale: true,
        replacedVideos: false,
        state: base
      };
    }
    var meta = extractMeta(response, base.fetchedAt);

    // 이미 다음 조각을 이어 붙였거나 이어 붙이기 진행 중이면 목록·offset 을 건드리지 않고 상태만 갱신한다.
    if (base.hasAppendedMore || base.loadingMore) {
      var metaOnlyState = cloneState(base, {
        fetchedAt: meta.fetchedAt,
        stale: meta.stale,
        collecting: meta.collecting,
        notice: meta.notice
      });
      return {
        applied: true,
        stale: false,
        replacedVideos: false,
        state: metaOnlyState
      };
    }

    var rawCount = getRawCount(response, normalizedVideos);
    var deduped = dedupeVideos([], normalizedVideos);
    var nextOffset = Math.min(MAX_FEED_OFFSET, rawCount);
    var hasMore = computeHasMore(response, rawCount, nextOffset);

    var replacedState = cloneState(base, {
      videos: deduped.merged,
      serverOffset: nextOffset,
      hasMore: hasMore,
      hasAppendedMore: false,
      loadingInitial: false,
      initialError: null,
      loadMoreError: null,
      fetchedAt: meta.fetchedAt,
      stale: meta.stale,
      collecting: meta.collecting,
      notice: meta.notice
    });
    return {
      applied: true,
      stale: false,
      replacedVideos: true,
      state: replacedState
    };
  }

  function applyCollectingPollFailure(state, reqGeneration, errorMessage) {
    var base = cloneState(state);
    if (reqGeneration !== base.generation) {
      return {
        applied: false,
        stale: true,
        state: base
      };
    }
    if (base.videos.length > 0) {
      return {
        applied: true,
        stale: false,
        state: cloneState(base, {
          collecting: false
        })
      };
    }
    return {
      applied: true,
      stale: false,
      state: cloneState(base, {
        loadingInitial: false,
        collecting: false,
        initialError: errorMessage || '영상을 불러오지 못했어요.'
      })
    };
  }

  function canAutoLoadMore(state) {
    var base = cloneState(state);
    return !base.loadingInitial &&
      !base.loadingMore &&
      base.hasMore === true &&
      !base.initialError &&
      !base.loadMoreError &&
      base.serverOffset < MAX_FEED_OFFSET;
  }

  function canRetryLoadMore(state) {
    var base = cloneState(state);
    return !base.loadingInitial &&
      !base.loadingMore &&
      base.hasMore === true &&
      !base.initialError &&
      Boolean(base.loadMoreError) &&
      base.serverOffset < MAX_FEED_OFFSET;
  }

  function beginLoadMore(state, options) {
    var base = cloneState(state);
    var isRetry = Boolean(options && options.retry);
    var allowed = isRetry ? canRetryLoadMore(base) : canAutoLoadMore(base);
    if (!allowed) {
      return {
        allowed: false,
        state: base,
        generation: base.generation,
        offset: base.serverOffset
      };
    }
    var nextState = cloneState(base, {
      loadingMore: true,
      loadMoreError: null
    });
    return {
      allowed: true,
      state: nextState,
      generation: nextState.generation,
      offset: nextState.serverOffset
    };
  }

  function applyLoadMoreSuccess(state, reqGeneration, response, normalizedVideos) {
    var base = cloneState(state);
    if (reqGeneration !== base.generation) {
      return {
        applied: false,
        stale: true,
        state: base,
        added: []
      };
    }
    var rawCount = getRawCount(response, normalizedVideos);
    var deduped = dedupeVideos(base.videos, normalizedVideos);
    var nextOffset = Math.min(MAX_FEED_OFFSET, base.serverOffset + rawCount);
    var hasMore = computeHasMore(response, rawCount, nextOffset);
    var meta = extractMeta(response, base.fetchedAt);

    var nextState = cloneState(base, {
      videos: deduped.merged,
      serverOffset: nextOffset,
      hasMore: hasMore,
      hasAppendedMore: base.hasAppendedMore || rawCount > 0,
      loadingMore: false,
      loadMoreError: null,
      fetchedAt: meta.fetchedAt,
      stale: meta.stale,
      collecting: meta.collecting,
      notice: meta.notice
    });

    return {
      applied: true,
      stale: false,
      state: nextState,
      added: deduped.added
    };
  }

  function applyLoadMoreFailure(state, reqGeneration, errorMessage) {
    var base = cloneState(state);
    if (reqGeneration !== base.generation) {
      return {
        applied: false,
        stale: true,
        state: base
      };
    }
    var nextState = cloneState(base, {
      loadingMore: false,
      loadMoreError: errorMessage || '영상을 더 불러오지 못했어요.'
    });
    return {
      applied: true,
      stale: false,
      state: nextState
    };
  }

  function removeVideoById(state, videoId) {
    var base = cloneState(state);
    if (!videoId) {
      return base;
    }
    var filtered = base.videos.filter(function (v) {
      return v && v.id !== videoId;
    });
    // serverOffset 은 서버에서 이미 받은 누적 개수 기준을 유지한다.
    return cloneState(base, {
      videos: filtered
    });
  }

  return {
    MAX_FEED_OFFSET: MAX_FEED_OFFSET,
    createInitialState: createInitialState,
    dedupeVideos: dedupeVideos,
    formatOffsetQueryValue: formatOffsetQueryValue,
    beginInitialLoad: beginInitialLoad,
    applyInitialSuccess: applyInitialSuccess,
    applyInitialFailure: applyInitialFailure,
    beginCollectingPoll: beginCollectingPoll,
    applyCollectingPollSuccess: applyCollectingPollSuccess,
    applyCollectingPollFailure: applyCollectingPollFailure,
    canAutoLoadMore: canAutoLoadMore,
    canRetryLoadMore: canRetryLoadMore,
    beginLoadMore: beginLoadMore,
    applyLoadMoreSuccess: applyLoadMoreSuccess,
    applyLoadMoreFailure: applyLoadMoreFailure,
    removeVideoById: removeVideoById
  };
});
