(function (root) {
  'use strict';

  var WIDGET_ID = 'jmu-resource-widget';
  var PANEL_ID = 'jmu-resource-panel';
  var MAX_INPAGE_BLOB_BYTES = 80 * 1024 * 1024;
  var RESOLVE_CONCURRENCY = 3;

  var bridge = null;
  var reqSeq = 0;
  var pendingReqs = Object.create(null);

  var rState = {
    isOpen: false,
    isMinimized: false,
    isExtracting: false,
    isBatchRunning: false,
    mode: 'none', // 'course' | 'resource' | 'none'
    courseId: '',
    resourceId: '',
    courseName: '',
    navPath: [], // [{ id, name }]
    items: [],
    selected: Object.create(null),
    searchQuery: '',
    statusText: '点击「提取」获取当前页面课程资料',
    progressPct: 0,
    lastLoadedKey: '',
    lastError: '',
    customPos: null, // { left, top } after user drag
    extractRunId: 0,
    batchRunId: 0,
    activeBatchId: 0,
    downloadingKeys: Object.create(null)
  };

  var passiveDetailCache = {
    courseId: '',
    resourceId: '',
    item: null,
    capturedAt: 0
  };

  function getHub() {
    return globalThis.SlideSaverResource || null;
  }

  function toast(msg, isError) {
    if (bridge && typeof bridge.showToast === 'function') {
      bridge.showToast(msg, Boolean(isError));
    }
  }

  function sleep(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function createSvgIcon(paths, size) {
    var s = size || 14;
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(s));
    svg.setAttribute('height', String(s));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.9');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < paths.length; i++) {
      var spec = paths[i];
      var el = document.createElementNS(ns, spec[0]);
      var attrs = spec[1];
      var ks = Object.keys(attrs);
      for (var k = 0; k < ks.length; k++) {
        el.setAttribute(ks[k], attrs[ks[k]]);
      }
      svg.appendChild(el);
    }
    return svg;
  }

  var ICON_SPECS = {
    folder: [
      ['path', { d: 'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z' }]
    ],
    folderOpen: [
      ['path', { d: 'm6 14 1.45-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.55 6a2 2 0 0 1-1.94 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2' }]
    ],
    download: [
      ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
      ['polyline', { points: '7 10 12 15 17 10' }],
      ['line', { x1: '12', y1: '15', x2: '12', y2: '3' }]
    ],
    copy: [
      ['rect', { width: '13', height: '13', x: '9', y: '9', rx: '2' }],
      ['path', { d: 'M5 15V5a2 2 0 0 1 2-2h10' }]
    ],
    external: [
      ['path', { d: 'M15 3h6v6' }],
      ['path', { d: 'M10 14 21 3' }],
      ['path', { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' }]
    ],
    refresh: [
      ['path', { d: 'M21 12a9 9 0 1 1-2.64-6.36' }],
      ['path', { d: 'M21 3v6h-6' }]
    ],
    search: [
      ['circle', { cx: '11', cy: '11', r: '8' }],
      ['path', { d: 'm21 21-4.3-4.3' }]
    ],
    back: [
      ['path', { d: 'm12 19-7-7 7-7' }],
      ['path', { d: 'M19 12H5' }]
    ],
    layers: [
      ['path', { d: 'm12 2 9 5-9 5-9-5 9-5Z' }],
      ['path', { d: 'm3 12 9 5 9-5' }],
      ['path', { d: 'm3 17 9 5 9-5' }]
    ]
  };

  function iconEl(name, size) {
    return createSvgIcon(ICON_SPECS[name] || ICON_SPECS.folder, size || 14);
  }

  function isAvailableOnCurrentPage() {
    var hub = getHub();
    if (!hub) return false;
    if (document.querySelector('.view-classroom, .studentTestDetail-testpaper-view')) {
      return false;
    }
    return hub.getResourcePageMode(window.location.href) !== 'none';
  }

  function getCurrentContextKey() {
    var hub = getHub();
    if (!hub) return '';
    var info = hub.parsePageParams(window.location.href);
    var mode = hub.getResourcePageMode(window.location.href);
    var dirId = rState.navPath.length ? rState.navPath[rState.navPath.length - 1].id : '0';
    return mode + '|' + info.courseid + '|' + (mode === 'resource' ? info.id : dirId);
  }

  function getCurrentDirId() {
    return rState.navPath.length ? rState.navPath[rState.navPath.length - 1].id : 0;
  }

  function selectedIndices() {
    var out = [];
    for (var i = 0; i < rState.items.length; i++) {
      if (rState.selected[i]) out.push(i);
    }
    return out;
  }

  function clearSelection() {
    rState.selected = Object.create(null);
  }

  // ==================== Page-Hook Bridge Requests ====================
  function requestHook(type, payload, onProgress) {
    return new Promise(function (resolve) {
      var requestId = 'res_' + (++reqSeq) + '_' + Date.now();
      var IDLE_TIMEOUT_MS = 25000;

      function onTimeout() {
        delete pendingReqs[requestId];
        resolve({ ok: false, error: '请求超时，请刷新页面后重试' });
      }

      var entry = {
        resolve: resolve,
        onProgress: onProgress || null,
        timer: setTimeout(onTimeout, IDLE_TIMEOUT_MS),
        resetTimer: function () {
          clearTimeout(entry.timer);
          entry.timer = setTimeout(onTimeout, IDLE_TIMEOUT_MS);
        }
      };
      pendingReqs[requestId] = entry;

      try {
        window.postMessage(
          Object.assign({ source: 'JMU_PPT_SAVER', type: type, requestId: requestId }, payload || {}),
          window.location.origin
        );
      } catch (e) {
        clearTimeout(entry.timer);
        delete pendingReqs[requestId];
        resolve({ ok: false, error: '无法与当前页面通信，请刷新后重试' });
      }
    });
  }

  function fetchCourseItemsFromHook(paramsInfo, dirid, onProgress) {
    return requestHook(
      'REQUEST_COURSE_RESOURCES',
      {
        courseId: paramsInfo.courseid,
        courserole: paramsInfo.courserole || '0',
        dirid: dirid || 0,
        contentTypes: ['2', '8']
      },
      onProgress
    );
  }

  function fetchResourceDetailFromHook(paramsInfo) {
    return requestHook('REQUEST_RESOURCE_DETAIL', {
      courseId: paramsInfo.courseid,
      resourceId: paramsInfo.id,
      type: paramsInfo.type || '2',
      courserole: paramsInfo.courserole || '0'
    });
  }

  // ==================== Preview Resolution & Downloading ====================
  function resolvePreviewViaBackground(url) {
    return new Promise(function (resolve) {
      if (!chrome || !chrome.runtime || !chrome.runtime.sendMessage) {
        resolve({ ok: false, error: '扩展后台不可用' });
        return;
      }
      chrome.runtime.sendMessage({ action: 'RESOLVE_RESOURCE_PREVIEW', url: url }, function (resp) {
        if (chrome.runtime.lastError || !resp) {
          resolve({ ok: false, error: '后台解析通信失败' });
          return;
        }
        resolve(resp);
      });
    });
  }

  function fetchFileViaBackground(url) {
    return new Promise(function (resolve) {
      if (!chrome || !chrome.runtime || !chrome.runtime.sendMessage) {
        resolve({ ok: false, error: '扩展后台不可用' });
        return;
      }
      chrome.runtime.sendMessage({ action: 'FETCH_RESOURCE_FILE', url: url }, function (resp) {
        if (chrome.runtime.lastError || !resp) {
          resolve({ ok: false, error: '后台下载通信失败' });
          return;
        }
        resolve(resp);
      });
    });
  }

  async function readResponseTextLimited(res, maxBytes) {
    if (!res || !res.body || typeof res.body.getReader !== 'function') {
      var full = await res.text();
      return full.length > maxBytes ? full.slice(0, maxBytes) : full;
    }
    var reader = res.body.getReader();
    var chunks = [];
    var total = 0;
    try {
      while (true) {
        var step = await reader.read();
        if (step.done) break;
        var chunk = step.value;
        if (!chunk || !chunk.byteLength) continue;
        if (total + chunk.byteLength > maxBytes) {
          if (total < maxBytes) {
            chunks.push(chunk.subarray(0, maxBytes - total));
            total = maxBytes;
          }
          try { await reader.cancel(); } catch (e) {}
          break;
        }
        chunks.push(chunk);
        total += chunk.byteLength;
      }
    } finally {
      try { reader.releaseLock(); } catch (e) {}
    }
    var merged = new Uint8Array(total);
    var offset = 0;
    for (var i = 0; i < chunks.length; i++) {
      merged.set(chunks[i], offset);
      offset += chunks[i].byteLength;
    }
    return new TextDecoder('utf-8').decode(merged);
  }

  async function resolvePreviewInPage(url) {
    var hub = getHub();
    try {
      var parsed = new URL(url, window.location.href);
      var isSameOrigin = parsed.origin === window.location.origin;
      var res = await fetch(parsed.href, {
        credentials: isSameOrigin ? 'include' : 'omit',
        redirect: isSameOrigin ? 'error' : 'follow'
      });
      if (!res.ok) return null;

      var dropBody = async function () {
        try {
          if (res.body && typeof res.body.cancel === 'function') await res.body.cancel();
        } catch (e) {
          // ignore
        }
      };

      var redirected = hub.directFileUrl(res.url, parsed.href);
      if (redirected) {
        await dropBody();
        return { url: redirected, isAttachment: hub.isDownloadEndpoint(redirected) };
      }

      var disp = res.headers.get('content-disposition') || '';
      if (/attachment/i.test(disp)) {
        await dropBody();
        return { url: res.url || parsed.href, isAttachment: true };
      }

      var ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct && !/(text\/html|application\/xhtml|application\/json|javascript|text\/plain)/i.test(ct)) {
        await dropBody();
        return { url: res.url || parsed.href, isAttachment: false };
      }

      var html = await readResponseTextLimited(res, 512 * 1024);
      var extracted = hub.htmlToFileUrl(html, res.url || parsed.href);
      if (extracted) {
        return { url: extracted, isAttachment: hub.isDownloadEndpoint(extracted) };
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  async function probePreviewUrl(rawUrl, depth) {
    var hub = getHub();
    if (!hub || !rawUrl || (depth || 0) > 1) return null;

    var absUrl = hub.absoluteUrl(rawUrl, window.location.href);
    if (!absUrl) return null;

    var direct = hub.directFileUrl(absUrl, window.location.href);
    if (direct) {
      return { url: direct, isAttachment: hub.isDownloadEndpoint(direct) };
    }

    // Prefer background worker first (avoids cross-origin CORS restrictions cleanly)
    var bgRes = await resolvePreviewViaBackground(absUrl);
    if (bgRes && bgRes.ok) {
      if (bgRes.kind === 'redirect_url') {
        var fromRedirect = hub.directFileUrl(bgRes.finalUrl, absUrl);
        if (fromRedirect) {
          return { url: fromRedirect, isAttachment: hub.isDownloadEndpoint(fromRedirect) };
        }
      } else if (bgRes.kind === 'binary') {
        var binUrl = hub.toPublicOss(bgRes.finalUrl || absUrl);
        return { url: binUrl, isAttachment: Boolean(bgRes.isAttachment || hub.isDownloadEndpoint(binUrl)) };
      } else if (bgRes.kind === 'html') {
        var fromFinal = hub.directFileUrl(bgRes.finalUrl, absUrl);
        if (fromFinal) {
          return { url: fromFinal, isAttachment: hub.isDownloadEndpoint(fromFinal) };
        }
        var fromHtml = hub.htmlToFileUrl(bgRes.html || '', bgRes.finalUrl || absUrl);
        if (fromHtml) {
          return { url: fromHtml, isAttachment: hub.isDownloadEndpoint(fromHtml) };
        }
        var nested = hub.extractNestedPreviewUrl(bgRes.html || '', bgRes.finalUrl || absUrl);
        if (nested && nested !== absUrl) {
          return await probePreviewUrl(nested, (depth || 0) + 1);
        }
      }
    }

    // Fallback to in-page fetch (for same-origin or CORS-enabled hosts)
    return await resolvePreviewInPage(absUrl);
  }

  async function prepareSingleJob(job) {
    var hub = getHub();
    if (!hub || !job || job.kind === 'folder') return job;

    var candidates = hub.getCandidateSourceUrls(job);
    var hlsFallback = null;
    var incompleteFallback = null;

    // Pass 1: Zero-network direct URL resolution across all candidates first
    // (avoids wasting requests probing WPS WebOffice / PluginApp HTML when a direct download/OSS link exists)
    for (var i = 0; i < candidates.length; i++) {
      var direct = hub.directFileUrl(candidates[i], window.location.href);
      if (!direct) continue;
      if (hub.isHlsUrl(direct)) {
        if (!hlsFallback) hlsFallback = direct;
        continue;
      }
      var directMissing = hub.inspectMissingOssSign(direct);
      var directIsAtt = hub.isDownloadEndpoint(direct) || hub.hasAttachmentDispositionParam(direct);
      if (directMissing && directMissing.length) {
        if (!incompleteFallback) incompleteFallback = { url: direct, isAttachment: directIsAtt };
        continue;
      }
      return hub.finalizeResolvedJob(job, direct, { isAttachment: directIsAtt });
    }

    // Pass 2: Probe preview pages (e.g. PluginApp HTML / video player page) when no complete direct link exists
    for (var j = 0; j < candidates.length; j++) {
      var probed = await probePreviewUrl(candidates[j], 0);
      if (probed && probed.url) {
        if (hub.isHlsUrl(probed.url)) {
          if (!hlsFallback) hlsFallback = probed.url;
          continue;
        }
        var probedIsAtt = Boolean(
          probed.isAttachment ||
          hub.isDownloadEndpoint(probed.url) ||
          hub.hasAttachmentDispositionParam(probed.url)
        );
        var probedMissing = hub.inspectMissingOssSign(probed.url);
        if (probedMissing && probedMissing.length) {
          if (!incompleteFallback) incompleteFallback = { url: probed.url, isAttachment: probedIsAtt };
          continue;
        }
        return hub.finalizeResolvedJob(job, probed.url, { isAttachment: probedIsAtt });
      }
      await sleep(80);
    }

    if (incompleteFallback) {
      return hub.finalizeResolvedJob(job, incompleteFallback.url, {
        isAttachment: incompleteFallback.isAttachment
      });
    }

    if (hlsFallback) {
      return hub.finalizeResolvedJob(job, hlsFallback, { isAttachment: false });
    }

    return hub.finalizeResolvedJob(job, null, { error: '无法提取直链' });
  }

  async function runWithConcurrency(items, limit, worker) {
    var idx = 0;
    var count = Math.min(limit, items.length);
    var runners = [];

    async function next() {
      while (true) {
        var cur = idx++;
        if (cur >= items.length) return;
        await worker(items[cur], cur);
      }
    }

    for (var i = 0; i < count; i++) {
      runners.push(next());
    }
    await Promise.all(runners);
  }

  function extractDomFallbackJobs() {
    var hub = getHub();
    if (!hub) return [];
    var frames = document.querySelectorAll(
      'iframe[src*="PluginApp"], iframe[src*="document.ketangpai"], iframe[src*="furl="], .el-drawer__open iframe, .preview-dialog iframe'
    );
    var out = [];
    var seen = Object.create(null);
    for (var i = 0; i < frames.length; i++) {
      var src = frames[i].getAttribute('src') || frames[i].src || '';
      if (!src || seen[src]) continue;
      seen[src] = true;
      var titleEl =
        document.querySelector('.preview-dialog .title-name') ||
        document.querySelector('.el-drawer__header span') ||
        document.querySelector('.title-name');
      var title = (titleEl && titleEl.textContent ? titleEl.textContent.trim() : '') || '当前预览资料';
      out.push({
        kind: 'file',
        title: title,
        name: title,
        size: '',
        rurl: src,
        playurl: null,
        downloadurl: null,
        oss: null,
        isAttachment: false,
        restrictedDownload: false,
        resource: 'dom_' + i,
        fileid: null,
        hls: false,
        missing: null,
        error: null
      });
    }
    return out;
  }

  function triggerNativeDownload(url, filename, openBlank) {
    var a = document.createElement('a');
    a.href = url;
    if (filename) a.download = filename;
    if (openBlank) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    a.style.display = 'none';
    (document.body || document.documentElement).appendChild(a);
    a.click();
    setTimeout(function () {
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 1000);
  }

  function saveBlob(blob, filename) {
    var objUrl = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = objUrl;
    a.download = filename;
    a.style.display = 'none';
    (document.body || document.documentElement).appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(objUrl);
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 60000);
  }

  function base64ToBlob(base64, mimeType) {
    var binary = atob(base64);
    var len = binary.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType || 'application/octet-stream' });
  }

  function recordResourceExport(job) {
    var hub = getHub();
    if (!hub || !bridge || typeof bridge.recordExportHistory !== 'function') return;
    var key = hub.buildResourceHistoryKey(job);
    if (!key) return;
    var badge = hub.getFileExtBadge(job.name, false);
    bridge.recordExportHistory(key, {
      title: job.name,
      kind: 'resource',
      format: badge.label || 'FILE'
    });
  }

  async function readResponseBlobLimited(res, maxBytes) {
    var ct = (res.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim();
    if (!res.body || typeof res.body.getReader !== 'function') {
      var fallbackBlob = await res.blob();
      if (fallbackBlob.size > maxBytes) {
        return { exceeded: true, blob: null, byteLength: fallbackBlob.size };
      }
      return { exceeded: false, blob: fallbackBlob, byteLength: fallbackBlob.size };
    }

    var reader = res.body.getReader();
    var chunks = [];
    var total = 0;
    try {
      while (true) {
        var step = await reader.read();
        if (step.done) break;
        var chunk = step.value;
        if (!chunk || !chunk.byteLength) continue;
        total += chunk.byteLength;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch (e) {}
          return { exceeded: true, blob: null, byteLength: total };
        }
        chunks.push(chunk);
      }
    } finally {
      try { reader.releaseLock(); } catch (e) {}
    }

    return { exceeded: false, blob: new Blob(chunks, { type: ct }), byteLength: total };
  }

  async function downloadSingleFile(job) {
    var hub = getHub();
    if (!hub || !job || !job.oss) {
      throw new Error('该文件暂无可用直链');
    }
    var url = job.oss;
    if (hub.isHlsUrl(url)) {
      throw new Error('HLS 视频流暂不支持直接保存，请复制预览链接用 m3u8 工具下载');
    }
    var filename = hub.resolveDownloadFilename(job.name, url);

    // Official download endpoint / Content-Disposition attachment -> stream straight to browser
    if (job.isAttachment || hub.isDownloadEndpoint(url) || hub.hasAttachmentDispositionParam(url)) {
      triggerNativeDownload(url, filename, false);
      recordResourceExport(job);
      return { streamed: true, openedInTab: false, byteLength: null };
    }

    // Step 1: Try in-page CORS fetch with hard streaming cap (handles chunked responses without Content-Length)
    var pageFetchErr = null;
    try {
      var res = await fetch(url, { credentials: 'omit' });
      if (res.ok) {
        var disp = res.headers.get('content-disposition') || '';
        var respIsAttachment = /attachment/i.test(disp);
        var cl = Number(res.headers.get('content-length') || 0);
        if (isFinite(cl) && cl > MAX_INPAGE_BLOB_BYTES) {
          try {
            if (res.body && typeof res.body.cancel === 'function') await res.body.cancel();
          } catch (e) {}
          triggerNativeDownload(url, filename, !respIsAttachment);
          if (respIsAttachment) recordResourceExport(job);
          return { streamed: true, openedInTab: !respIsAttachment, byteLength: cl };
        }
        var limited = await readResponseBlobLimited(res, MAX_INPAGE_BLOB_BYTES);
        if (limited.exceeded) {
          triggerNativeDownload(url, filename, !respIsAttachment);
          if (respIsAttachment) recordResourceExport(job);
          return { streamed: true, openedInTab: !respIsAttachment, byteLength: limited.byteLength };
        }
        saveBlob(limited.blob, filename);
        recordResourceExport(job);
        return { streamed: false, openedInTab: false, byteLength: limited.byteLength };
      }
      if (res.status === 403) {
        pageFetchErr = new Error('直链签名已过期（HTTP 403），请点「重新提取」刷新后再试');
        pageFetchErr.httpStatus = 403;
      } else {
        pageFetchErr = new Error('下载失败（HTTP ' + res.status + '）');
        pageFetchErr.httpStatus = res.status;
      }
    } catch (e) {
      pageFetchErr = e;
    }

    // Step 2: Background worker CORS fallback (handles CORS-blocked OSS / platform hosts up to 35MB)
    var bgRes = await fetchFileViaBackground(url);
    if (bgRes && bgRes.ok && bgRes.base64) {
      var bgBlob = base64ToBlob(bgRes.base64, bgRes.mimeType);
      saveBlob(bgBlob, filename);
      recordResourceExport(job);
      return { streamed: false, openedInTab: false, byteLength: bgRes.byteLength || bgBlob.size };
    }

    if (bgRes && bgRes.tooLarge) {
      triggerNativeDownload(url, filename, true);
      return { streamed: true, openedInTab: true, byteLength: bgRes.byteLength || null };
    }

    if (bgRes && bgRes.status === 403) {
      throw new Error(bgRes.error || '直链签名可能已过期（HTTP 403），请点「重新提取」后再试');
    }

    // Step 3: If page fetch failed due to CORS and host isn't in background allowlist, open in new tab honestly
    if (!pageFetchErr || !pageFetchErr.httpStatus) {
      triggerNativeDownload(url, filename, true);
      return { streamed: true, openedInTab: true, byteLength: null };
    }

    throw pageFetchErr;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;opacity:0;left:-9999px';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        var ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch (e2) {
        return false;
      }
    }
  }

  // ==================== Core Extraction & Folder Traversal ====================
  async function extractResources() {
    var hub = getHub();
    if (!hub || rState.isBatchRunning) return;

    var info = hub.parsePageParams(window.location.href);
    var mode = hub.getResourcePageMode(window.location.href);
    if (mode === 'none' || !info.courseid) {
      rState.statusText = '请进入课程详情页或资料详情页后再提取';
      renderPanel();
      toast('请在课程详情页或资料详情页使用资料下载', true);
      return;
    }

    var myRunId = ++rState.extractRunId;
    if (mode === 'resource' || rState.courseId !== info.courseid) {
      rState.navPath = [];
      rState.courseId = info.courseid;
    }
    var startCtxKey = getCurrentContextKey();
    var startDirId = getCurrentDirId();
    var startHref = window.location.href;

    rState.mode = mode;
    rState.resourceId = info.id || '';
    rState.courseName = (bridge && bridge.readCourseNameFromDom && bridge.readCourseNameFromDom()) || '';
    rState.isExtracting = true;
    rState.lastError = '';
    rState.progressPct = 6;
    clearSelection();
    rState.items = [];

    var modeLabel = mode === 'resource' ? '当前资料' : (rState.navPath.length ? '文件夹' : '课程资料');
    rState.statusText = mode === 'resource' ? '正在拉取当前资料...' : '正在拉取' + modeLabel + '列表...';
    renderAll();

    try {
      var rawJobs = [];
      var listTruncated = false;
      var usedDomFallback = false;
      if (mode === 'resource' && info.id) {
        var detailRes = await fetchResourceDetailFromHook(info);
        if (rState.extractRunId !== myRunId) return;
        if (detailRes && detailRes.ok && detailRes.item) {
          rawJobs = hub.fileJobsFromItem(detailRes.item);
        } else if (
          passiveDetailCache.item &&
          passiveDetailCache.courseId === info.courseid &&
          passiveDetailCache.resourceId === info.id &&
          Date.now() - passiveDetailCache.capturedAt < 120000
        ) {
          rawJobs = hub.fileJobsFromItem(passiveDetailCache.item);
        } else {
          rawJobs = extractDomFallbackJobs();
          if (rawJobs.length) {
            usedDomFallback = true;
          } else if (detailRes && detailRes.error) {
            throw new Error(detailRes.error);
          }
        }
      } else {
        var listRes = await fetchCourseItemsFromHook(info, startDirId, function (prog) {
          if (rState.extractRunId !== myRunId) return;
          rState.statusText = '拉取列表 ' + prog.page + '/' + prog.pageTotal + ' 页 · 已获取 ' + prog.count + ' 条';
          rState.progressPct = Math.min(25, Math.round((prog.page / Math.max(1, prog.pageTotal)) * 25));
          updatePanelStatusUI();
        });
        if (rState.extractRunId !== myRunId) return;
        if (!listRes || !listRes.ok) {
          var domJobs = extractDomFallbackJobs();
          if (domJobs.length) {
            rawJobs = domJobs;
            usedDomFallback = true;
          } else {
            throw new Error((listRes && listRes.error) || '拉取课程资料列表失败');
          }
        } else {
          listTruncated = Boolean(listRes.truncated);
          rawJobs = hub.extractJobsFromItems(listRes.items || []);
        }
      }

      if (rState.extractRunId !== myRunId) return;

      if (!rawJobs.length) {
        var emptyTruncNote = listTruncated ? '（前 50 页未找到文件，目录超出分页上限）' : '';
        rState.statusText =
          (rState.navPath.length ? '当前文件夹为空' : '当前课程资料区暂无可提取文件') + emptyTruncNote;
        rState.progressPct = 100;
        rState.lastLoadedKey = startCtxKey;
        renderAll();
        toast(rState.statusText, listTruncated);
        return;
      }

      // Show folders & pending files immediately, then resolve file links in parallel batches
      rState.items = rawJobs;
      var filesToResolve = rawJobs.filter(function (j) { return j.kind !== 'folder'; });
      var resolvedCount = 0;
      rState.progressPct = 25;
      rState.statusText = filesToResolve.length
        ? '正在解析直链 0/' + filesToResolve.length + '...'
        : '已加载 ' + rawJobs.length + ' 个文件夹';
      renderAll();

      if (filesToResolve.length > 0) {
        await runWithConcurrency(filesToResolve, RESOLVE_CONCURRENCY, async function (job) {
          if (rState.extractRunId !== myRunId) return;
          await prepareSingleJob(job);
          if (rState.extractRunId !== myRunId) return;
          resolvedCount++;
          rState.progressPct = 25 + Math.round((resolvedCount / filesToResolve.length) * 75);
          rState.statusText = '正在解析直链 ' + resolvedCount + '/' + filesToResolve.length + ' · ' + job.name;
          updatePanelStatusUI();
          renderPanelList();
        });
      }

      if (rState.extractRunId !== myRunId) return;

      var okCount = filesToResolve.filter(function (f) { return Boolean(f.oss); }).length;
      var folderCount = rawJobs.length - filesToResolve.length;
      var truncNote = listTruncated ? '（列表超过上限，仅展示前 50 页）' : '';
      var fallbackNote = usedDomFallback ? '（列表接口失败，已回退解析当前预览页）' : '';
      rState.progressPct = 100;
      rState.lastLoadedKey = startCtxKey;
      rState.statusText =
        modeLabel + '提取完成：' + okCount + '/' + filesToResolve.length + ' 个文件可下载' +
        (folderCount > 0 ? ' · ' + folderCount + ' 个文件夹' : '') + truncNote + fallbackNote;
      renderAll();
      toast(
        '提取完成：' + okCount + '/' + filesToResolve.length + ' 个文件可下载' +
        (folderCount > 0 ? '，' + folderCount + ' 个文件夹' : '') + truncNote + fallbackNote,
        listTruncated || usedDomFallback || (filesToResolve.length > 0 && okCount === 0)
      );
    } catch (err) {
      if (rState.extractRunId !== myRunId) return;
      rState.lastError = (err && err.message) || '提取失败';
      rState.statusText = '提取失败：' + rState.lastError;
      renderAll();
      toast('资料提取失败：' + rState.lastError, true);
    } finally {
      if (rState.extractRunId === myRunId) {
        rState.isExtracting = false;
        renderAll();
        setTimeout(function () {
          if (rState.extractRunId === myRunId && !rState.isExtracting && !rState.isBatchRunning) {
            rState.progressPct = 0;
            updatePanelStatusUI();
          }
        }, 900);
      }
    }
  }

  async function collectFolderFilesRecursive(paramsInfo, folderId, folderName, depth, seen, stats, batchRunId) {
    var hub = getHub();
    if (!hub || rState.batchRunId !== batchRunId) return [];
    if (depth > 10) {
      stats.failedFolders.push((folderName || folderId) + '（层级过深）');
      return [];
    }
    if (seen[folderId]) return [];
    seen[folderId] = true;

    var res = await fetchCourseItemsFromHook(paramsInfo, folderId);
    if (rState.batchRunId !== batchRunId) return [];
    if (!res || !res.ok || !Array.isArray(res.items)) {
      stats.failedFolders.push(folderName || folderId);
      return [];
    }
    if (res.truncated) {
      stats.truncatedDirs++;
    }

    var jobs = [];
    for (var i = 0; i < res.items.length; i++) {
      if (rState.batchRunId !== batchRunId) return jobs;
      var item = res.items[i];
      if (hub.isFolderItem(item)) {
        var subName = String(item.name || item.title || item.id);
        var sub = await collectFolderFilesRecursive(
          paramsInfo,
          String(item.id),
          subName,
          depth + 1,
          seen,
          stats,
          batchRunId
        );
        for (var s = 0; s < sub.length; s++) jobs.push(sub[s]);
      } else {
        var fj = hub.fileJobsFromItem(item);
        for (var f = 0; f < fj.length; f++) jobs.push(fj[f]);
      }
    }
    return jobs;
  }

  async function prepareRawFolderJobs(rawJobs, label, stats, batchRunId) {
    var ready = [];
    var done = 0;
    await runWithConcurrency(rawJobs, RESOLVE_CONCURRENCY, async function (job) {
      if (rState.batchRunId !== batchRunId) return;
      await prepareSingleJob(job);
      if (rState.batchRunId !== batchRunId) return;
      done++;
      rState.statusText = label + ' ' + done + '/' + rawJobs.length + ' · ' + job.name;
      rState.progressPct = Math.round((done / Math.max(1, rawJobs.length)) * 50);
      updatePanelStatusUI();
      if (job.oss && !job.hls) {
        ready.push(job);
      } else if (stats) {
        stats.unresolvedFiles++;
      }
    });
    return ready;
  }

  async function runSequentialDownloadList(list, label, stats, batchRunId) {
    var okN = 0;
    var tabN = 0;
    var failN = 0;
    var cancelled = false;

    for (var i = 0; i < list.length; i++) {
      if (rState.batchRunId !== batchRunId || rState.activeBatchId !== batchRunId) {
        cancelled = true;
        break;
      }
      var item = list[i];
      rState.statusText = label + ' ' + (i + 1) + '/' + list.length + ' · ' + item.name;
      rState.progressPct = Math.round(((i + 1) / Math.max(1, list.length)) * 100);
      updatePanelStatusUI();
      try {
        var dlInfo = await downloadSingleFile(item);
        if (dlInfo && dlInfo.openedInTab) tabN++;
        else okN++;
      } catch (e) {
        failN++;
        console.warn('[SlideSaver 资源下载失败]', item.name, e);
      }
      if (rState.activeBatchId !== batchRunId) return;
      if (i < list.length - 1) {
        await sleep(600);
      }
    }

    if (rState.activeBatchId !== batchRunId) return;
    if (rState.batchRunId !== batchRunId) cancelled = true;

    var warnParts = [];
    if (stats && stats.failedFolders && stats.failedFolders.length > 0) {
      warnParts.push(stats.failedFolders.length + ' 个子文件夹读取失败');
    }
    if (stats && stats.truncatedDirs > 0) {
      warnParts.push(stats.truncatedDirs + ' 个目录超出分页上限');
    }
    if (stats && stats.unresolvedFiles > 0) {
      warnParts.push(stats.unresolvedFiles + ' 个文件无法直链下载');
    }
    if (tabN > 0) {
      warnParts.push(tabN + ' 个已在新标签打开待手动保存');
    }

    var hasPartialWarning = warnParts.length > 0 || failN > 0;
    var statusPrefix = cancelled ? label + '已取消' : (hasPartialWarning ? label + '部分完成' : label + '完成');
    var detail = '已发起/保存 ' + okN + (failN > 0 ? ' · 失败 ' + failN : '') + (warnParts.length ? '（' + warnParts.join('，') + '）' : '');

    rState.progressPct = cancelled ? 0 : 100;
    rState.statusText = statusPrefix + '：' + detail;
    renderPanelList();
    updatePanelStatusUI();
    toast(statusPrefix + '：' + detail, hasPartialWarning && !cancelled);
  }

  function cancelActiveBatch() {
    if (!rState.isBatchRunning) return;
    rState.batchRunId++;
    rState.statusText = '正在取消剩余下载任务...';
    updatePanelStatusUI();
  }

  function buildEmptyScanWarning(defaultMsg, stats) {
    var notes = [];
    if (stats && stats.failedFolders && stats.failedFolders.length > 0) {
      notes.push(stats.failedFolders.length + ' 个文件夹读取失败');
    }
    if (stats && stats.truncatedDirs > 0) {
      notes.push(stats.truncatedDirs + ' 个目录超出分页上限');
    }
    return notes.length ? defaultMsg + '（' + notes.join('，') + '）' : defaultMsg;
  }

  async function batchDownloadIndices(indices) {
    var hub = getHub();
    if (!hub) return;
    if (rState.isExtracting) {
      toast('正在提取资料列表，请稍候', true);
      return;
    }
    if (rState.isBatchRunning) return;

    var chosen = [];
    for (var i = 0; i < indices.length; i++) {
      if (rState.items[indices[i]]) chosen.push(rState.items[indices[i]]);
    }
    var directFiles = chosen.filter(function (r) { return r.kind !== 'folder' && r.oss && !r.hls; });
    var folders = chosen.filter(function (r) { return r.kind === 'folder'; });

    if (!directFiles.length && !folders.length) {
      toast('没有可下载的文件', true);
      return;
    }

    var confirmMsg = folders.length
      ? '将递归展开 ' + folders.length + ' 个文件夹' +
        (directFiles.length ? '并下载 ' + directFiles.length + ' 个已选文件' : '') +
        '（顺序逐个保存，浏览器可能会询问是否允许下载多个文件）。继续？'
      : '将顺序下载 ' + directFiles.length + ' 个文件到本机。继续？';

    if (!window.confirm(confirmMsg)) return;

    var myBatchId = ++rState.batchRunId;
    var stats = { failedFolders: [], truncatedDirs: 0, unresolvedFiles: 0 };
    rState.activeBatchId = myBatchId;
    rState.isBatchRunning = true;
    renderPanel();

    try {
      var paramsInfo = hub.parsePageParams(window.location.href);
      var expanded = [];
      for (var f = 0; f < folders.length; f++) {
        if (rState.batchRunId !== myBatchId || rState.activeBatchId !== myBatchId) break;
        var folder = folders[f];
        rState.statusText = '正在扫描文件夹 · ' + folder.name + '...';
        updatePanelStatusUI();
        var raw = await collectFolderFilesRecursive(
          paramsInfo,
          folder.folderid,
          folder.name,
          0,
          Object.create(null),
          stats,
          myBatchId
        );
        if (rState.batchRunId !== myBatchId || rState.activeBatchId !== myBatchId) break;
        if (raw.length) {
          var parsed = await prepareRawFolderJobs(raw, '解析 ' + folder.name, stats, myBatchId);
          for (var p = 0; p < parsed.length; p++) expanded.push(parsed[p]);
        }
      }

      if (rState.activeBatchId !== myBatchId) return;
      if (rState.batchRunId !== myBatchId) {
        rState.statusText = '批量下载已取消';
        toast('批量下载已取消', false);
        return;
      }

      var merged = hub.dedupeFileJobs(directFiles.concat(expanded)).filter(function (r) {
        return r.oss && !r.hls;
      });
      if (!merged.length) {
        var failMsg = buildEmptyScanWarning('未找到可下载的文件', stats);
        rState.statusText = failMsg;
        toast(failMsg, true);
        return;
      }

      await runSequentialDownloadList(merged, '批量下载', stats, myBatchId);
    } catch (e) {
      if (rState.activeBatchId !== myBatchId) return;
      rState.statusText = '批量下载失败：' + ((e && e.message) || '未知错误');
      toast(rState.statusText, true);
    } finally {
      if (rState.activeBatchId === myBatchId) {
        rState.activeBatchId = 0;
        rState.isBatchRunning = false;
        renderPanel();
        setTimeout(function () {
          if (rState.activeBatchId === 0 && !rState.isBatchRunning && !rState.isExtracting) {
            rState.progressPct = 0;
            updatePanelStatusUI();
          }
        }, 1000);
      }
    }
  }

  async function downloadSingleFolder(folder) {
    var hub = getHub();
    if (!hub || !folder || folder.kind !== 'folder') return;
    if (rState.isExtracting) {
      toast('正在提取资料列表，请稍候', true);
      return;
    }
    if (rState.isBatchRunning) {
      toast('已有批量下载任务进行中', true);
      return;
    }
    if (!window.confirm('将递归下载文件夹「' + folder.name + '」中的所有文件（逐个保存）。继续？')) {
      return;
    }

    var myBatchId = ++rState.batchRunId;
    var stats = { failedFolders: [], truncatedDirs: 0, unresolvedFiles: 0 };
    rState.activeBatchId = myBatchId;
    rState.isBatchRunning = true;
    renderPanel();
    try {
      var paramsInfo = hub.parsePageParams(window.location.href);
      rState.statusText = '正在读取文件夹 · ' + folder.name + '...';
      updatePanelStatusUI();
      var raw = await collectFolderFilesRecursive(
        paramsInfo,
        folder.folderid,
        folder.name,
        0,
        Object.create(null),
        stats,
        myBatchId
      );
      if (rState.activeBatchId !== myBatchId) return;
      if (rState.batchRunId !== myBatchId) {
        rState.statusText = '文件夹下载已取消';
        toast('文件夹下载已取消', false);
        return;
      }
      if (!raw.length) {
        var emptyMsg = buildEmptyScanWarning('文件夹「' + folder.name + '」为空或暂无文件', stats);
        rState.statusText = emptyMsg;
        toast(emptyMsg, stats.failedFolders.length > 0 || stats.truncatedDirs > 0);
        return;
      }
      var list = hub.dedupeFileJobs(await prepareRawFolderJobs(raw, '解析 ' + folder.name, stats, myBatchId)).filter(function (r) {
        return r.oss && !r.hls;
      });
      if (rState.activeBatchId !== myBatchId) return;
      if (rState.batchRunId !== myBatchId) {
        rState.statusText = '文件夹下载已取消';
        toast('文件夹下载已取消', false);
        return;
      }
      if (!list.length) {
        var noFileMsg = buildEmptyScanWarning('文件夹内没有可下载的文件', stats);
        rState.statusText = noFileMsg;
        toast(noFileMsg, true);
        return;
      }
      await runSequentialDownloadList(list, '文件夹 ' + folder.name, stats, myBatchId);
    } catch (e) {
      if (rState.activeBatchId !== myBatchId) return;
      rState.statusText = '文件夹下载失败：' + ((e && e.message) || '未知错误');
      toast(rState.statusText, true);
    } finally {
      if (rState.activeBatchId === myBatchId) {
        rState.activeBatchId = 0;
        rState.isBatchRunning = false;
        renderPanel();
        setTimeout(function () {
          if (rState.activeBatchId === 0 && !rState.isBatchRunning && !rState.isExtracting) {
            rState.progressPct = 0;
            updatePanelStatusUI();
          }
        }, 1000);
      }
    }
  }

  function enterFolder(folder) {
    if (!folder || folder.kind !== 'folder') return;
    if (rState.isExtracting || rState.isBatchRunning) {
      toast('当前有任务进行中，请稍候', true);
      return;
    }
    rState.navPath.push({ id: folder.folderid, name: folder.name });
    rState.searchQuery = '';
    extractResources();
  }

  function goBackFolder() {
    if (!rState.navPath.length || rState.isExtracting || rState.isBatchRunning) return;
    rState.navPath.pop();
    rState.searchQuery = '';
    extractResources();
  }

  function jumpFolderLevel(level) {
    if (rState.isExtracting || rState.isBatchRunning) return;
    rState.navPath.length = Math.max(0, level + 1);
    rState.searchQuery = '';
    extractResources();
  }

  // ==================== UI Rendering ====================
  function removePill() {
    var existing = document.getElementById(WIDGET_ID);
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
  }

  function removePanel() {
    var existing = document.getElementById(PANEL_ID);
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
  }

  function renderPill() {
    if (!isAvailableOnCurrentPage() || !document.body) {
      removePill();
      return;
    }

    var hasDdl = Boolean(bridge && bridge.shouldShowDdlWidget && bridge.shouldShowDdlWidget());
    var wrap = document.getElementById(WIDGET_ID);
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = WIDGET_ID;
      document.body.appendChild(wrap);
    }
    wrap.className = 'ss-res-root' + (hasDdl ? ' has-ddl' : '');

    while (wrap.firstChild) wrap.removeChild(wrap.firstChild);

    var pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'ss-res-pill' + (rState.isOpen ? ' is-open' : '');
    pill.title = '打开课程资料批量下载面板（含文件夹与在线预览直链提取）';

    var ico = document.createElement('span');
    ico.className = 'ss-res-pill-ico';
    ico.appendChild(iconEl('download', 14));
    pill.appendChild(ico);

    var label = document.createElement('span');
    var readyCount = rState.items.filter(function (it) { return it.kind !== 'folder' && it.oss; }).length;
    label.textContent = rState.isExtracting
      ? '提取中...'
      : (readyCount > 0 && rState.lastLoadedKey === getCurrentContextKey()
        ? '资料下载 · ' + readyCount
        : '资料下载');
    pill.appendChild(label);

    pill.addEventListener('click', function (e) {
      e.stopPropagation();
      if (rState.isOpen && !rState.isMinimized) {
        rState.isOpen = false;
        renderAll();
      } else {
        openPanel();
      }
    });

    wrap.appendChild(pill);
  }

  function updatePanelStatusUI() {
    var panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    var st = panel.querySelector('.ss-res-status-text');
    var prog = panel.querySelector('.ss-res-prog-bar');
    var sum = panel.querySelector('.ss-res-summary');
    var countBadge = panel.querySelector('.ss-res-count');

    if (st) st.textContent = rState.statusText;
    if (prog) prog.style.width = Math.max(0, Math.min(100, rState.progressPct)) + '%';

    var files = rState.items.filter(function (r) { return r.kind !== 'folder'; });
    var folders = rState.items.length - files.length;
    var okN = files.filter(function (r) { return Boolean(r.oss); }).length;
    var failN = files.filter(function (r) { return !r.oss && Boolean(r.error); }).length;

    if (countBadge) countBadge.textContent = rState.items.length + ' 项';
    if (sum) {
      if (files.length || folders) {
        var parts = [];
        if (files.length) parts.push('可下 ' + okN);
        if (failN) parts.push('失败 ' + failN);
        if (folders) parts.push('文件夹 ' + folders);
        sum.textContent = parts.join(' · ');
      } else {
        sum.textContent = '';
      }
    }
  }

  function updatePanelCommandUI() {
    var panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    var selCount = selectedIndices().length;
    var q = (rState.searchQuery || '').trim().toLowerCase();
    var visibleIndices = [];
    for (var i = 0; i < rState.items.length; i++) {
      var name = String(rState.items[i].name || '').toLowerCase();
      if (!q || name.indexOf(q) !== -1) visibleIndices.push(i);
    }

    var selAll = panel.querySelector('#ss-res-sel-all');
    if (selAll) {
      var allChecked = visibleIndices.length > 0 && visibleIndices.every(function (idx) { return Boolean(rState.selected[idx]); });
      var someChecked = visibleIndices.some(function (idx) { return Boolean(rState.selected[idx]); });
      selAll.checked = allChecked;
      selAll.indeterminate = !allChecked && someChecked;
    }

    var selNote = panel.querySelector('.ss-res-sel-note');
    if (selNote) selNote.textContent = '已选 ' + selCount;

    var busy = rState.isExtracting || rState.isBatchRunning;
    var copySelBtn = panel.querySelector('#ss-res-copy-sel');
    var dlSelBtn = panel.querySelector('#ss-res-dl-sel');
    var dlAllBtn = panel.querySelector('#ss-res-dl-all');
    var extractBtn = panel.querySelector('#ss-res-extract-btn');
    var refreshBtn = panel.querySelector('#ss-res-refresh-btn');

    if (copySelBtn) copySelBtn.disabled = selCount === 0;
    if (dlSelBtn) dlSelBtn.disabled = busy || selCount === 0;
    if (dlAllBtn) dlAllBtn.disabled = busy || rState.items.length === 0;
    if (extractBtn) {
      extractBtn.disabled = rState.isExtracting;
      extractBtn.textContent = rState.isBatchRunning
        ? '取消下载'
        : (rState.isExtracting ? '提取中...' : '重新提取');
      extractBtn.classList.toggle('is-cancel', Boolean(rState.isBatchRunning));
    }
    if (refreshBtn) refreshBtn.disabled = busy;
  }

  function renderPanelList() {
    var hub = getHub();
    var panel = document.getElementById(PANEL_ID);
    if (!panel || !hub) return;
    var listEl = panel.querySelector('.ss-res-list');
    if (!listEl) return;

    var prevScroll = listEl.scrollTop;
    while (listEl.firstChild) listEl.removeChild(listEl.firstChild);

    var q = (rState.searchQuery || '').trim().toLowerCase();
    var rows = [];
    for (var i = 0; i < rState.items.length; i++) {
      var r = rState.items[i];
      if (!q || String(r.name || '').toLowerCase().indexOf(q) !== -1) {
        rows.push({ item: r, index: i });
      }
    }

    if (!rows.length) {
      var empty = document.createElement('div');
      empty.className = 'ss-res-empty';
      var b = document.createElement('div');
      b.className = 'ss-res-empty-title';
      var sub = document.createElement('div');
      sub.className = 'ss-res-empty-sub';
      if (rState.isExtracting) {
        b.textContent = '正在拉取并解析课程资料...';
        sub.textContent = '首次解析预览直链可能需要几秒钟，请稍候';
      } else if (rState.items.length > 0) {
        b.textContent = '没有匹配的文件';
        sub.textContent = '换个关键词试试，或清空搜索框查看全部资料';
      } else if (rState.navPath.length > 0) {
        b.textContent = '当前文件夹为空';
        sub.textContent = '可点击上方「返回」查看上级目录';
      } else {
        b.textContent = '尚未提取到资料';
        sub.textContent = '点击右上角「重新提取」拉取当前课程资料与文件夹';
      }
      empty.appendChild(b);
      empty.appendChild(sub);
      listEl.appendChild(empty);
      updatePanelCommandUI();
      return;
    }

    for (var k = 0; k < rows.length; k++) {
      (function (entry) {
        var r = entry.item;
        var idx = entry.index;
        var isFolder = r.kind === 'folder';
        var badge = hub.getFileExtBadge(r.name, isFolder);
        var checked = Boolean(rState.selected[idx]);
        var hasFile = !isFolder && Boolean(r.oss);
        var prevUrl = !isFolder ? hub.getPreviewUrl(r, window.location.href) : '';
        var histKey = !isFolder ? hub.buildResourceHistoryKey(r) : '';
        var histRec = histKey && bridge && bridge.getExportHistoryRec ? bridge.getExportHistoryRec(histKey) : null;

        var row = document.createElement('div');
        row.className = 'ss-res-item' + (isFolder ? ' is-folder' : '') + (checked ? ' is-selected' : '');

        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'ss-res-check';
        cb.checked = checked;
        cb.tabIndex = -1;
        row.appendChild(cb);

        var num = document.createElement('span');
        num.className = 'ss-res-num';
        num.textContent = String(idx + 1).padStart(2, '0');
        row.appendChild(num);

        var ico = document.createElement('span');
        ico.className = 'ss-res-ico is-' + badge.cls;
        if (isFolder) {
          ico.appendChild(iconEl('folder', 16));
        } else {
          ico.textContent = badge.label;
        }
        row.appendChild(ico);

        var meta = document.createElement('div');
        meta.className = 'ss-res-meta';

        var nameEl = document.createElement('div');
        nameEl.className = 'ss-res-name';
        nameEl.textContent = r.name || '未命名文件';
        nameEl.title = r.name || '';
        meta.appendChild(nameEl);

        var sub = document.createElement('div');
        sub.className = 'ss-res-sub';

        if (r.size) {
          var sz = document.createElement('span');
          sz.className = 'ss-res-size';
          sz.textContent = r.size;
          sub.appendChild(sz);
        }

        var stTag = document.createElement('span');
        if (isFolder) {
          stTag.className = 'ss-res-tag is-warn';
          stTag.textContent = '文件夹 · 双击进入';
        } else if (hasFile && r.hls) {
          stTag.className = 'ss-res-tag is-warn';
          stTag.textContent = 'HLS 流 · 请复制链接';
        } else if (hasFile) {
          stTag.className = 'ss-res-tag is-ok';
          stTag.textContent = r.restrictedDownload ? '受限资料 · 可下载' : '可下载';
        } else if (r.error) {
          stTag.className = 'ss-res-tag is-err';
          stTag.textContent = r.error;
        } else {
          stTag.className = 'ss-res-tag is-pending';
          stTag.textContent = '解析中...';
        }
        sub.appendChild(stTag);

        if (hasFile && r.missing && r.missing.length) {
          var miss = document.createElement('span');
          miss.className = 'ss-res-tag is-warn';
          miss.textContent = '签名可能不完整';
          miss.title = '缺少参数：' + r.missing.join(', ');
          sub.appendChild(miss);
        }

        if (histRec) {
          var expTag = document.createElement('span');
          expTag.className = 'ss-res-tag is-exported';
          expTag.textContent = '✓ 已导出';
          expTag.title = '上次保存：' + (bridge.formatHistoryTime ? bridge.formatHistoryTime(histRec.exportedAt) : '');
          sub.appendChild(expTag);
        }

        meta.appendChild(sub);
        row.appendChild(meta);

        var acts = document.createElement('div');
        acts.className = 'ss-res-acts';

        if (isFolder) {
          var enterBtn = document.createElement('button');
          enterBtn.type = 'button';
          enterBtn.className = 'ss-res-act is-folder-enter';
          enterBtn.title = '进入文件夹';
          enterBtn.appendChild(iconEl('folderOpen', 13));
          enterBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            enterFolder(r);
          });
          acts.appendChild(enterBtn);

          var dlFolderBtn = document.createElement('button');
          dlFolderBtn.type = 'button';
          dlFolderBtn.className = 'ss-res-act is-dl';
          dlFolderBtn.title = '递归下载文件夹内所有文件';
          dlFolderBtn.appendChild(iconEl('download', 13));
          dlFolderBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            downloadSingleFolder(r);
          });
          acts.appendChild(dlFolderBtn);
        } else {
          var copyBtn = document.createElement('button');
          copyBtn.type = 'button';
          copyBtn.className = 'ss-res-act';
          copyBtn.title = '复制预览链接';
          copyBtn.disabled = !prevUrl;
          copyBtn.appendChild(iconEl('copy', 13));
          copyBtn.addEventListener('click', async function (e) {
            e.stopPropagation();
            if (!prevUrl) return;
            var ok = await copyText(prevUrl);
            toast(ok ? '已复制预览链接：' + r.name : '复制失败', !ok);
            if (ok) {
              copyBtn.classList.add('is-ok');
              setTimeout(function () { copyBtn.classList.remove('is-ok'); }, 900);
            }
          });
          acts.appendChild(copyBtn);

          var openBtn = document.createElement('button');
          openBtn.type = 'button';
          openBtn.className = 'ss-res-act';
          openBtn.title = '新标签页预览';
          openBtn.disabled = !prevUrl;
          openBtn.appendChild(iconEl('external', 13));
          openBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            if (!prevUrl) return;
            window.open(prevUrl, '_blank', 'noopener,noreferrer');
          });
          acts.appendChild(openBtn);

          var fileLockKey = histKey || r.oss || ('idx_' + idx);
          var isRowDownloading = Boolean(rState.downloadingKeys[fileLockKey]);
          var dlBtn = document.createElement('button');
          dlBtn.type = 'button';
          dlBtn.className = 'ss-res-act is-dl' + (isRowDownloading ? ' is-busy' : '');
          dlBtn.title = r.hls ? 'HLS 流暂不支持直接保存' : (isRowDownloading ? '正在下载...' : '下载原文件');
          dlBtn.disabled = !hasFile || r.hls || isRowDownloading;
          dlBtn.appendChild(iconEl('download', 13));
          dlBtn.addEventListener('click', async function (e) {
            e.stopPropagation();
            if (rState.isExtracting || rState.isBatchRunning) {
              toast('当前有任务进行中，请稍候', true);
              return;
            }
            if (!hasFile || rState.downloadingKeys[fileLockKey]) return;
            rState.downloadingKeys[fileLockKey] = true;
            dlBtn.disabled = true;
            dlBtn.classList.add('is-busy');
            try {
              var info = await downloadSingleFile(r);
              if (info && info.openedInTab) {
                toast('已在新标签页打开《' + r.name + '》（文件较大或受跨域限制，请在浏览器中手动保存）', false);
              } else {
                toast(
                  info && info.byteLength && !info.streamed
                    ? '已保存《' + r.name + '》（' + (info.byteLength / 1048576).toFixed(2) + ' MB）'
                    : '已开始下载《' + r.name + '》',
                  false
                );
              }
            } catch (err) {
              toast('下载失败：' + ((err && err.message) || '未知错误'), true);
            } finally {
              delete rState.downloadingKeys[fileLockKey];
              renderPanelList();
            }
          });
          acts.appendChild(dlBtn);
        }

        row.appendChild(acts);

        row.addEventListener('click', function (e) {
          if (e.target.closest('.ss-res-act')) return;
          if (rState.selected[idx]) {
            delete rState.selected[idx];
          } else {
            rState.selected[idx] = true;
          }
          var on = Boolean(rState.selected[idx]);
          row.classList.toggle('is-selected', on);
          cb.checked = on;
          updatePanelCommandUI();
        });

        if (isFolder) {
          row.addEventListener('dblclick', function (e) {
            if (e.target.closest('.ss-res-act, .ss-res-check')) return;
            enterFolder(r);
          });
        }

        listEl.appendChild(row);
      })(rows[k]);
    }

    listEl.scrollTop = prevScroll;
    updatePanelCommandUI();
  }

  function bindPanelDrag(panel, headerEl) {
    var drag = null;
    headerEl.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || e.target.closest('button, input, a')) return;
      var rect = panel.getBoundingClientRect();
      drag = { x: e.clientX, y: e.clientY, left: rect.left, top: rect.top };
      panel.style.right = 'auto';
      panel.style.bottom = 'auto';
      panel.style.left = rect.left + 'px';
      panel.style.top = rect.top + 'px';
      headerEl.classList.add('is-dragging');
      try { headerEl.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
    });
    headerEl.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var left = Math.max(8, Math.min(window.innerWidth - 120, drag.left + e.clientX - drag.x));
      var top = Math.max(8, Math.min(window.innerHeight - 56, drag.top + e.clientY - drag.y));
      panel.style.left = left + 'px';
      panel.style.top = top + 'px';
      rState.customPos = { left: left, top: top };
    });
    var endDrag = function (e) {
      if (!drag) return;
      drag = null;
      headerEl.classList.remove('is-dragging');
      try { headerEl.releasePointerCapture(e.pointerId); } catch (err) {}
    };
    headerEl.addEventListener('pointerup', endDrag);
    headerEl.addEventListener('pointercancel', endDrag);
  }

  function renderPanel() {
    if (!rState.isOpen || !isAvailableOnCurrentPage() || !document.body) {
      removePanel();
      return;
    }

    removePanel();

    var panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.className = 'ss-res-panel' + (rState.isMinimized ? ' is-minimized' : '');
    if (rState.customPos) {
      panel.style.right = 'auto';
      panel.style.left = Math.max(8, Math.min(window.innerWidth - 160, rState.customPos.left)) + 'px';
      panel.style.top = Math.max(8, Math.min(window.innerHeight - 60, rState.customPos.top)) + 'px';
    }
    panel.addEventListener('click', function (e) {
      e.stopPropagation();
    });

    // 1. Header
    var head = document.createElement('div');
    head.className = 'ss-res-head';

    var brand = document.createElement('div');
    brand.className = 'ss-res-brand';

    var mark = document.createElement('span');
    mark.className = 'ss-res-mark';
    mark.appendChild(iconEl('download', 15));
    brand.appendChild(mark);

    var titleWrap = document.createElement('div');
    titleWrap.className = 'ss-res-title-wrap';

    var titleRow = document.createElement('div');
    titleRow.className = 'ss-res-title-row';

    var hTitle = document.createElement('span');
    hTitle.className = 'ss-res-heading';
    hTitle.textContent = '课程资料下载';
    titleRow.appendChild(hTitle);

    var modeChip = document.createElement('span');
    modeChip.className = 'ss-res-mode-chip';
    modeChip.textContent = rState.mode === 'resource' ? '当前资料' : (rState.navPath.length ? '子文件夹' : '课程资料');
    titleRow.appendChild(modeChip);

    titleWrap.appendChild(titleRow);

    if (rState.courseName) {
      var subCourse = document.createElement('div');
      subCourse.className = 'ss-res-course-sub';
      subCourse.textContent = rState.courseName;
      subCourse.title = rState.courseName;
      titleWrap.appendChild(subCourse);
    }

    brand.appendChild(titleWrap);
    head.appendChild(brand);

    var headRight = document.createElement('div');
    headRight.className = 'ss-res-head-r';

    var countBadge = document.createElement('span');
    countBadge.className = 'ss-res-count';
    countBadge.textContent = rState.items.length + ' 项';
    headRight.appendChild(countBadge);

    var refreshBtn = document.createElement('button');
    refreshBtn.id = 'ss-res-refresh-btn';
    refreshBtn.type = 'button';
    refreshBtn.className = 'ss-res-hbtn';
    refreshBtn.title = '重新提取（刷新直链）';
    refreshBtn.appendChild(iconEl('refresh', 14));
    refreshBtn.addEventListener('click', function () {
      extractResources();
    });
    headRight.appendChild(refreshBtn);

    var minBtn = document.createElement('button');
    minBtn.type = 'button';
    minBtn.className = 'ss-res-hbtn';
    minBtn.title = rState.isMinimized ? '展开面板' : '最小化';
    minBtn.textContent = rState.isMinimized ? '□' : '—';
    minBtn.addEventListener('click', function () {
      rState.isMinimized = !rState.isMinimized;
      renderPanel();
    });
    headRight.appendChild(minBtn);

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ss-res-hbtn is-close';
    closeBtn.title = '关闭面板';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', function () {
      if (rState.isBatchRunning) {
        cancelActiveBatch();
      }
      rState.isOpen = false;
      rState.isMinimized = false;
      renderAll();
    });
    headRight.appendChild(closeBtn);

    head.appendChild(headRight);
    panel.appendChild(head);
    bindPanelDrag(panel, head);

    if (!rState.isMinimized) {
      // 2. Search + Extract Row
      var topBar = document.createElement('div');
      topBar.className = 'ss-res-topbar';

      var searchBox = document.createElement('div');
      searchBox.className = 'ss-res-search';
      searchBox.appendChild(iconEl('search', 14));

      var searchInput = document.createElement('input');
      searchInput.type = 'search';
      searchInput.placeholder = '搜索文件名或扩展名...';
      searchInput.value = rState.searchQuery;
      searchInput.autocomplete = 'off';
      searchInput.spellcheck = false;

      var clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'ss-res-search-clear';
      clearBtn.textContent = '×';
      clearBtn.title = '清空搜索';
      clearBtn.style.display = rState.searchQuery ? 'inline-flex' : 'none';

      searchInput.addEventListener('input', function () {
        rState.searchQuery = searchInput.value;
        clearBtn.style.display = rState.searchQuery ? 'inline-flex' : 'none';
        renderPanelList();
      });
      searchInput.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && searchInput.value) {
          searchInput.value = '';
          rState.searchQuery = '';
          clearBtn.style.display = 'none';
          renderPanelList();
        }
      });
      clearBtn.addEventListener('click', function () {
        searchInput.value = '';
        rState.searchQuery = '';
        clearBtn.style.display = 'none';
        renderPanelList();
        searchInput.focus();
      });

      searchBox.appendChild(searchInput);
      searchBox.appendChild(clearBtn);
      topBar.appendChild(searchBox);

      var extractBtn = document.createElement('button');
      extractBtn.id = 'ss-res-extract-btn';
      extractBtn.type = 'button';
      extractBtn.className = 'ss-res-primary-btn';
      extractBtn.textContent = rState.isBatchRunning ? '取消下载' : (rState.isExtracting ? '提取中...' : '重新提取');
      extractBtn.addEventListener('click', function () {
        if (rState.isBatchRunning) {
          cancelActiveBatch();
        } else {
          extractResources();
        }
      });
      topBar.appendChild(extractBtn);
      panel.appendChild(topBar);

      // 3. Command Toolbar
      var cmdBar = document.createElement('div');
      cmdBar.className = 'ss-res-cmd';

      var allLabel = document.createElement('label');
      allLabel.className = 'ss-res-all-label';
      var selAllCb = document.createElement('input');
      selAllCb.id = 'ss-res-sel-all';
      selAllCb.type = 'checkbox';
      selAllCb.className = 'ss-res-check';
      selAllCb.addEventListener('change', function () {
        var q = (rState.searchQuery || '').trim().toLowerCase();
        for (var i = 0; i < rState.items.length; i++) {
          var name = String(rState.items[i].name || '').toLowerCase();
          if (q && name.indexOf(q) === -1) continue;
          if (selAllCb.checked) rState.selected[i] = true;
          else delete rState.selected[i];
        }
        renderPanelList();
      });
      allLabel.appendChild(selAllCb);
      var allTxt = document.createElement('span');
      allTxt.textContent = '全选';
      allLabel.appendChild(allTxt);
      cmdBar.appendChild(allLabel);

      var divider = document.createElement('span');
      divider.className = 'ss-res-vr';
      cmdBar.appendChild(divider);

      var copySelBtn = document.createElement('button');
      copySelBtn.id = 'ss-res-copy-sel';
      copySelBtn.type = 'button';
      copySelBtn.className = 'ss-res-cmd-btn';
      copySelBtn.appendChild(iconEl('copy', 13));
      copySelBtn.appendChild(document.createTextNode('复制链接'));
      copySelBtn.addEventListener('click', async function () {
        var hub = getHub();
        var idxs = selectedIndices();
        var lines = [];
        for (var i = 0; i < idxs.length; i++) {
          var it = rState.items[idxs[i]];
          var pu = it && hub ? hub.getPreviewUrl(it, window.location.href) : '';
          if (pu) lines.push(it.name + '\t' + pu);
        }
        if (!lines.length) {
          toast('所选项中没有可复制的预览链接', true);
          return;
        }
        var ok = await copyText(lines.join('\n'));
        toast(ok ? '已复制 ' + lines.length + ' 条预览链接' : '复制失败', !ok);
      });
      cmdBar.appendChild(copySelBtn);

      var dlSelBtn = document.createElement('button');
      dlSelBtn.id = 'ss-res-dl-sel';
      dlSelBtn.type = 'button';
      dlSelBtn.className = 'ss-res-cmd-btn';
      dlSelBtn.appendChild(iconEl('download', 13));
      dlSelBtn.appendChild(document.createTextNode('下载选中'));
      dlSelBtn.addEventListener('click', function () {
        batchDownloadIndices(selectedIndices());
      });
      cmdBar.appendChild(dlSelBtn);

      var dlAllBtn = document.createElement('button');
      dlAllBtn.id = 'ss-res-dl-all';
      dlAllBtn.type = 'button';
      dlAllBtn.className = 'ss-res-cmd-btn is-strong';
      dlAllBtn.appendChild(iconEl('layers', 13));
      dlAllBtn.appendChild(document.createTextNode('全部下载'));
      dlAllBtn.addEventListener('click', function () {
        var all = [];
        for (var i = 0; i < rState.items.length; i++) all.push(i);
        batchDownloadIndices(all);
      });
      cmdBar.appendChild(dlAllBtn);

      var selNote = document.createElement('span');
      selNote.className = 'ss-res-sel-note';
      selNote.textContent = '已选 0';
      cmdBar.appendChild(selNote);
      panel.appendChild(cmdBar);

      // 4. Folder Breadcrumbs (if inside a folder)
      if (rState.navPath.length > 0) {
        var dirBar = document.createElement('div');
        dirBar.className = 'ss-res-dirbar';

        var backBtn = document.createElement('button');
        backBtn.type = 'button';
        backBtn.className = 'ss-res-back-btn';
        backBtn.appendChild(iconEl('back', 12));
        backBtn.appendChild(document.createTextNode('返回'));
        backBtn.addEventListener('click', goBackFolder);
        dirBar.appendChild(backBtn);

        var crumbs = document.createElement('div');
        crumbs.className = 'ss-res-crumbs';

        var rootCrumb = document.createElement('button');
        rootCrumb.type = 'button';
        rootCrumb.className = 'ss-res-crumb-btn';
        rootCrumb.textContent = '课程全部';
        rootCrumb.addEventListener('click', function () { jumpFolderLevel(-1); });
        crumbs.appendChild(rootCrumb);

        for (var c = 0; c < rState.navPath.length; c++) {
          (function (lvl, node) {
            var sep = document.createElement('span');
            sep.className = 'ss-res-crumb-sep';
            sep.textContent = '/';
            crumbs.appendChild(sep);

            var cbBtn = document.createElement('button');
            cbBtn.type = 'button';
            cbBtn.className = 'ss-res-crumb-btn' + (lvl === rState.navPath.length - 1 ? ' is-current' : '');
            cbBtn.textContent = node.name;
            cbBtn.title = node.name;
            cbBtn.addEventListener('click', function () { jumpFolderLevel(lvl); });
            crumbs.appendChild(cbBtn);
          })(c, rState.navPath[c]);
        }

        dirBar.appendChild(crumbs);
        panel.appendChild(dirBar);
      }

      // 5. Status & Progress
      var statusRow = document.createElement('div');
      statusRow.className = 'ss-res-status';

      var stText = document.createElement('span');
      stText.className = 'ss-res-status-text';
      stText.textContent = rState.statusText;
      statusRow.appendChild(stText);

      var sumText = document.createElement('span');
      sumText.className = 'ss-res-summary';
      statusRow.appendChild(sumText);
      panel.appendChild(statusRow);

      var progTrack = document.createElement('div');
      progTrack.className = 'ss-res-prog';
      var progBar = document.createElement('div');
      progBar.className = 'ss-res-prog-bar';
      progBar.style.width = rState.progressPct + '%';
      progTrack.appendChild(progBar);
      panel.appendChild(progTrack);

      // 6. List
      var listWrap = document.createElement('div');
      listWrap.className = 'ss-res-list';
      panel.appendChild(listWrap);

      // 7. Footer
      var foot = document.createElement('div');
      foot.className = 'ss-res-foot';
      var footL = document.createElement('span');
      footL.textContent = '100% 本地提取 · 仅限个人复习 · 版权归授课教师';
      var footR = document.createElement('span');
      footR.textContent = '双击进文件夹';
      foot.appendChild(footL);
      foot.appendChild(footR);
      panel.appendChild(foot);
    }

    document.body.appendChild(panel);
    updatePanelStatusUI();
    if (!rState.isMinimized) {
      renderPanelList();
    }
  }

  function renderAll() {
    renderPill();
    renderPanel();
  }

  function openPanel() {
    if (!isAvailableOnCurrentPage()) {
      toast('请先进入课程详情页或资料详情页', true);
      return false;
    }
    if (bridge && typeof bridge.closeDdlPopover === 'function') {
      bridge.closeDdlPopover();
    }
    rState.isOpen = true;
    rState.isMinimized = false;
    renderAll();

    var ctxKey = getCurrentContextKey();
    if (!rState.isExtracting && !rState.isBatchRunning && rState.lastLoadedKey !== ctxKey) {
      extractResources();
    }
    return true;
  }

  // ==================== Lifecycle Hooks ====================
  function handleHookMessage(msg) {
    if (!msg || typeof msg !== 'object') return false;

    if (msg.type === 'COURSEWARE_QUERY_CAPTURED' && msg.payload && msg.payload.data) {
      var capItem = msg.payload.data;
      var capCourseId = capItem.courseid != null ? String(capItem.courseid).trim() : '';
      var capResId = capItem.id != null ? String(capItem.id).trim() : '';
      if (capCourseId && capResId) {
        passiveDetailCache.courseId = capCourseId;
        passiveDetailCache.resourceId = capResId;
        passiveDetailCache.item = capItem;
        passiveDetailCache.capturedAt = Date.now();
      }
      return true;
    }

    if (msg.type === 'RESOURCE_LIST_PROGRESS' && msg.requestId) {
      var p = pendingReqs[msg.requestId];
      if (p) {
        if (typeof p.resetTimer === 'function') p.resetTimer();
        if (typeof p.onProgress === 'function') p.onProgress(msg);
      }
      return true;
    }

    if ((msg.type === 'RESOURCE_LIST_RESULT' || msg.type === 'RESOURCE_DETAIL_RESULT') && msg.requestId) {
      var req = pendingReqs[msg.requestId];
      if (req) {
        clearTimeout(req.timer);
        delete pendingReqs[msg.requestId];
        req.resolve(msg);
      }
      return true;
    }

    return false;
  }

  function onRouteChange() {
    var hub = getHub();
    var info = hub ? hub.parsePageParams(window.location.href) : { courseid: '', id: '' };
    var mode = hub ? hub.getResourcePageMode(window.location.href) : 'none';

    if (mode === 'none') {
      rState.extractRunId++;
      if (rState.isBatchRunning) rState.batchRunId++;
      rState.activeBatchId = 0;
      rState.isExtracting = false;
      rState.isBatchRunning = false;
      rState.isOpen = false;
      rState.isMinimized = false;
      removePanel();
      removePill();
      return;
    }

    if (info.courseid !== rState.courseId || mode !== rState.mode || (mode === 'resource' && info.id !== rState.resourceId)) {
      rState.extractRunId++;
      if (rState.isBatchRunning) rState.batchRunId++;
      rState.activeBatchId = 0;
      rState.isExtracting = false;
      rState.isBatchRunning = false;
      rState.courseId = info.courseid;
      rState.resourceId = info.id || '';
      rState.mode = mode;
      rState.navPath = [];
      rState.items = [];
      rState.lastLoadedKey = '';
      rState.searchQuery = '';
      clearSelection();
      if (rState.isOpen) {
        extractResources();
      }
    }
    renderAll();
  }

  function onDomMutation() {
    var avail = isAvailableOnCurrentPage();
    var hasPill = Boolean(document.getElementById(WIDGET_ID));
    if (avail && !hasPill) {
      renderPill();
    } else if (!avail && (hasPill || document.getElementById(PANEL_ID))) {
      removePill();
      removePanel();
    } else if (avail && hasPill) {
      var hasDdl = Boolean(bridge && bridge.shouldShowDdlWidget && bridge.shouldShowDdlWidget());
      var wrap = document.getElementById(WIDGET_ID);
      if (wrap) wrap.classList.toggle('has-ddl', hasDdl);
    }
  }

  function getStatus() {
    var hub = getHub();
    var avail = isAvailableOnCurrentPage();
    var mode = avail && hub ? hub.getResourcePageMode(window.location.href) : 'none';
    var files = rState.items.filter(function (r) { return r.kind !== 'folder'; });
    var readyCount = files.filter(function (r) { return Boolean(r.oss); }).length;
    var folderCount = rState.items.length - files.length;
    return {
      available: avail,
      mode: mode,
      isOpen: rState.isOpen,
      isExtracting: rState.isExtracting,
      courseName: (bridge && bridge.readCourseNameFromDom && bridge.readCourseNameFromDom()) || rState.courseName || '',
      itemCount: rState.items.length,
      readyCount: readyCount,
      folderCount: folderCount
    };
  }

  function init(opts) {
    bridge = opts || {};
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && rState.isOpen && !rState.isMinimized) {
        var panel = document.getElementById(PANEL_ID);
        if (panel && document.activeElement && panel.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') {
          return;
        }
        rState.isOpen = false;
        renderAll();
      }
    });
    renderPill();
  }

  root.SlideSaverResourceUI = {
    init: init,
    openPanel: openPanel,
    handleHookMessage: handleHookMessage,
    onRouteChange: onRouteChange,
    onDomMutation: onDomMutation,
    refreshBadges: function () {
      if (rState.isOpen && !rState.isMinimized) renderPanelList();
    },
    getStatus: getStatus,
    isAvailable: isAvailableOnCurrentPage
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
