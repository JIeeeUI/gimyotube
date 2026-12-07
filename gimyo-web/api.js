(function () {
  'use strict';

  var MUTATING_METHODS = {
    POST: true,
    PUT: true,
    PATCH: true,
    DELETE: true
  };

  function createApiError(code, message) {
    var safeCode = typeof code === 'string' && code ? code : 'unknown';
    var safeMessage = typeof message === 'string' && message
      ? message
      : '요청을 처리하지 못했어요.';
    var err = new Error(safeMessage);
    err.name = 'GimyoApiError';
    err.code = safeCode;
    Object.defineProperty(err, 'message', {
      value: safeMessage,
      enumerable: true,
      configurable: true,
      writable: true
    });
    return err;
  }

  function defaultMessageForStatus(status) {
    if (status === 400) {
      return '요청 형식이 올바르지 않아요.';
    }
    if (status === 401) {
      return '로그인이 필요해요.';
    }
    if (status === 403) {
      return '요청이 거부됐어요.';
    }
    if (status === 404) {
      return '요청한 내용을 찾을 수 없어요.';
    }
    if (status === 409) {
      return '이미 처리된 요청이에요.';
    }
    if (status === 413) {
      return '보낸 내용이 너무 길어요.';
    }
    if (status === 422) {
      return '입력한 내용을 확인할 수 없어요.';
    }
    if (status === 429) {
      return '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.';
    }
    if (status >= 500) {
      return '서버에서 오류가 발생했어요. 잠시 후 다시 시도해 주세요.';
    }
    return '요청을 처리하지 못했어요.';
  }

  function parseJsonSafely(text) {
    if (!text) {
      return null;
    }
    try {
      return JSON.parse(text);
    } catch (e) {
      return null;
    }
  }

  function request(method, path, options) {
    var opts = options || {};
    var upperMethod = String(method || 'GET').toUpperCase();
    var headers = {
      Accept: 'application/json'
    };

    if (MUTATING_METHODS[upperMethod]) {
      headers['X-Gimyo'] = '1';
    }

    var fetchOpts = {
      method: upperMethod,
      credentials: 'same-origin',
      headers: headers
    };

    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      fetchOpts.body = JSON.stringify(opts.body);
    }

    return window.fetch(path, fetchOpts).then(
      function (res) {
        if (res.status === 204) {
          return null;
        }
        return res.text().then(function (rawText) {
          var data = parseJsonSafely(rawText);
          if (!res.ok) {
            var errObj = data && data.error && typeof data.error === 'object' ? data.error : null;
            var code = errObj && typeof errObj.code === 'string' ? errObj.code : 'http_' + res.status;
            var msg = errObj && typeof errObj.message === 'string'
              ? errObj.message
              : defaultMessageForStatus(res.status);
            throw createApiError(code, msg);
          }
          if (rawText && data === null) {
            throw createApiError('bad_response', '서버 응답을 읽을 수 없어요.');
          }
          return data;
        });
      },
      function () {
        throw createApiError(
          'network_error',
          '서버에 연결할 수 없어요. 로컬 서버가 켜져 있는지 확인해 주세요.'
        );
      }
    );
  }

  function appendHardParam(query, params) {
    if (params && params.hard === true) {
      query.set('hard', '1');
    }
  }

  function buildPathWithHard(basePath, params) {
    var query = new window.URLSearchParams();
    appendHardParam(query, params);
    var qs = query.toString();
    return qs ? basePath + '?' + qs : basePath;
  }

  function normalizeFeedTagList(opts) {
    var rawList = [];
    if (opts && Array.isArray(opts.tags)) {
      rawList = rawList.concat(opts.tags);
    }
    if (opts && Array.isArray(opts.tag)) {
      rawList = rawList.concat(opts.tag);
    } else if (opts && typeof opts.tag === 'string') {
      rawList.push(opts.tag);
    }
    var seen = {};
    var result = [];
    for (var i = 0; i < rawList.length; i += 1) {
      var cleaned = String(rawList[i] || '').trim().replace(/^#+/, '').trim();
      if (!cleaned) {
        continue;
      }
      var key = cleaned.replace(/\s+/g, '').toLowerCase();
      if (!seen[key]) {
        seen[key] = true;
        result.push(cleaned);
      }
    }
    return result;
  }

  function buildFeedPath(params) {
    var opts = params || {};
    var query = new window.URLSearchParams();
    var normalizedTags = normalizeFeedTagList(opts);
    for (var i = 0; i < normalizedTags.length; i += 1) {
      query.append('tag', normalizedTags[i]);
    }
    if (typeof opts.q === 'string') {
      var cleanedQ = opts.q.trim().replace(/\s+/g, ' ');
      if (cleanedQ) {
        query.set('q', cleanedQ);
      }
    }
    if (opts.noShorts === true) {
      query.set('noShorts', '1');
    }
    if (typeof opts.limit === 'number' && isFinite(opts.limit) && opts.limit > 0) {
      query.set('limit', String(Math.floor(opts.limit)));
    }
    if (typeof opts.offset === 'number' && isFinite(opts.offset)) {
      var cleanedOffset = Math.floor(opts.offset);
      if (cleanedOffset > 0 && cleanedOffset <= 10000) {
        query.set('offset', String(cleanedOffset));
      }
    }
    if (typeof opts.seed === 'string') {
      var cleanedSeed = opts.seed.trim();
      if (/^[A-Za-z0-9_-]{1,32}$/.test(cleanedSeed)) {
        query.set('seed', cleanedSeed);
      }
    }
    appendHardParam(query, opts);
    var qs = query.toString();
    return qs ? '/api/feed?' + qs : '/api/feed';
  }

  window.GimyoApi = {
    config: function (params) {
      return request('GET', buildPathWithHard('/api/config', params));
    },
    me: function () {
      return request('GET', '/api/me');
    },
    loginGoogle: function (credential) {
      return request('POST', '/api/auth/google', {
        body: { credential: String(credential || '') }
      });
    },
    loginDev: function (email) {
      return request('POST', '/api/auth/dev', {
        body: { email: String(email || '') }
      });
    },
    logout: function () {
      return request('POST', '/api/auth/logout');
    },
    feed: function (params) {
      return request('GET', buildFeedPath(params));
    },
    video: function (id) {
      return request('GET', '/api/video/' + encodeURIComponent(String(id || '')));
    },
    state: function () {
      return request('GET', '/api/me/state');
    },
    addBookmark: function (videoId) {
      return request('PUT', '/api/me/bookmarks/' + encodeURIComponent(String(videoId || '')));
    },
    removeBookmark: function (videoId) {
      return request('DELETE', '/api/me/bookmarks/' + encodeURIComponent(String(videoId || '')));
    },
    reorderBookmarks: function (videoIds) {
      return request('POST', '/api/me/bookmarks/order', {
        body: { videoIds: Array.isArray(videoIds) ? videoIds : [] }
      });
    },
    addChannel: function (input) {
      return request('POST', '/api/me/channels', {
        body: { input: String(input || '') }
      });
    },
    removeChannel: function (key) {
      return request('DELETE', '/api/me/channels/' + encodeURIComponent(String(key || '')));
    },
    blockChannel: function (channel) {
      return request('POST', '/api/me/blocked', {
        body: { channel: String(channel || '') }
      });
    },
    unblockChannel: function (key) {
      return request('DELETE', '/api/me/blocked/' + encodeURIComponent(String(key || '')));
    },
    resetChannels: function () {
      return request('POST', '/api/me/channels/reset');
    },
    deleteAccount: function () {
      return request('DELETE', '/api/me', {
        body: { confirm: true }
      });
    },
    picksToday: function (params) {
      return request('GET', buildPathWithHard('/api/picks/today', params));
    },
    pick: function (videoId) {
      return request('POST', '/api/picks', {
        body: { videoId: String(videoId || '') }
      });
    },
    postComment: function (videoId, text) {
      return request('POST', '/api/comments', {
        body: {
          videoId: String(videoId || ''),
          text: String(text || '')
        }
      });
    },
    recommend: function (commentId) {
      return request('POST', '/api/comments/' + encodeURIComponent(String(commentId || '')) + '/recommend');
    },
    report: function (commentId, reason) {
      var body = typeof reason === 'string' && reason.trim()
        ? { reason: reason.trim() }
        : {};
      return request('POST', '/api/comments/' + encodeURIComponent(String(commentId || '')) + '/report', {
        body: body
      });
    },
    adminHideVideo: function (videoId) {
      return request('POST', '/api/admin/videos/' + encodeURIComponent(String(videoId || '')) + '/hide', {
        body: {}
      });
    },
    hideVideoForMe: function (videoId) {
      return request('POST', '/api/me/hidden-videos', {
        body: { videoId: String(videoId || '') }
      });
    },
    unhideVideoForMe: function (videoId) {
      return request('DELETE', '/api/me/hidden-videos/' + encodeURIComponent(String(videoId || '')));
    },
    reportVideo: function (videoId) {
      return request('POST', '/api/me/video-reports', {
        body: { videoId: String(videoId || '') }
      });
    }
  };
})();
