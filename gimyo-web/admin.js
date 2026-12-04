(function () {
  'use strict';

  var ADMIN_TABS = ['reports', 'hidden', 'video-reports', 'hidden-videos', 'audit'];
  var MUTATING_METHODS = {
    POST: true,
    PUT: true,
    PATCH: true,
    DELETE: true
  };

  var ACTION_LABELS = {
    auto_hide: '자동 숨김 (auto_hide)',
    hide: '숨기기 (hide)',
    restore: '복원 (restore)',
    dismiss: '신고 기각 (dismiss)',
    refresh: '영상 수집 (refresh)',
    video_hide: '영상 숨김 (video_hide)',
    video_restore: '영상 복원 (video_restore)',
    video_report_dismiss: '영상 제보 기각 (video_report_dismiss)'
  };

  var state = {
    authorized: false,
    user: null,
    activeTab: 'reports',
    refreshBusy: false,
    reports: [],
    reportsLoading: false,
    reportsError: null,
    hiddenComments: [],
    hiddenLoading: false,
    hiddenError: null,
    videoReports: [],
    videoReportsLoading: false,
    videoReportsError: null,
    hiddenVideos: [],
    hiddenVideosLoading: false,
    hiddenVideosError: null,
    auditLogs: [],
    auditLoading: false,
    auditError: null,
    confirmHideCommentId: null
  };

  var els = {
    actorEmail: document.getElementById('admin-actor-email'),
    refreshBtn: document.getElementById('admin-refresh-btn'),
    loadingView: document.getElementById('admin-loading-view'),
    deniedView: document.getElementById('admin-denied-view'),
    deniedTitle: document.getElementById('admin-denied-title'),
    deniedDetail: document.getElementById('admin-denied-detail'),
    workspace: document.getElementById('admin-workspace'),
    statusMsg: document.getElementById('admin-status-msg'),

    tablist: document.getElementById('admin-tablist'),
    tabButtons: document.querySelectorAll('.mypage-tab-btn[data-admin-tab]'),

    panelReports: document.getElementById('panel-admin-reports'),
    reportsHeading: document.getElementById('admin-reports-heading'),
    reloadReportsBtn: document.getElementById('admin-reload-reports-btn'),
    reportsList: document.getElementById('admin-reports-list'),

    panelHidden: document.getElementById('panel-admin-hidden'),
    hiddenHeading: document.getElementById('admin-hidden-heading'),
    reloadHiddenBtn: document.getElementById('admin-reload-hidden-btn'),
    hiddenList: document.getElementById('admin-hidden-list'),

    panelVideoReports: document.getElementById('panel-admin-video-reports'),
    videoReportsHeading: document.getElementById('admin-video-reports-heading'),
    reloadVideoReportsBtn: document.getElementById('admin-reload-video-reports-btn'),
    videoReportsList: document.getElementById('admin-video-reports-list'),

    panelHiddenVideos: document.getElementById('panel-admin-hidden-videos'),
    hiddenVideosHeading: document.getElementById('admin-hidden-videos-heading'),
    reloadHiddenVideosBtn: document.getElementById('admin-reload-hidden-videos-btn'),
    hiddenVideosList: document.getElementById('admin-hidden-videos-list'),

    panelAudit: document.getElementById('panel-admin-audit'),
    auditHeading: document.getElementById('admin-audit-heading'),
    reloadAuditBtn: document.getElementById('admin-reload-audit-btn'),
    auditList: document.getElementById('admin-audit-list')
  };

  function clearElement(el) {
    while (el.firstChild) {
      el.removeChild(el.firstChild);
    }
  }

  function createApiError(code, message, status) {
    var safeCode = typeof code === 'string' && code ? code : 'unknown';
    var safeMessage = typeof message === 'string' && message
      ? message
      : '요청을 처리하지 못했어요.';
    var err = new Error(safeMessage);
    err.name = 'GimyoAdminApiError';
    err.code = safeCode;
    err.status = status || 0;
    Object.defineProperty(err, 'message', {
      value: safeMessage,
      enumerable: true,
      configurable: true,
      writable: true
    });
    return err;
  }

  function defaultMessageForStatus(status) {
    if (status === 401) {
      return '로그인이 필요해요';
    }
    if (status === 403) {
      return '운영자만 볼 수 있어요';
    }
    if (status === 404) {
      return '요청한 대상을 찾을 수 없어요.';
    }
    if (status === 409) {
      return '현재 설정에서는 이 작업을 실행할 수 없어요.';
    }
    if (status === 502) {
      return '유튜브에서 영상을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.';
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

  function adminRequest(method, path, body) {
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

    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      fetchOpts.body = JSON.stringify(body);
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
            throw createApiError(code, msg, res.status);
          }
          if (rawText && data === null) {
            throw createApiError('bad_response', '서버 응답을 읽을 수 없어요.', res.status);
          }
          return data;
        });
      },
      function () {
        throw createApiError(
          'network_error',
          '서버에 연결할 수 없어요. 로컬 서버가 켜져 있는지 확인해 주세요.',
          0
        );
      }
    );
  }

  function formatKstDateTime(iso) {
    if (!iso) {
      return '-';
    }
    var ms = Date.parse(iso);
    if (isNaN(ms)) {
      return String(iso);
    }
    var kst = new Date(ms + 9 * 60 * 60 * 1000);
    var pad = function (n) { return n < 10 ? '0' + n : String(n); };
    return kst.getUTCFullYear() + '-' +
      pad(kst.getUTCMonth() + 1) + '-' +
      pad(kst.getUTCDate()) + ' ' +
      pad(kst.getUTCHours()) + ':' +
      pad(kst.getUTCMinutes()) + ':' +
      pad(kst.getUTCSeconds());
  }

  function formatActionLabel(action) {
    var key = String(action || '');
    return ACTION_LABELS[key] || key || '-';
  }

  function formatDetailValue(detail) {
    if (detail === null || detail === undefined || detail === '') {
      return '';
    }
    if (typeof detail === 'string') {
      return detail;
    }
    try {
      return JSON.stringify(detail);
    } catch (e) {
      return String(detail);
    }
  }

  function setStatusMessage(msg, isError) {
    if (msg) {
      els.statusMsg.textContent = msg;
      els.statusMsg.classList.toggle('is-error', Boolean(isError));
      els.statusMsg.classList.remove('is-hidden');
    } else {
      els.statusMsg.textContent = '';
      els.statusMsg.classList.remove('is-error');
      els.statusMsg.classList.add('is-hidden');
    }
  }

  function showDenied(statusCode, detailText) {
    state.authorized = false;
    state.reports = [];
    state.hiddenComments = [];
    state.videoReports = [];
    state.hiddenVideos = [];
    state.auditLogs = [];
    clearElement(els.reportsList);
    clearElement(els.hiddenList);
    clearElement(els.videoReportsList);
    clearElement(els.hiddenVideosList);
    clearElement(els.auditList);

    els.loadingView.classList.add('is-hidden');
    els.workspace.classList.add('is-hidden');
    els.refreshBtn.classList.add('is-hidden');
    els.actorEmail.classList.add('is-hidden');
    els.deniedView.classList.remove('is-hidden');

    if (statusCode === 401) {
      els.deniedTitle.textContent = '로그인이 필요해요';
      els.deniedDetail.textContent = detailText || '운영자 계정으로 먼저 로그인해 주세요.';
    } else if (statusCode === 403) {
      els.deniedTitle.textContent = '운영자만 볼 수 있어요';
      els.deniedDetail.textContent = detailText || '내 컴퓨터에서 운영자 이메일로 로그인한 경우에만 열립니다.';
    } else {
      els.deniedTitle.textContent = '화면을 열 수 없어요';
      els.deniedDetail.textContent = detailText || '서버 상태를 확인한 뒤 다시 시도해 주세요.';
    }
  }

  function handlePossibleAuthError(err) {
    if (!err) {
      return false;
    }
    if (err.status === 401 || err.code === 'login_required') {
      showDenied(401);
      return true;
    }
    if (err.status === 403 || err.code === 'admin_only') {
      showDenied(403);
      return true;
    }
    return false;
  }

  function createHiddenByBadge(hiddenBy, isHidden) {
    if (hiddenBy === 'auto') {
      var autoBadge = document.createElement('span');
      autoBadge.className = 'admin-badge is-auto';
      autoBadge.textContent = '자동 숨김';
      return autoBadge;
    }
    if (hiddenBy === 'admin' || isHidden) {
      var adminBadge = document.createElement('span');
      adminBadge.className = 'admin-badge is-admin';
      adminBadge.textContent = '운영자 숨김';
      return adminBadge;
    }
    return null;
  }

  function createErrorBox(message, onRetry) {
    var box = document.createElement('div');
    box.className = 'error-state';
    box.setAttribute('role', 'alert');

    var p = document.createElement('p');
    p.className = 'error-state-text';
    p.textContent = message;
    box.appendChild(p);

    if (typeof onRetry === 'function') {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'secondary-btn';
      btn.textContent = '다시 시도';
      btn.addEventListener('click', onRetry);
      box.appendChild(btn);
    }

    return box;
  }

  /* ==================== 데이터 불러오기 ==================== */

  function loadReports() {
    state.reportsLoading = true;
    state.reportsError = null;
    renderReportsTab();

    return adminRequest('GET', '/api/admin/reports?status=open').then(
      function (res) {
        var list = res && Array.isArray(res.reports) ? res.reports : [];
        state.reports = list;
        state.reportsLoading = false;
        state.reportsError = null;
        renderReportsTab();
      },
      function (err) {
        if (handlePossibleAuthError(err)) {
          return;
        }
        state.reportsLoading = false;
        state.reportsError = err && err.message ? err.message : '신고 목록을 불러오지 못했어요.';
        renderReportsTab();
      }
    );
  }

  function loadHiddenComments() {
    state.hiddenLoading = true;
    state.hiddenError = null;
    renderHiddenTab();

    return adminRequest('GET', '/api/admin/comments?hidden=1').then(
      function (res) {
        var list = Array.isArray(res)
          ? res
          : (res && Array.isArray(res.comments) ? res.comments : []);
        state.hiddenComments = list;
        state.hiddenLoading = false;
        state.hiddenError = null;
        renderHiddenTab();
      },
      function (err) {
        if (handlePossibleAuthError(err)) {
          return;
        }
        state.hiddenLoading = false;
        state.hiddenError = err && err.message ? err.message : '숨긴 댓글을 불러오지 못했어요.';
        renderHiddenTab();
      }
    );
  }

  function loadVideoReports() {
    state.videoReportsLoading = true;
    state.videoReportsError = null;
    renderVideoReportsTab();

    return adminRequest('GET', '/api/admin/video-reports?status=open').then(
      function (res) {
        var list = Array.isArray(res)
          ? res
          : (res && Array.isArray(res.reports) ? res.reports : []);
        state.videoReports = list;
        state.videoReportsLoading = false;
        state.videoReportsError = null;
        renderVideoReportsTab();
      },
      function (err) {
        if (handlePossibleAuthError(err)) {
          return;
        }
        state.videoReportsLoading = false;
        state.videoReportsError = err && err.message ? err.message : '제보된 영상을 불러오지 못했어요.';
        renderVideoReportsTab();
      }
    );
  }

  function loadHiddenVideos() {
    state.hiddenVideosLoading = true;
    state.hiddenVideosError = null;
    renderHiddenVideosTab();

    return adminRequest('GET', '/api/admin/videos?hidden=1').then(
      function (res) {
        var list = Array.isArray(res)
          ? res
          : (res && Array.isArray(res.videos) ? res.videos : []);
        state.hiddenVideos = list;
        state.hiddenVideosLoading = false;
        state.hiddenVideosError = null;
        renderHiddenVideosTab();
      },
      function (err) {
        if (handlePossibleAuthError(err)) {
          return;
        }
        state.hiddenVideosLoading = false;
        state.hiddenVideosError = err && err.message ? err.message : '숨긴 영상을 불러오지 못했어요.';
        renderHiddenVideosTab();
      }
    );
  }

  function loadAuditLogs() {
    state.auditLoading = true;
    state.auditError = null;
    renderAuditTab();

    return adminRequest('GET', '/api/admin/audit?limit=50').then(
      function (res) {
        var list = Array.isArray(res)
          ? res
          : (res && Array.isArray(res.audit) ? res.audit : []);
        state.auditLogs = list;
        state.auditLoading = false;
        state.auditError = null;
        renderAuditTab();
      },
      function (err) {
        if (handlePossibleAuthError(err)) {
          return;
        }
        state.auditLoading = false;
        state.auditError = err && err.message ? err.message : '운영 기록을 불러오지 못했어요.';
        renderAuditTab();
      }
    );
  }

  function reloadActiveTabData() {
    if (state.activeTab === 'reports') {
      return loadReports();
    }
    if (state.activeTab === 'hidden') {
      return loadHiddenComments();
    }
    if (state.activeTab === 'video-reports') {
      return loadVideoReports();
    }
    if (state.activeTab === 'hidden-videos') {
      return loadHiddenVideos();
    }
    if (state.activeTab === 'audit') {
      return loadAuditLogs();
    }
    return Promise.resolve();
  }

  /* ==================== 운영자 동작 ==================== */

  function executeHideComment(commentId, triggerBtn) {
    if (triggerBtn) {
      triggerBtn.disabled = true;
    }
    adminRequest('POST', '/api/admin/comments/' + encodeURIComponent(String(commentId)) + '/hide', {}).then(
      function () {
        state.confirmHideCommentId = null;
        setStatusMessage('댓글을 숨겼어요.', false);
        return Promise.all([loadReports(), loadHiddenComments(), loadAuditLogs()]);
      },
      function (err) {
        if (triggerBtn) {
          triggerBtn.disabled = false;
        }
        if (handlePossibleAuthError(err)) {
          return;
        }
        setStatusMessage(err && err.message ? err.message : '댓글을 숨기지 못했어요.', true);
      }
    );
  }

  function executeRestoreComment(commentId, triggerBtn) {
    if (triggerBtn) {
      triggerBtn.disabled = true;
    }
    adminRequest('POST', '/api/admin/comments/' + encodeURIComponent(String(commentId)) + '/restore', {}).then(
      function () {
        if (state.confirmHideCommentId === String(commentId)) {
          state.confirmHideCommentId = null;
        }
        setStatusMessage('댓글을 복원하고 열린 신고를 정리했어요.', false);
        return Promise.all([loadReports(), loadHiddenComments(), loadAuditLogs()]);
      },
      function (err) {
        if (triggerBtn) {
          triggerBtn.disabled = false;
        }
        if (handlePossibleAuthError(err)) {
          return;
        }
        setStatusMessage(err && err.message ? err.message : '댓글을 복원하지 못했어요.', true);
      }
    );
  }

  function executeHideReportedVideo(videoId, triggerBtn) {
    if (triggerBtn) {
      triggerBtn.disabled = true;
    }
    adminRequest('POST', '/api/admin/videos/' + encodeURIComponent(String(videoId)) + '/hide', {}).then(
      function () {
        setStatusMessage('영상을 모두에게 숨겼어요.', false);
        return Promise.all([loadVideoReports(), loadHiddenVideos(), loadAuditLogs()]);
      },
      function (err) {
        if (triggerBtn) {
          triggerBtn.disabled = false;
        }
        if (handlePossibleAuthError(err)) {
          return;
        }
        setStatusMessage(err && err.message ? err.message : '영상을 숨기지 못했어요.', true);
      }
    );
  }

  function executeDismissVideoReport(videoId, triggerBtn) {
    if (triggerBtn) {
      triggerBtn.disabled = true;
    }
    adminRequest('POST', '/api/admin/video-reports/' + encodeURIComponent(String(videoId)) + '/dismiss', {}).then(
      function () {
        setStatusMessage('영상 제보를 기각했어요.', false);
        return Promise.all([loadVideoReports(), loadAuditLogs()]);
      },
      function (err) {
        if (triggerBtn) {
          triggerBtn.disabled = false;
        }
        if (handlePossibleAuthError(err)) {
          return;
        }
        setStatusMessage(err && err.message ? err.message : '영상 제보를 기각하지 못했어요.', true);
      }
    );
  }

  function executeRestoreVideo(videoId, triggerBtn) {
    if (triggerBtn) {
      triggerBtn.disabled = true;
    }
    adminRequest('POST', '/api/admin/videos/' + encodeURIComponent(String(videoId)) + '/restore', {}).then(
      function () {
        setStatusMessage('영상을 복원했어요.', false);
        return Promise.all([loadHiddenVideos(), loadAuditLogs()]);
      },
      function (err) {
        if (triggerBtn) {
          triggerBtn.disabled = false;
        }
        if (handlePossibleAuthError(err)) {
          return;
        }
        setStatusMessage(err && err.message ? err.message : '영상을 복원하지 못했어요.', true);
      }
    );
  }

  function executeDismissReport(reportId, triggerBtn) {
    if (triggerBtn) {
      triggerBtn.disabled = true;
    }
    adminRequest('POST', '/api/admin/reports/' + encodeURIComponent(String(reportId)) + '/dismiss', {}).then(
      function () {
        setStatusMessage('신고를 기각했어요.', false);
        return Promise.all([loadReports(), loadAuditLogs()]);
      },
      function (err) {
        if (triggerBtn) {
          triggerBtn.disabled = false;
        }
        if (handlePossibleAuthError(err)) {
          return;
        }
        setStatusMessage(err && err.message ? err.message : '신고를 기각하지 못했어요.', true);
      }
    );
  }

  function handleRefreshVideos() {
    if (state.refreshBusy || !state.authorized) {
      return;
    }
    state.refreshBusy = true;
    els.refreshBtn.disabled = true;
    els.refreshBtn.textContent = '수집 중…';
    setStatusMessage('영상을 수집하는 중이에요. 몇 분 정도 걸릴 수 있어요.', false);

    adminRequest('POST', '/api/admin/refresh').then(
      function () {
        state.refreshBusy = false;
        els.refreshBtn.disabled = false;
        els.refreshBtn.textContent = '영상 지금 수집';
        setStatusMessage('영상 수집을 완료했어요.', false);
        if (state.activeTab === 'audit') {
          loadAuditLogs();
        }
      },
      function (err) {
        state.refreshBusy = false;
        els.refreshBtn.disabled = false;
        els.refreshBtn.textContent = '영상 지금 수집';
        if (handlePossibleAuthError(err)) {
          return;
        }
        if (err && err.code === 'youtube_not_connected') {
          setStatusMessage(err.message || '실제 유튜브 연결이 설정되지 않았어요.', true);
          return;
        }
        if (err && err.status === 502) {
          setStatusMessage(err.message || '유튜브에서 영상을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.', true);
          return;
        }
        setStatusMessage(err && err.message ? err.message : '영상 수집에 실패했어요.', true);
      }
    );
  }

  /* ==================== 렌더링 ==================== */

  function renderReportsTab() {
    if (!state.authorized) {
      return;
    }
    els.reportsHeading.textContent = '신고된 댓글 (' + state.reports.length + '건)';
    clearElement(els.reportsList);

    if (state.reportsError) {
      els.reportsList.appendChild(createErrorBox(state.reportsError, loadReports));
      return;
    }

    if (state.reportsLoading && state.reports.length === 0) {
      var loading = document.createElement('div');
      loading.className = 'empty-state';
      loading.textContent = '신고 목록을 불러오는 중이에요...';
      els.reportsList.appendChild(loading);
      return;
    }

    if (state.reports.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = '열린 신고가 없어요.';
      els.reportsList.appendChild(empty);
      return;
    }

    state.reports.forEach(function (report) {
      var comment = report && report.comment ? report.comment : null;
      if (!comment) {
        return;
      }
      var commentIdStr = String(comment.id);
      var hiddenBy = comment.hiddenBy || null;
      var isHidden = Boolean(comment.hidden) || hiddenBy === 'auto' || hiddenBy === 'admin';

      var card = document.createElement('article');
      card.className = 'admin-item-card' + (hiddenBy === 'auto' ? ' is-auto-hidden' : '');
      card.setAttribute('data-report-id', String(report.id));
      card.setAttribute('data-comment-id', commentIdStr);

      var head = document.createElement('div');
      head.className = 'admin-item-head';

      var badgesWrap = document.createElement('div');
      badgesWrap.className = 'admin-badges';

      var countBadge = document.createElement('span');
      countBadge.className = 'admin-badge is-count';
      countBadge.textContent = '신고 ' + (Number(report.count) || 0) + '건';
      badgesWrap.appendChild(countBadge);

      var hiddenBadge = createHiddenByBadge(hiddenBy, isHidden);
      if (hiddenBadge) {
        badgesWrap.appendChild(hiddenBadge);
      }

      head.appendChild(badgesWrap);

      var timeSpan = document.createElement('span');
      timeSpan.className = 'admin-meta-time';
      timeSpan.textContent = '처음 신고: ' + formatKstDateTime(report.firstReportedAt);
      head.appendChild(timeSpan);

      card.appendChild(head);

      var bodyP = document.createElement('p');
      bodyP.className = 'admin-comment-body';
      bodyP.textContent = String(comment.text || '');
      card.appendChild(bodyP);

      var metaRow = document.createElement('div');
      metaRow.className = 'admin-meta-row';

      var recSpan = document.createElement('span');
      recSpan.textContent = '추천 ' + (Number(comment.recommendCount) || 0).toLocaleString('ko-KR');
      metaRow.appendChild(recSpan);

      var dot1 = document.createElement('span');
      dot1.setAttribute('aria-hidden', 'true');
      dot1.textContent = '·';
      metaRow.appendChild(dot1);

      var vidSpan = document.createElement('span');
      vidSpan.textContent = '영상 ID: ' + String(comment.videoId || '-');
      metaRow.appendChild(vidSpan);

      card.appendChild(metaRow);

      var reasons = Array.isArray(report.reasons)
        ? report.reasons.map(function (r) { return String(r || '').trim(); }).filter(Boolean)
        : [];
      var reasonP = document.createElement('p');
      reasonP.className = 'admin-reasons-line';
      reasonP.textContent = reasons.length > 0
        ? '사유: ' + reasons.join(', ')
        : '사유: 별도 입력 없음';
      card.appendChild(reasonP);

      var actionsRow = document.createElement('div');
      actionsRow.className = 'admin-item-actions';

      if (isHidden) {
        // 자동 숨김 또는 이미 숨겨진 댓글은 기각 대신 복원만 제공
        var restoreBtn = document.createElement('button');
        restoreBtn.type = 'button';
        restoreBtn.className = 'accent-btn';
        restoreBtn.textContent = '복원';
        restoreBtn.setAttribute('data-action', 'restore');
        restoreBtn.addEventListener('click', function () {
          executeRestoreComment(comment.id, restoreBtn);
        });
        actionsRow.appendChild(restoreBtn);

        var restoreNote = document.createElement('span');
        restoreNote.className = 'section-note';
        restoreNote.textContent = '복원하면 이 댓글의 열린 신고가 함께 정리돼요.';
        actionsRow.appendChild(restoreNote);
      } else {
        var hideBtn = document.createElement('button');
        hideBtn.type = 'button';
        hideBtn.className = 'danger-outline-btn';
        hideBtn.textContent = '숨기기';
        hideBtn.setAttribute('data-action', 'hide');
        hideBtn.addEventListener('click', function () {
          state.confirmHideCommentId = state.confirmHideCommentId === commentIdStr ? null : commentIdStr;
          renderReportsTab();
        });
        actionsRow.appendChild(hideBtn);

        var dismissBtn = document.createElement('button');
        dismissBtn.type = 'button';
        dismissBtn.className = 'secondary-btn';
        dismissBtn.textContent = '신고 기각';
        dismissBtn.setAttribute('data-action', 'dismiss');
        dismissBtn.addEventListener('click', function () {
          executeDismissReport(report.id, dismissBtn);
        });
        actionsRow.appendChild(dismissBtn);
      }

      card.appendChild(actionsRow);

      if (!isHidden && state.confirmHideCommentId === commentIdStr) {
        var confirmBox = document.createElement('div');
        confirmBox.className = 'reset-confirm-box admin-hide-confirm';

        var confirmText = document.createElement('p');
        confirmText.className = 'reset-confirm-text';
        confirmText.textContent = '정말 숨길까요?';
        confirmBox.appendChild(confirmText);

        var confirmActions = document.createElement('div');
        confirmActions.className = 'reset-confirm-actions';

        var yesBtn = document.createElement('button');
        yesBtn.type = 'button';
        yesBtn.className = 'amber-btn';
        yesBtn.textContent = '숨기기 확인';
        yesBtn.setAttribute('data-action', 'confirm-hide');
        yesBtn.addEventListener('click', function () {
          executeHideComment(comment.id, yesBtn);
        });
        confirmActions.appendChild(yesBtn);

        var noBtn = document.createElement('button');
        noBtn.type = 'button';
        noBtn.className = 'secondary-btn';
        noBtn.textContent = '취소';
        noBtn.addEventListener('click', function () {
          state.confirmHideCommentId = null;
          renderReportsTab();
        });
        confirmActions.appendChild(noBtn);

        confirmBox.appendChild(confirmActions);
        card.appendChild(confirmBox);
      }

      els.reportsList.appendChild(card);
    });
  }

  function renderHiddenTab() {
    if (!state.authorized) {
      return;
    }
    els.hiddenHeading.textContent = '숨긴 댓글 (' + state.hiddenComments.length + '개)';
    clearElement(els.hiddenList);

    if (state.hiddenError) {
      els.hiddenList.appendChild(createErrorBox(state.hiddenError, loadHiddenComments));
      return;
    }

    if (state.hiddenLoading && state.hiddenComments.length === 0) {
      var loading = document.createElement('div');
      loading.className = 'empty-state';
      loading.textContent = '숨긴 댓글을 불러오는 중이에요...';
      els.hiddenList.appendChild(loading);
      return;
    }

    if (state.hiddenComments.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = '숨긴 댓글이 없어요.';
      els.hiddenList.appendChild(empty);
      return;
    }

    state.hiddenComments.forEach(function (comment) {
      var hiddenBy = comment.hiddenBy || null;
      var card = document.createElement('article');
      card.className = 'admin-item-card' + (hiddenBy === 'auto' ? ' is-auto-hidden' : '');
      card.setAttribute('data-hidden-comment-id', String(comment.id));

      var head = document.createElement('div');
      head.className = 'admin-item-head';

      var badgesWrap = document.createElement('div');
      badgesWrap.className = 'admin-badges';

      var hiddenBadge = createHiddenByBadge(hiddenBy, true);
      if (hiddenBadge) {
        badgesWrap.appendChild(hiddenBadge);
      }

      head.appendChild(badgesWrap);

      var timeSpan = document.createElement('span');
      timeSpan.className = 'admin-meta-time';
      timeSpan.textContent = '작성 시각: ' + formatKstDateTime(comment.createdAt);
      head.appendChild(timeSpan);

      card.appendChild(head);

      var bodyP = document.createElement('p');
      bodyP.className = 'admin-comment-body';
      bodyP.textContent = String(comment.text || '');
      card.appendChild(bodyP);

      var metaRow = document.createElement('div');
      metaRow.className = 'admin-meta-row';

      var recSpan = document.createElement('span');
      recSpan.textContent = '추천 ' + (Number(comment.recommendCount) || 0).toLocaleString('ko-KR');
      metaRow.appendChild(recSpan);

      var dot = document.createElement('span');
      dot.setAttribute('aria-hidden', 'true');
      dot.textContent = '·';
      metaRow.appendChild(dot);

      var vidSpan = document.createElement('span');
      vidSpan.textContent = '영상 ID: ' + String(comment.videoId || '-');
      metaRow.appendChild(vidSpan);

      card.appendChild(metaRow);

      var actionsRow = document.createElement('div');
      actionsRow.className = 'admin-item-actions';

      var restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'accent-btn';
      restoreBtn.textContent = '복원';
      restoreBtn.setAttribute('data-action', 'restore');
      restoreBtn.addEventListener('click', function () {
        executeRestoreComment(comment.id, restoreBtn);
      });
      actionsRow.appendChild(restoreBtn);

      var restoreNote = document.createElement('span');
      restoreNote.className = 'section-note';
      restoreNote.textContent = '복원하면 이 댓글의 열린 신고가 함께 정리돼요.';
      actionsRow.appendChild(restoreNote);

      card.appendChild(actionsRow);
      els.hiddenList.appendChild(card);
    });
  }

  function renderVideoReportsTab() {
    if (!state.authorized) {
      return;
    }
    els.videoReportsHeading.textContent = '제보된 영상 (' + state.videoReports.length + '건)';
    clearElement(els.videoReportsList);

    if (state.videoReportsError) {
      els.videoReportsList.appendChild(createErrorBox(state.videoReportsError, loadVideoReports));
      return;
    }

    if (state.videoReportsLoading && state.videoReports.length === 0) {
      var loading = document.createElement('div');
      loading.className = 'empty-state';
      loading.textContent = '제보된 영상을 불러오는 중이에요...';
      els.videoReportsList.appendChild(loading);
      return;
    }

    if (state.videoReports.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = '열린 영상 제보가 없어요.';
      els.videoReportsList.appendChild(empty);
      return;
    }

    state.videoReports.forEach(function (report) {
      var videoId = String(report.videoId || '');
      var card = document.createElement('article');
      card.className = 'admin-item-card';
      card.setAttribute('data-video-report-id', videoId);

      var head = document.createElement('div');
      head.className = 'admin-item-head';

      var badgesWrap = document.createElement('div');
      badgesWrap.className = 'admin-badges';

      var countBadge = document.createElement('span');
      countBadge.className = 'admin-badge is-count';
      var countNum = typeof report.count === 'number' && isFinite(report.count) ? report.count : 0;
      countBadge.textContent = '제보 ' + countNum + '건';
      badgesWrap.appendChild(countBadge);

      if (report.hidden) {
        var hiddenBadge = createHiddenByBadge('admin', true);
        if (hiddenBadge) {
          badgesWrap.appendChild(hiddenBadge);
        }
      }
      head.appendChild(badgesWrap);

      var timeSpan = document.createElement('span');
      timeSpan.className = 'admin-meta-time';
      timeSpan.textContent = '최초 제보: ' + formatKstDateTime(report.firstReportedAt);
      head.appendChild(timeSpan);

      card.appendChild(head);

      var titleP = document.createElement('p');
      titleP.className = 'admin-comment-body';
      titleP.textContent = String(report.title || '삭제된 영상');
      card.appendChild(titleP);

      var metaRow = document.createElement('div');
      metaRow.className = 'admin-meta-row';

      var chSpan = document.createElement('span');
      chSpan.textContent = '채널: ' + String(report.channelName || '-');
      metaRow.appendChild(chSpan);

      var dot = document.createElement('span');
      dot.setAttribute('aria-hidden', 'true');
      dot.textContent = '·';
      metaRow.appendChild(dot);

      var vidSpan = document.createElement('span');
      vidSpan.textContent = '영상 ID: ' + (videoId || '-');
      metaRow.appendChild(vidSpan);

      card.appendChild(metaRow);

      var actionsRow = document.createElement('div');
      actionsRow.className = 'admin-item-actions';

      var hideBtn = document.createElement('button');
      hideBtn.type = 'button';
      hideBtn.className = 'danger-outline-btn';
      hideBtn.textContent = '모두에게 숨기기';
      hideBtn.setAttribute('data-action', 'hide-reported-video');
      hideBtn.addEventListener('click', function () {
        executeHideReportedVideo(videoId, hideBtn);
      });
      actionsRow.appendChild(hideBtn);

      var dismissBtn = document.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'secondary-btn';
      dismissBtn.textContent = '기각';
      dismissBtn.setAttribute('data-action', 'dismiss-video-report');
      dismissBtn.addEventListener('click', function () {
        executeDismissVideoReport(videoId, dismissBtn);
      });
      actionsRow.appendChild(dismissBtn);

      card.appendChild(actionsRow);
      els.videoReportsList.appendChild(card);
    });
  }

  function renderHiddenVideosTab() {
    if (!state.authorized) {
      return;
    }
    els.hiddenVideosHeading.textContent = '숨긴 영상 (' + state.hiddenVideos.length + '개)';
    clearElement(els.hiddenVideosList);

    if (state.hiddenVideosError) {
      els.hiddenVideosList.appendChild(createErrorBox(state.hiddenVideosError, loadHiddenVideos));
      return;
    }

    if (state.hiddenVideosLoading && state.hiddenVideos.length === 0) {
      var loading = document.createElement('div');
      loading.className = 'empty-state';
      loading.textContent = '숨긴 영상을 불러오는 중이에요...';
      els.hiddenVideosList.appendChild(loading);
      return;
    }

    if (state.hiddenVideos.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = '숨긴 영상이 없어요.';
      els.hiddenVideosList.appendChild(empty);
      return;
    }

    state.hiddenVideos.forEach(function (video) {
      var card = document.createElement('article');
      card.className = 'admin-item-card';
      card.setAttribute('data-hidden-video-id', String(video.id || ''));

      var head = document.createElement('div');
      head.className = 'admin-item-head';

      var badgesWrap = document.createElement('div');
      badgesWrap.className = 'admin-badges';
      var hiddenBadge = createHiddenByBadge('admin', true);
      if (hiddenBadge) {
        badgesWrap.appendChild(hiddenBadge);
      }
      head.appendChild(badgesWrap);

      var timeSpan = document.createElement('span');
      timeSpan.className = 'admin-meta-time';
      timeSpan.textContent = '숨긴 시각: ' + formatKstDateTime(video.hiddenAt);
      head.appendChild(timeSpan);

      card.appendChild(head);

      var titleP = document.createElement('p');
      titleP.className = 'admin-comment-body';
      titleP.textContent = String(video.title || '(제목 없음)');
      card.appendChild(titleP);

      var metaRow = document.createElement('div');
      metaRow.className = 'admin-meta-row';

      var chSpan = document.createElement('span');
      chSpan.textContent = '채널: ' + String(video.channelName || '-');
      metaRow.appendChild(chSpan);

      var dot = document.createElement('span');
      dot.setAttribute('aria-hidden', 'true');
      dot.textContent = '·';
      metaRow.appendChild(dot);

      var vidSpan = document.createElement('span');
      vidSpan.textContent = '영상 ID: ' + String(video.id || '-');
      metaRow.appendChild(vidSpan);

      card.appendChild(metaRow);

      var actionsRow = document.createElement('div');
      actionsRow.className = 'admin-item-actions';

      var restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'accent-btn';
      restoreBtn.textContent = '복원';
      restoreBtn.setAttribute('data-action', 'restore-video');
      restoreBtn.addEventListener('click', function () {
        executeRestoreVideo(video.id, restoreBtn);
      });
      actionsRow.appendChild(restoreBtn);

      var restoreNote = document.createElement('span');
      restoreNote.className = 'section-note';
      restoreNote.textContent = '복원하면 홈 목록과 오늘의 픽 후보에 다시 포함될 수 있어요.';
      actionsRow.appendChild(restoreNote);

      card.appendChild(actionsRow);
      els.hiddenVideosList.appendChild(card);
    });
  }

  function renderAuditTab() {
    if (!state.authorized) {
      return;
    }
    els.auditHeading.textContent = '운영 기록 (' + state.auditLogs.length + '건)';
    clearElement(els.auditList);

    if (state.auditError) {
      els.auditList.appendChild(createErrorBox(state.auditError, loadAuditLogs));
      return;
    }

    if (state.auditLoading && state.auditLogs.length === 0) {
      var loading = document.createElement('div');
      loading.className = 'empty-state';
      loading.textContent = '운영 기록을 불러오는 중이에요...';
      els.auditList.appendChild(loading);
      return;
    }

    if (state.auditLogs.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = '운영 기록이 아직 없어요.';
      els.auditList.appendChild(empty);
      return;
    }

    state.auditLogs.forEach(function (entry) {
      var row = document.createElement('article');
      row.className = 'admin-audit-row';
      row.setAttribute('data-audit-action', String(entry.action || ''));

      var topRow = document.createElement('div');
      topRow.className = 'admin-audit-top';

      var actionBadge = document.createElement('span');
      actionBadge.className = 'admin-badge' + (entry.action === 'auto_hide' ? ' is-auto' : ' is-neutral');
      actionBadge.textContent = formatActionLabel(entry.action);
      topRow.appendChild(actionBadge);

      var timeSpan = document.createElement('span');
      timeSpan.className = 'admin-meta-time';
      timeSpan.textContent = formatKstDateTime(entry.at);
      topRow.appendChild(timeSpan);

      row.appendChild(topRow);

      var infoRow = document.createElement('div');
      infoRow.className = 'admin-meta-row';

      var actorSpan = document.createElement('span');
      actorSpan.textContent = '실행자: ' + String(entry.actorEmail || '-');
      infoRow.appendChild(actorSpan);

      if (entry.targetId !== null && entry.targetId !== undefined && entry.targetId !== '') {
        var dot = document.createElement('span');
        dot.setAttribute('aria-hidden', 'true');
        dot.textContent = '·';
        infoRow.appendChild(dot);

        var targetSpan = document.createElement('span');
        targetSpan.textContent = '대상 ID: ' + String(entry.targetId);
        infoRow.appendChild(targetSpan);
      }

      row.appendChild(infoRow);

      var detailStr = formatDetailValue(entry.detail);
      if (detailStr) {
        var detailP = document.createElement('p');
        detailP.className = 'admin-audit-detail';
        detailP.textContent = '내용: ' + detailStr;
        row.appendChild(detailP);
      }

      els.auditList.appendChild(row);
    });
  }

  function switchTab(tabName, options) {
    var opts = options || {};
    var nextTab = ADMIN_TABS.indexOf(tabName) !== -1 ? tabName : 'reports';
    state.activeTab = nextTab;

    els.tabButtons.forEach(function (btn) {
      var tab = btn.getAttribute('data-admin-tab');
      var active = tab === nextTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
      btn.tabIndex = active ? 0 : -1;
    });

    els.panelReports.classList.toggle('is-hidden', nextTab !== 'reports');
    els.panelHidden.classList.toggle('is-hidden', nextTab !== 'hidden');
    els.panelVideoReports.classList.toggle('is-hidden', nextTab !== 'video-reports');
    els.panelHiddenVideos.classList.toggle('is-hidden', nextTab !== 'hidden-videos');
    els.panelAudit.classList.toggle('is-hidden', nextTab !== 'audit');

    if (opts.focusTab) {
      var targetBtn = document.getElementById('tab-admin-' + nextTab);
      if (targetBtn) {
        targetBtn.focus();
      }
    }

    if (state.authorized) {
      reloadActiveTabData();
    }
  }

  /* ==================== 초기화 ==================== */

  function initAdmin() {
    els.loadingView.classList.remove('is-hidden');
    els.deniedView.classList.add('is-hidden');
    els.workspace.classList.add('is-hidden');
    els.refreshBtn.classList.add('is-hidden');

    adminRequest('GET', '/api/me').then(
      function (meRes) {
        var user = meRes && meRes.user ? meRes.user : null;
        if (!user) {
          showDenied(401);
          return;
        }
        if (!user.isAdmin) {
          showDenied(403);
          return;
        }
        state.user = user;
        return adminRequest('GET', '/api/admin/reports?status=open').then(
          function (repRes) {
            state.authorized = true;
            state.reports = repRes && Array.isArray(repRes.reports) ? repRes.reports : [];
            state.reportsLoading = false;
            state.reportsError = null;

            els.loadingView.classList.add('is-hidden');
            els.deniedView.classList.add('is-hidden');
            els.workspace.classList.remove('is-hidden');
            els.refreshBtn.classList.remove('is-hidden');
            els.actorEmail.textContent = user.email || '';
            els.actorEmail.classList.remove('is-hidden');

            renderReportsTab();
          }
        );
      }
    ).catch(function (err) {
      if (handlePossibleAuthError(err)) {
        return;
      }
      showDenied(err && err.status ? err.status : 0, err && err.message ? err.message : null);
    });
  }

  /* ==================== 이벤트 연결 ==================== */

  els.refreshBtn.addEventListener('click', handleRefreshVideos);
  els.reloadReportsBtn.addEventListener('click', loadReports);
  els.reloadHiddenBtn.addEventListener('click', loadHiddenComments);
  els.reloadVideoReportsBtn.addEventListener('click', loadVideoReports);
  els.reloadHiddenVideosBtn.addEventListener('click', loadHiddenVideos);
  els.reloadAuditBtn.addEventListener('click', loadAuditLogs);

  els.tabButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      switchTab(btn.getAttribute('data-admin-tab'));
    });
  });

  els.tablist.addEventListener('keydown', function (event) {
    var currentIdx = ADMIN_TABS.indexOf(state.activeTab);
    if (currentIdx === -1) {
      return;
    }
    var nextIdx = null;
    if (event.key === 'ArrowRight') {
      nextIdx = (currentIdx + 1) % ADMIN_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIdx = (currentIdx - 1 + ADMIN_TABS.length) % ADMIN_TABS.length;
    } else if (event.key === 'Home') {
      nextIdx = 0;
    } else if (event.key === 'End') {
      nextIdx = ADMIN_TABS.length - 1;
    }
    if (nextIdx !== null) {
      event.preventDefault();
      switchTab(ADMIN_TABS[nextIdx], { focusTab: true });
    }
  });

  initAdmin();
})();
