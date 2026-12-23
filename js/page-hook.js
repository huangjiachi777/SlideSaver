(function () {
  'use strict';

  if (window.__JMU_PPT_SAVER_HOOKED__) return;
  window.__JMU_PPT_SAVER_HOOKED__ = true;

  var MESSAGE_SOURCE = 'JMU_PPT_SAVER';
  var MATCHERS = [
    { type: 'PPT_LIST_CAPTURED', regex: /PrestudyTaskApi\/preStudyList/i },
    { type: 'TEST_STATUS_CAPTURED', regex: /TestpaperApi\/doSubmitStatus/i },
    { type: 'TEST_LIST_CAPTURED', regex: /TestpaperApi\/doSubjectList/i },
    { type: 'INTERACT_LIST_CAPTURED', regex: /InteractApi\/doStepSubjectList/i },
    { type: 'INTERACT_STATE_CAPTURED', regex: /InteractApi\/studentInteractpaperState/i },
    { type: 'TODO_LIST_CAPTURED', regex: /Futurev2\/Todo\/getTodoList/i },
    { type: 'HOME_DATA_CAPTURED', regex: /CourseListenerApi\/home/i },
    { type: 'COURSE_CONTENT_CAPTURED', regex: /FutureV2\/CourseMeans\/getCourseContent/i },
    { type: 'COURSEWARE_QUERY_CAPTURED', regex: /FutureV2\/Courseware\/query/i },
    {
      type: 'COURSES_CAPTURED',
      regex: /(Syllabus\/CourseCatalog\/listMyCoursesTree|CourseApi\/semesterCourseList|CourseApi\/semesterList|Futurev2\/HomeDashboard\/getTodayDashboard)/i
    },
    { type: 'SEMESTER_PREF_CAPTURED', regex: /CourseApi\/getCockpitSemesterPref/i }
  ];
  var TRACK_API_REGEX = /(PrestudyTaskApi|TestpaperApi|InteractApi|Todo|CourseMeans|Courseware|CourseListenerApi|CourseApi|HomeDashboard|CourseCatalog|UserApi|MessageApi)\//i;

  var caches = Object.create(null);
  var seenEndpoints = [];

  // Session-only in-memory API context (strictly inside MAIN-world closure; never persisted or posted out)
  var sessionApi = {
    origin: '',
    headers: Object.create(null),
    withCredentials: false,
    contentType: 'application/json;charset=UTF-8',
    semester: '',
    term: '',
    knownCourses: Object.create(null),
    templates: Object.create(null)
  };
  var syncInFlight = false;

  var FORBIDDEN_REPLAY_HEADERS = {
    host: 1,
    origin: 1,
    referer: 1,
    cookie: 1,
    'content-length': 1,
    'user-agent': 1,
    'accept-encoding': 1,
    connection: 1
  };

  function isKetangpaiHost(host) {
    var h = String(host || '').toLowerCase();
    return (
      h === 'ketangpai.com' ||
      h.endsWith('.ketangpai.com') ||
      h === 'ketangpai.cn' ||
      h.endsWith('.ketangpai.cn')
    );
  }

  function isTrustedPlatformApiUrl(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl) return false;
    try {
      var u = new URL(rawUrl, window.location.href);
      if (u.protocol !== 'https:' && u.protocol !== window.location.protocol) return false;
      if (u.username || u.password) return false;
      var host = u.hostname.toLowerCase();
      return (
        host === 'jmu.edu.cn' ||
        host.endsWith('.jmu.edu.cn') ||
        isKetangpaiHost(host)
      );
    } catch (e) {
      return false;
    }
  }

  function getCanonicalApiOriginForPage() {
    var pageHost = (window.location.hostname || '').toLowerCase();
    if (pageHost === 'kt.jmu.edu.cn') return 'https://ktopenapi.jmu.edu.cn';
    if (pageHost === 'ketangpai.cn' || pageHost.endsWith('.ketangpai.cn')) {
      return 'https://openapiv5.ketangpai.cn';
    }
    if (pageHost === 'ketangpai.com' || pageHost.endsWith('.ketangpai.com')) {
      return 'https://openapiv5.ketangpai.com';
    }
    return '';
  }

  function isExpectedApiOriginForPage(origin) {
    if (typeof origin !== 'string' || !origin) return false;
    try {
      var u = new URL(origin);
      if (u.protocol !== 'https:' && u.protocol !== window.location.protocol) return false;
      var apiHost = u.hostname.toLowerCase();
      var pageHost = (window.location.hostname || '').toLowerCase();
      if (pageHost === 'kt.jmu.edu.cn') {
        return apiHost === 'ktopenapi.jmu.edu.cn' || apiHost === 'kt.jmu.edu.cn';
      }
      if (isKetangpaiHost(pageHost)) {
        return isKetangpaiHost(apiHost);
      }
      return false;
    } catch (e) {
      return false;
    }
  }

  function getOriginContext(origin, createIfMissing) {
    if (!sessionApi.byOrigin) sessionApi.byOrigin = Object.create(null);
    if (!origin) return null;
    if (!sessionApi.byOrigin[origin] && createIfMissing) {
      sessionApi.byOrigin[origin] = {
        headers: Object.create(null),
        withCredentials: false,
        contentType: 'application/json;charset=UTF-8'
      };
    }
    return sessionApi.byOrigin[origin] || null;
  }

  function hasAuthHeader(headersMap) {
    if (!headersMap || typeof headersMap !== 'object') return false;
    var ks = Object.keys(headersMap);
    for (var i = 0; i < ks.length; i++) {
      var lower = ks[i].toLowerCase();
      if ((lower === 'token' || lower === 'authorization') && headersMap[ks[i]]) {
        return true;
      }
    }
    return false;
  }

  function recordSessionOriginAndHeaders(rawUrl, headersObj, withCreds) {
    if (!isTrustedPlatformApiUrl(rawUrl) || !TRACK_API_REGEX.test(rawUrl)) return;
    var origin = '';
    try {
      var u = new URL(rawUrl, window.location.href);
      origin = u.origin;
    } catch (e) {
      return;
    }
    if (!isExpectedApiOriginForPage(origin)) return;

    var ctx = getOriginContext(origin, true);
    if (typeof withCreds === 'boolean') {
      ctx.withCredentials = withCreds;
    }
    var capturedAuth = false;
    if (headersObj && typeof headersObj === 'object') {
      var keys = Object.keys(headersObj);
      for (var i = 0; i < keys.length; i++) {
        var name = keys[i];
        var val = headersObj[name];
        if (!name || val === undefined || val === null || val === '') continue;
        var lower = String(name).toLowerCase();
        if (FORBIDDEN_REPLAY_HEADERS[lower]) continue;
        if (lower === 'content-type') {
          ctx.contentType = String(val);
        } else {
          ctx.headers[name] = String(val);
          if (lower === 'token' || lower === 'authorization') capturedAuth = true;
        }
      }
    }

    // Only promote an origin to active API if it carried real auth OR is the platform's canonical API origin
    var canonicalOrigin = getCanonicalApiOriginForPage();
    if (capturedAuth || (origin === canonicalOrigin && (!sessionApi.origin || !hasAuthHeader(sessionApi.headers)))) {
      sessionApi.origin = origin;
      sessionApi.headers = ctx.headers;
      sessionApi.withCredentials = ctx.withCredentials;
      sessionApi.contentType = ctx.contentType;
    }
  }

  function recordBodyTemplate(rawUrl, body) {
    if (typeof rawUrl !== 'string' || typeof body !== 'string' || !body) return;
    var trimmed = body.trim();
    if (trimmed.charAt(0) !== '{') return;
    var key = '';
    if (/FutureV2\/CourseMeans\/getCourseContent/i.test(rawUrl)) key = 'getCourseContent';
    else if (/Futurev2\/Todo\/getTodoList/i.test(rawUrl)) key = 'getTodoList';
    else if (/Syllabus\/CourseCatalog\/listMyCoursesTree/i.test(rawUrl)) key = 'listMyCoursesTree';
    else if (/CourseApi\/semesterCourseList/i.test(rawUrl)) key = 'semesterCourseList';
    if (!key) return;
    try {
      var parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        var clean = Object.create(null);
        var ks = Object.keys(parsed);
        for (var i = 0; i < ks.length; i++) {
          var k = ks[i];
          if (/token|auth|pass|cookie|secret/i.test(k)) continue;
          clean[k] = parsed[k];
        }
        sessionApi.templates[key] = clean;
      }
    } catch (e) {
      // ignore non-JSON body
    }
  }

  function learnSessionMetadataFromPayload(type, payload) {
    if (!payload || typeof payload !== 'object') return;
    var d = payload.data !== undefined ? payload.data : payload;
    if (!d || typeof d !== 'object') return;

    // Learn current semester & term
    var semCtx =
      (d.current && typeof d.current === 'object' && d.current) ||
      (d.filterTerm && typeof d.filterTerm === 'object' && d.filterTerm) ||
      (d.semesterContext && typeof d.semesterContext === 'object' && d.semesterContext) ||
      null;
    if (semCtx) {
      if (semCtx.semester) sessionApi.semester = String(semCtx.semester);
      if (semCtx.term !== undefined && semCtx.term !== null && semCtx.term !== '') {
        sessionApi.term = String(semCtx.term);
      }
    }

    // Learn active enrolled student courses
    if (type === 'COURSES_CAPTURED' || type === 'TODO_LIST_CAPTURED') {
      var seen = [];
      function walkCourses(node, depth) {
        if (!node || typeof node !== 'object' || depth > 5) return;
        if (seen.indexOf(node) !== -1) return;
        seen.push(node);
        if (Array.isArray(node)) {
          for (var i = 0; i < node.length; i++) walkCourses(node[i], depth + 1);
          return;
        }
        var cid =
          (node.courseid != null && String(node.courseid).trim()) ||
          (node.courseId != null && String(node.courseId).trim()) ||
          (node.id != null && typeof node.coursename === 'string' && String(node.id).trim()) ||
          '';
        var cname =
          (typeof node.coursename === 'string' && node.coursename.trim()) ||
          (typeof node.courseName === 'string' && node.courseName.trim()) ||
          '';
        if (cid && cname && cname !== '课程活动') {
          var isActivity = node.contenttype != null || node.contentid != null || node.testpaperid != null;
          if (!isActivity) {
            if (
              (node.role === undefined || node.role === null || String(node.role) === '0') &&
              String(node.classending) !== '1' &&
              String(node.canvisit) !== '0'
            ) {
              sessionApi.knownCourses[cid] = {
                id: cid,
                name: cname,
                semester: node.semester != null ? String(node.semester) : '',
                term: node.term != null ? String(node.term) : ''
              };
            }
          } else if (!sessionApi.knownCourses[cid]) {
            sessionApi.knownCourses[cid] = { id: cid, name: cname, semester: '', term: '' };
          }
        }
        var ks = Object.keys(node);
        for (var k = 0; k < ks.length; k++) {
          var v = node[ks[k]];
          if (v && typeof v === 'object') walkCourses(v, depth + 1);
        }
      }
      walkCourses(d, 0);
    }
  }

  function sanitizeEndpoint(rawUrl) {
    if (typeof rawUrl !== 'string') return '';
    try {
      var u = new URL(rawUrl, window.location.href);
      return u.origin + u.pathname;
    } catch (e) {
      return rawUrl.split('?')[0];
    }
  }

  function recordSeenEndpoint(rawUrl) {
    if (typeof rawUrl !== 'string' || !TRACK_API_REGEX.test(rawUrl)) return;
    var clean = sanitizeEndpoint(rawUrl);
    if (clean && seenEndpoints.indexOf(clean) === -1) {
      seenEndpoints.push(clean);
      if (seenEndpoints.length > 30) {
        seenEndpoints.shift();
      }
    }
  }

  function matchCaptureType(url) {
    if (!url) return null;
    for (var i = 0; i < MATCHERS.length; i++) {
      if (MATCHERS[i].regex.test(url)) return MATCHERS[i].type;
    }
    return null;
  }

  var SAFE_REQ_META_KEYS = [
    'page', 'currentPage', 'pageNo', 'limit', 'pageSize', 'size',
    'contenttype', 'contentType', 'type', 'status', 'state',
    'is_finish', 'isFinish', 'finish', 'completed', 'tab', 'tabType', 'courseid', 'courseId', 'classid'
  ];

  function extractSafeRequestMeta(url, body) {
    var meta = Object.create(null);

    function pickFromObject(obj) {
      if (!obj || typeof obj !== 'object') return;
      for (var i = 0; i < SAFE_REQ_META_KEYS.length; i++) {
        var k = SAFE_REQ_META_KEYS[i];
        if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') {
          meta[k] = String(obj[k]);
        }
      }
    }

    if (typeof url === 'string' && url.indexOf('?') !== -1) {
      try {
        var u = new URL(url, window.location.href);
        u.searchParams.forEach(function (v, k) {
          if (SAFE_REQ_META_KEYS.indexOf(k) !== -1 && v !== '') {
            meta[k] = v;
          }
        });
      } catch (e) {
        // ignore invalid URL
      }
    }

    if (typeof body === 'string' && body) {
      var trimmed = body.trim();
      if (trimmed.charAt(0) === '{') {
        try {
          pickFromObject(JSON.parse(trimmed));
        } catch (e) {
          // ignore non-JSON body
        }
      } else if (trimmed.indexOf('=') !== -1) {
        try {
          new URLSearchParams(trimmed).forEach(function (v, k) {
            if (SAFE_REQ_META_KEYS.indexOf(k) !== -1 && v !== '') {
              meta[k] = v;
            }
          });
        } catch (e) {
          // ignore invalid form string
        }
      }
    } else if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
      body.forEach(function (v, k) {
        if (SAFE_REQ_META_KEYS.indexOf(k) !== -1 && v !== '') {
          meta[k] = v;
        }
      });
    }

    return meta;
  }

  function emitCapture(type, endpoint, payload, requestMeta) {
    learnSessionMetadataFromPayload(type, payload);
    var message = {
      source: MESSAGE_SOURCE,
      type: type,
      endpoint: sanitizeEndpoint(endpoint),
      pageUrl: window.location.href,
      capturedAt: Date.now(),
      seenEndpoints: seenEndpoints.slice(),
      requestMeta: requestMeta || null,
      payload: payload
    };

    caches[type] = message;

    try {
      window.postMessage(message, window.location.origin);
    } catch (e) {
      // Ignore postMessage failure on unexpected origins
    }
  }

  function handleResponseText(type, url, text, requestMeta) {
    if (!type || typeof text !== 'string' || !text) return;
    try {
      var parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object') {
        emitCapture(type, url, parsed, requestMeta);
      }
    } catch (e) {
      // Non-JSON response, ignore
    }
  }

  // 1. Hook XMLHttpRequest
  var XHR = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
  var origOpen = XHR ? XHR.open : null;
  var origSend = XHR ? XHR.send : null;
  var origSetRequestHeader = XHR ? XHR.setRequestHeader : null;
  if (XHR) {
    XHR.open = function (method, url) {
      this.__jmuPptUrl = typeof url === 'string' ? url : String(url || '');
      this.__jmuPptHeaders = Object.create(null);
      recordSeenEndpoint(this.__jmuPptUrl);
      return origOpen.apply(this, arguments);
    };

    if (origSetRequestHeader) {
      XHR.setRequestHeader = function (name, value) {
        try {
          if (this.__jmuPptHeaders && name) {
            this.__jmuPptHeaders[String(name)] = String(value);
          }
        } catch (e) {
          // safe ignore
        }
        return origSetRequestHeader.apply(this, arguments);
      };
    }

    XHR.send = function (body) {
      var selfXhr = this;
      recordSessionOriginAndHeaders(selfXhr.__jmuPptUrl, selfXhr.__jmuPptHeaders, Boolean(selfXhr.withCredentials));
      recordBodyTemplate(selfXhr.__jmuPptUrl, body);

      var captureType = matchCaptureType(selfXhr.__jmuPptUrl);
      if (captureType) {
        var reqMeta = extractSafeRequestMeta(selfXhr.__jmuPptUrl, body);
        selfXhr.addEventListener('load', function () {
          try {
            if (selfXhr.responseType === '' || selfXhr.responseType === 'text') {
              handleResponseText(captureType, selfXhr.__jmuPptUrl, selfXhr.responseText, reqMeta);
            } else if (selfXhr.responseType === 'json' && selfXhr.response) {
              emitCapture(captureType, selfXhr.__jmuPptUrl, selfXhr.response, reqMeta);
            }
          } catch (e) {
            // Safe ignore
          }
        });
      }
      return origSend.apply(this, arguments);
    };
  }

  // 2. Hook window.fetch
  var origFetch = typeof window.fetch === 'function' ? window.fetch : null;
  if (origFetch) {
    window.fetch = function (input, init) {
      var url = '';
      try {
        if (typeof input === 'string') {
          url = input;
        } else if (input && typeof input.url === 'string') {
          url = input.url;
        } else if (input instanceof URL) {
          url = input.href;
        }
      } catch (e) {
        url = '';
      }

      // Observe platform API headers/body template in memory
      try {
        var hdrMap = Object.create(null);
        var rawHdrs = (init && init.headers) || (input && input.headers) || null;
        if (rawHdrs) {
          if (typeof Headers !== 'undefined' && rawHdrs instanceof Headers) {
            rawHdrs.forEach(function (v, k) { hdrMap[k] = v; });
          } else if (Array.isArray(rawHdrs)) {
            for (var hi = 0; hi < rawHdrs.length; hi++) {
              if (rawHdrs[hi] && rawHdrs[hi].length >= 2) hdrMap[String(rawHdrs[hi][0])] = String(rawHdrs[hi][1]);
            }
          } else if (typeof rawHdrs === 'object') {
            var hks = Object.keys(rawHdrs);
            for (var hk = 0; hk < hks.length; hk++) hdrMap[hks[hk]] = String(rawHdrs[hks[hk]]);
          }
        }
        var withCreds = Boolean(init && init.credentials === 'include');
        recordSessionOriginAndHeaders(url, hdrMap, withCreds);
        if (init && typeof init.body === 'string') {
          recordBodyTemplate(url, init.body);
        }
      } catch (e) {
        // safe ignore
      }

      recordSeenEndpoint(url);
      var promise = origFetch.apply(this, arguments);
      var captureType = matchCaptureType(url);

      if (captureType) {
        var fetchReqMeta = extractSafeRequestMeta(url, init && init.body);
        promise
          .then(function (response) {
            if (!response || typeof response.clone !== 'function') return;
            response
              .clone()
              .text()
              .then(function (text) {
                handleResponseText(captureType, url, text, fetchReqMeta);
              })
              .catch(function () {});
          })
          .catch(function () {});
      }

      return promise;
    };
  }

  // ==================== User-Triggered Read-Only Full DDL Sync ====================
  function postSyncMessage(type, data) {
    try {
      window.postMessage(
        Object.assign({ source: MESSAGE_SOURCE, type: type }, data || {}),
        window.location.origin
      );
    } catch (e) {
      // safe ignore
    }
  }

  function readFallbackToken() {
    try {
      var raw = window.localStorage ? window.localStorage.getItem('userInfo') : '';
      if (raw) {
        var info = JSON.parse(raw);
        if (info && typeof info.token === 'string' && info.token.trim()) {
          return info.token.trim();
        }
      }
    } catch (e) {
      // safe ignore
    }
    try {
      var m = (document.cookie || '').match(/(?:^|;\s*)token=([^;]+)/);
      if (m && m[1]) {
        return decodeURIComponent(m[1]).trim();
      }
    } catch (e) {
      // safe ignore
    }
    return '';
  }

  function ensureSessionApiContext() {
    var canonicalOrigin = getCanonicalApiOriginForPage();
    if (!sessionApi.origin || !isExpectedApiOriginForPage(sessionApi.origin)) {
      sessionApi.origin = canonicalOrigin;
    }
    if (!sessionApi.origin) return false;

    var ctx = getOriginContext(sessionApi.origin, true);
    // Fallback token from page storage/cookie is strictly bound to the platform's exact canonical API origin
    if (!hasAuthHeader(ctx.headers) && canonicalOrigin && sessionApi.origin === canonicalOrigin) {
      var fbToken = readFallbackToken();
      if (fbToken) {
        ctx.headers['token'] = fbToken;
      }
    }
    sessionApi.headers = ctx.headers;
    sessionApi.withCredentials = ctx.withCredentials;
    sessionApi.contentType = ctx.contentType;
    return true;
  }

  function postPlatformApi(apiPath, bodyObj) {
    return new Promise(function (resolve) {
      if (!ensureSessionApiContext()) {
        resolve({ ok: false, error: 'NO_SESSION' });
        return;
      }
      var targetOrigin = sessionApi.origin;
      var ctx = getOriginContext(targetOrigin, false);
      var fullUrl = targetOrigin + apiPath;
      if (!ctx || !isTrustedPlatformApiUrl(fullUrl) || !isExpectedApiOriginForPage(targetOrigin)) {
        resolve({ ok: false, error: 'UNTRUSTED_ORIGIN' });
        return;
      }

      var isForm = /application\/x-www-form-urlencoded/i.test(ctx.contentType || '');
      var payloadStr = '';
      if (isForm) {
        var params = new URLSearchParams();
        var bks = Object.keys(bodyObj || {});
        for (var bi = 0; bi < bks.length; bi++) {
          var bv = bodyObj[bks[bi]];
          if (bv === undefined || bv === null) continue;
          params.set(bks[bi], typeof bv === 'object' ? JSON.stringify(bv) : String(bv));
        }
        payloadStr = params.toString();
      } else {
        payloadStr = JSON.stringify(bodyObj || {});
      }

      var headers = Object.create(null);
      var hKeys = Object.keys(ctx.headers);
      for (var i = 0; i < hKeys.length; i++) {
        headers[hKeys[i]] = ctx.headers[hKeys[i]];
      }
      headers['Content-Type'] = isForm ? 'application/x-www-form-urlencoded;charset=UTF-8' : 'application/json;charset=UTF-8';
      if (!headers['Accept'] && !headers['accept']) {
        headers['Accept'] = 'application/json, text/plain, */*';
      }

      if (origFetch) {
        var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        var timer = controller ? setTimeout(function () { controller.abort(); }, 12000) : null;
        origFetch(fullUrl, {
          method: 'POST',
          headers: headers,
          credentials: ctx.withCredentials ? 'include' : 'omit',
          redirect: 'error',
          body: payloadStr,
          signal: controller ? controller.signal : undefined
        })
          .then(function (resp) {
            if (timer) clearTimeout(timer);
            if (!resp || !resp.ok) {
              resolve({ ok: false, status: resp ? resp.status : 0 });
              return;
            }
            return resp.text().then(function (txt) {
              try {
                var json = JSON.parse(txt);
                resolve({ ok: true, status: resp.status, json: json });
              } catch (e) {
                resolve({ ok: false, status: resp.status, error: 'INVALID_JSON' });
              }
            });
          })
          .catch(function () {
            if (timer) clearTimeout(timer);
            resolve({ ok: false, status: 0, error: 'NETWORK_ERROR' });
          });
        return;
      }

      // Fallback to raw XHR if fetch unavailable
      if (XHR && origOpen && origSend) {
        try {
          var xhr = new window.XMLHttpRequest();
          origOpen.call(xhr, 'POST', fullUrl, true);
          xhr.timeout = 12000;
          xhr.withCredentials = Boolean(sessionApi.withCredentials);
          if (origSetRequestHeader) {
            var xKeys = Object.keys(headers);
            for (var xi = 0; xi < xKeys.length; xi++) {
              origSetRequestHeader.call(xhr, xKeys[xi], headers[xKeys[xi]]);
            }
          }
          xhr.onload = function () {
            if (xhr.status >= 200 && xhr.status < 300) {
              try {
                resolve({ ok: true, status: xhr.status, json: JSON.parse(xhr.responseText || '{}') });
                return;
              } catch (e) {
                // fall through
              }
            }
            resolve({ ok: false, status: xhr.status });
          };
          xhr.onerror = function () { resolve({ ok: false, status: 0, error: 'NETWORK_ERROR' }); };
          xhr.ontimeout = function () { resolve({ ok: false, status: 0, error: 'TIMEOUT' }); };
          origSend.call(xhr, payloadStr);
        } catch (e) {
          resolve({ ok: false, status: 0, error: 'XHR_ERROR' });
        }
        return;
      }

      resolve({ ok: false, error: 'NO_TRANSPORT' });
    });
  }

  function extractCoursesFromPayload(payload) {
    var byId = Object.create(null);
    if (!payload || typeof payload !== 'object') return byId;
    var d = payload.data !== undefined ? payload.data : payload;
    var seen = [];

    function visit(node, depth) {
      if (!node || typeof node !== 'object' || depth > 5) return;
      if (seen.indexOf(node) !== -1) return;
      seen.push(node);

      if (Array.isArray(node)) {
        for (var i = 0; i < node.length; i++) visit(node[i], depth + 1);
        return;
      }

      var cid =
        (node.courseid != null && String(node.courseid).trim()) ||
        (node.courseId != null && String(node.courseId).trim()) ||
        (node.id != null && typeof node.coursename === 'string' && String(node.id).trim()) ||
        '';
      var cname =
        (typeof node.coursename === 'string' && node.coursename.trim()) ||
        (typeof node.courseName === 'string' && node.courseName.trim()) ||
        '';

      if (cid && cname && cname !== '课程活动') {
        var isActivity = node.contenttype != null || node.contentid != null || node.testpaperid != null;
        if (!isActivity) {
          if (
            (node.role === undefined || node.role === null || String(node.role) === '0') &&
            String(node.classending) !== '1' &&
            String(node.canvisit) !== '0'
          ) {
            byId[cid] = {
              id: cid,
              name: cname,
              semester: node.semester != null ? String(node.semester) : '',
              term: node.term != null ? String(node.term) : ''
            };
          }
        }
      }

      var ks = Object.keys(node);
      for (var k = 0; k < ks.length; k++) {
        var v = node[ks[k]];
        if (v && typeof v === 'object') visit(v, depth + 1);
      }
    }

    visit(d, 0);
    return byId;
  }

  function runPool(items, limit, worker) {
    return new Promise(function (resolve) {
      if (!items.length) {
        resolve([]);
        return;
      }
      var results = new Array(items.length);
      var idx = 0;
      var active = 0;
      var finished = 0;

      function next() {
        while (active < limit && idx < items.length) {
          (function (curIdx) {
            active++;
            Promise.resolve(worker(items[curIdx], curIdx))
              .then(function (r) { results[curIdx] = r; })
              .catch(function () { results[curIdx] = null; })
              .then(function () {
                active--;
                finished++;
                if (finished === items.length) {
                  resolve(results);
                } else {
                  next();
                }
              });
          })(idx++);
        }
      }
      next();
    });
  }

  async function runControlledDdlSync(req) {
    if (syncInFlight) return;
    if (!sessionApi.origin) {
      postSyncMessage('DDL_SYNC_RESULT', {
        ok: false,
        error: '尚未获取到当前页面会话，请先刷新一次网页后再点同步'
      });
      return;
    }

    syncInFlight = true;
    try {
      postSyncMessage('DDL_SYNC_PROGRESS', { text: '获取课程列表...' });

      // Step 1: Resolve active semester preference if not yet known
      if (!sessionApi.semester) {
        var prefRes = await postPlatformApi('/CourseApi/getCockpitSemesterPref', {
          reqtimestamp: Date.now()
        });
        if (prefRes.ok && prefRes.json) {
          learnSessionMetadataFromPayload('SEMESTER_PREF_CAPTURED', prefRes.json);
        }
      }

      // Step 2: Fetch active enrolled student courses
      var courseMap = Object.create(null);
      function mergeCourseMap(src) {
        if (!src || typeof src !== 'object') return;
        var ks = Object.keys(src);
        for (var i = 0; i < ks.length; i++) {
          var c = src[ks[i]];
          if (!c || !c.id) continue;
          if (!courseMap[c.id] || (c.name && !courseMap[c.id].name)) {
            courseMap[c.id] = { id: String(c.id), name: String(c.name || '') };
          }
        }
      }

      // Seed with passively observed active courses & caller-known courses
      mergeCourseMap(sessionApi.knownCourses);
      var seedCourses = req && Array.isArray(req.seedCourses) ? req.seedCourses : [];
      for (var si = 0; si < seedCourses.length; si++) {
        var sc = seedCourses[si];
        if (sc && sc.id) {
          mergeCourseMap((function () { var o = {}; o[sc.id] = sc; return o; })());
        }
      }

      var treeBody = Object.assign(
        {},
        sessionApi.templates.listMyCoursesTree || {},
        sessionApi.semester ? { semester: sessionApi.semester, term: sessionApi.term || '' } : {},
        { reqtimestamp: Date.now() }
      );
      var treeRes = await postPlatformApi('/Syllabus/CourseCatalog/listMyCoursesTree', treeBody);
      var fetchedCoursesCount = 0;
      if (treeRes.ok && treeRes.json && treeRes.json.status !== 0) {
        learnSessionMetadataFromPayload('COURSES_CAPTURED', treeRes.json);
        var fromTree = extractCoursesFromPayload(treeRes.json);
        fetchedCoursesCount = Object.keys(fromTree).length;
        mergeCourseMap(fromTree);
      }

      if (fetchedCoursesCount === 0) {
        var semBody = Object.assign(
          { isstudy: '1', search: '' },
          sessionApi.templates.semesterCourseList || {},
          sessionApi.semester ? { semester: sessionApi.semester, term: sessionApi.term || '' } : {},
          { reqtimestamp: Date.now() }
        );
        var semRes = await postPlatformApi('/CourseApi/semesterCourseList', semBody);
        if (semRes.ok && semRes.json && semRes.json.status !== 0) {
          learnSessionMetadataFromPayload('COURSES_CAPTURED', semRes.json);
          var fromSem = extractCoursesFromPayload(semRes.json);
          mergeCourseMap(fromSem);
        }
      }

      // Step 3: Pull filtered getTodoList for actionable types ONLY (4=作业, 6=测试, 3=互动答题)
      postSyncMessage('DDL_SYNC_PROGRESS', { text: '校准官方待办...' });
      var todoEntries = [];
      var todoTypes = ['4', '6', '3'];
      var todoComplete = true;

      for (var ti = 0; ti < todoTypes.length; ti++) {
        var tType = todoTypes[ti];
        for (var tp = 1; tp <= 3; tp++) {
          var todoBody = Object.assign(
            { page: tp, limit: 50, type: tType, classid: '' },
            sessionApi.templates.getTodoList || {},
            { page: tp, limit: 50, type: tType, classid: '', reqtimestamp: Date.now() }
          );
          var tRes = await postPlatformApi('/Futurev2/Todo/getTodoList', todoBody);
          if (!tRes.ok || !tRes.json || tRes.json.status === 0) {
            todoComplete = false;
            break;
          }
          var td = tRes.json.data || {};
          var tList = Array.isArray(td.list) ? td.list : (Array.isArray(td) ? td : []);
          for (var lj = 0; lj < tList.length; lj++) {
            var item = tList[lj];
            if (!item || typeof item !== 'object') continue;
            todoEntries.push(item);
            if (item.courseid && item.coursename) {
              mergeCourseMap((function () {
                var o = {};
                o[String(item.courseid)] = { id: String(item.courseid), name: String(item.coursename).trim() };
                return o;
              })());
            }
          }
          var tPageTotal = Number(td.pageTotal || 1);
          if (isNaN(tPageTotal) || tp >= tPageTotal || tList.length === 0) break;
          if (tp === 3 && tPageTotal > 3) todoComplete = false;
        }
      }

      // Step 4: Scan each active course's 作业(4), 测试(6), 互动答题(3) via getCourseContent (concurrency 3)
      var courseList = Object.keys(courseMap).map(function (k) { return courseMap[k]; }).slice(0, 25);
      var courseSnapshots = [];
      var failedCourses = 0;
      var doneCourses = 0;

      if (courseList.length > 0) {
        postSyncMessage('DDL_SYNC_PROGRESS', {
          done: 0,
          total: courseList.length,
          text: '同步中 0/' + courseList.length + ' 门课...'
        });

        await runPool(courseList, 3, async function (course) {
          var types = [4, 6, 3];
          var anyFailed = false;
          for (var ci = 0; ci < types.length; ci++) {
            var ct = types[ci];
            var allItems = [];
            var okType = true;
            var completeType = true;

            for (var cp = 1; cp <= 2; cp++) {
              var ccBody = Object.assign(
                {
                  courseid: course.id,
                  courserole: 0,
                  contenttype: ct,
                  dirid: 0,
                  lessonlink: [],
                  desc: 3,
                  page: cp,
                  limit: 50
                },
                sessionApi.templates.getCourseContent || {},
                {
                  courseid: course.id,
                  courserole: 0,
                  contenttype: ct,
                  dirid: 0,
                  page: cp,
                  limit: 50,
                  reqtimestamp: Date.now()
                }
              );
              var cRes = await postPlatformApi('/FutureV2/CourseMeans/getCourseContent', ccBody);
              if (!cRes.ok || !cRes.json || cRes.json.status === 0) {
                okType = false;
                completeType = false;
                anyFailed = true;
                break;
              }
              var cd = cRes.json.data || {};
              var cList = Array.isArray(cd.list) ? cd.list : (Array.isArray(cd) ? cd : []);
              for (var k = 0; k < cList.length; k++) {
                allItems.push(cList[k]);
              }
              var cPageTotal = Number(cd.pageTotal || 1);
              if (isNaN(cPageTotal) || cp >= cPageTotal || cList.length === 0) break;
              if (cp === 2 && cPageTotal > 2) completeType = false;
            }

            if (okType) {
              courseSnapshots.push({
                courseId: course.id,
                courseName: course.name,
                contentType: String(ct),
                complete: completeType,
                list: allItems
              });
            }
          }

          if (anyFailed) failedCourses++;
          doneCourses++;
          postSyncMessage('DDL_SYNC_PROGRESS', {
            done: doneCourses,
            total: courseList.length,
            text: '同步中 ' + doneCourses + '/' + courseList.length + ' 门课...'
          });
        });
      }

      var courseNamesOut = Object.create(null);
      for (var cn = 0; cn < courseList.length; cn++) {
        if (courseList[cn].id && courseList[cn].name) {
          courseNamesOut[courseList[cn].id] = courseList[cn].name;
        }
      }

      postSyncMessage('DDL_SYNC_RESULT', {
        ok: courseList.length > 0 || todoEntries.length > 0 || todoComplete,
        error: courseList.length === 0 && !todoComplete ? '未读取到课程或待办，请确认已登录并刷新页面重试' : '',
        coursesScanned: courseList.length,
        failedCourses: failedCourses,
        courseNames: courseNamesOut,
        todoEntries: todoEntries,
        todoComplete: todoComplete,
        courseSnapshots: courseSnapshots,
        syncedAt: Date.now()
      });
    } catch (e) {
      postSyncMessage('DDL_SYNC_RESULT', {
        ok: false,
        error: '同步过程中发生异常，请刷新页面后重试'
      });
    } finally {
      syncInFlight = false;
    }
  }

  // ==================== User-Triggered Read-Only Resource Fetching ====================
  function normalizeResourceContentTypes(rawTypes, dirid) {
    var list = [];
    var seen = Object.create(null);
    function addType(v) {
      var s = String(v || '').trim();
      if (!s || seen[s]) return;
      seen[s] = true;
      list.push(s);
    }
    if (Array.isArray(rawTypes)) {
      for (var i = 0; i < rawTypes.length; i++) addType(rawTypes[i]);
    } else if (typeof rawTypes === 'string' && rawTypes.trim()) {
      var parts = rawTypes.split(',');
      for (var p = 0; p < parts.length; p++) addType(parts[p]);
    }
    if (!list.length || (dirid && String(dirid) !== '0')) {
      addType('2');
      addType('8');
    }
    return list;
  }

  async function runResourceListFetch(req) {
    var requestId = req && req.requestId ? String(req.requestId) : '';
    var courseId = req && req.courseId ? String(req.courseId).trim() : '';
    if (!courseId) {
      postSyncMessage('RESOURCE_LIST_RESULT', {
        requestId: requestId,
        ok: false,
        items: [],
        error: '未识别到课程编号（courseid）'
      });
      return;
    }

    ensureSessionApiContext();
    if (!sessionApi.origin) {
      postSyncMessage('RESOURCE_LIST_RESULT', {
        requestId: requestId,
        ok: false,
        items: [],
        error: '尚未获取到登录会话，请先刷新一次网页后再试'
      });
      return;
    }

    var dirid = req && req.dirid ? req.dirid : 0;
    var courserole = Number((req && req.courserole) || 0);
    var contentTypes = normalizeResourceContentTypes(req && req.contentTypes, dirid);
    var allItems = [];
    var page = 1;
    var pageTotal = 1;
    var maxPages = 50;

    try {
      do {
        var res = await postPlatformApi('/FutureV2/CourseMeans/getCourseContent', {
          courseid: courseId,
          contenttype: contentTypes,
          dirid: dirid || 0,
          lessonlink: [],
          sort: [],
          page: page,
          limit: 50,
          desc: 3,
          courserole: courserole,
          vtr_type: '',
          reqtimestamp: Date.now()
        });

        if (!res.ok || !res.json) {
          postSyncMessage('RESOURCE_LIST_RESULT', {
            requestId: requestId,
            ok: false,
            items: allItems,
            error: res.status === 401 ? '登录会话已失效，请重新登录后再试' : '拉取课程资料列表失败'
          });
          return;
        }

        if (res.json.status !== 1) {
          postSyncMessage('RESOURCE_LIST_RESULT', {
            requestId: requestId,
            ok: false,
            items: allItems,
            error: res.json.message || '接口返回异常，请确认已登录当前课程'
          });
          return;
        }

        var d = res.json.data || {};
        pageTotal = Math.max(1, Number(d.pageTotal || 1) || 1);
        var list = Array.isArray(d.list) ? d.list : (Array.isArray(d) ? d : []);
        for (var i = 0; i < list.length; i++) {
          allItems.push(list[i]);
        }

        postSyncMessage('RESOURCE_LIST_PROGRESS', {
          requestId: requestId,
          page: page,
          pageTotal: pageTotal,
          count: allItems.length
        });

        page++;
        if (list.length === 0) break;
      } while (page <= pageTotal && page <= maxPages);

      var truncated = pageTotal > maxPages;
      postSyncMessage('RESOURCE_LIST_RESULT', {
        requestId: requestId,
        ok: true,
        items: allItems,
        pageTotal: pageTotal,
        fetchedPages: Math.min(page - 1, pageTotal),
        truncated: truncated,
        error: ''
      });
    } catch (e) {
      postSyncMessage('RESOURCE_LIST_RESULT', {
        requestId: requestId,
        ok: false,
        items: [],
        error: '拉取课程资料时发生网络异常，请刷新页面后重试'
      });
    }
  }

  async function runResourceDetailFetch(req) {
    var requestId = req && req.requestId ? String(req.requestId) : '';
    var courseId = req && req.courseId ? String(req.courseId).trim() : '';
    var resourceId = req && req.resourceId ? String(req.resourceId).trim() : '';
    if (!courseId || !resourceId) {
      postSyncMessage('RESOURCE_DETAIL_RESULT', {
        requestId: requestId,
        ok: false,
        item: null,
        error: '缺少课程编号或资料编号'
      });
      return;
    }

    ensureSessionApiContext();
    if (!sessionApi.origin) {
      postSyncMessage('RESOURCE_DETAIL_RESULT', {
        requestId: requestId,
        ok: false,
        item: null,
        error: '尚未获取到登录会话，请先刷新一次网页后再试'
      });
      return;
    }

    try {
      var res = await postPlatformApi('/FutureV2/Courseware/query', {
        courseid: courseId,
        id: resourceId,
        type: String((req && req.type) || '2'),
        courserole: Number((req && req.courserole) || 0),
        reqtimestamp: Date.now()
      });

      if (!res.ok || !res.json) {
        postSyncMessage('RESOURCE_DETAIL_RESULT', {
          requestId: requestId,
          ok: false,
          item: null,
          error: res.status === 401 ? '登录会话已失效，请重新登录后再试' : '拉取资料详情失败'
        });
        return;
      }

      if (res.json.status !== 1) {
        postSyncMessage('RESOURCE_DETAIL_RESULT', {
          requestId: requestId,
          ok: false,
          item: null,
          error: res.json.message || '资料详情接口返回异常'
        });
        return;
      }

      postSyncMessage('RESOURCE_DETAIL_RESULT', {
        requestId: requestId,
        ok: true,
        item: res.json.data || null,
        error: ''
      });
    } catch (e) {
      postSyncMessage('RESOURCE_DETAIL_RESULT', {
        requestId: requestId,
        ok: false,
        item: null,
        error: '拉取资料详情时发生网络异常'
      });
    }
  }

  // 3. Respond to cache replay & user-triggered sync requests from isolated content script
  window.addEventListener('message', function (event) {
    if (event.source !== window || event.origin !== window.location.origin) return;
    var msg = event.data;
    if (!msg || msg.source !== MESSAGE_SOURCE) return;

    if (msg.type === 'REQUEST_CACHE') {
      var sentAny = false;
      var keys = Object.keys(caches);
      for (var i = 0; i < keys.length; i++) {
        var cached = caches[keys[i]];
        if (cached && cached.pageUrl === window.location.href) {
          window.postMessage(cached, window.location.origin);
          sentAny = true;
        }
      }
      if (!sentAny) {
        window.postMessage(
          {
            source: MESSAGE_SOURCE,
            type: 'HOOK_STATUS',
            pageUrl: window.location.href,
            seenEndpoints: seenEndpoints.slice()
          },
          window.location.origin
        );
      }
    } else if (msg.type === 'REQUEST_DDL_SYNC') {
      runControlledDdlSync(msg);
    } else if (msg.type === 'REQUEST_COURSE_RESOURCES') {
      runResourceListFetch(msg);
    } else if (msg.type === 'REQUEST_RESOURCE_DETAIL') {
      runResourceDetailFetch(msg);
    }
  });
})();
