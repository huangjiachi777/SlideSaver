(function () {
  'use strict';

  if (window.__JMU_PPT_CONTENT_LOADED__) return;
  window.__JMU_PPT_CONTENT_LOADED__ = true;

  var Parser = globalThis.JmuPptParser;
  var MESSAGE_SOURCE = 'JMU_PPT_SAVER';
  var BAR_ID = 'jmu-ppt-saver-bar';
  var STORAGE_QUALITY_KEY = 'jmu_ppt_saver_quality';
  var CONCURRENCY = 4;
  var MAX_RETRIES = 2;

  var QUALITY_OPTIONS = [
    { value: 'high', label: '高清推荐 (JPEG 90%)' },
    { value: 'lossless', label: '原图无损 (体积较大)' },
    { value: 'compact', label: '小体积 (JPEG 70%)' },
    { value: 'handout', label: 'A4 笔记讲义版 (2合1+横线)' }
  ];

  // ==================== Local Export History ("✓ 已导出" Badges) ====================
  var STORAGE_HISTORY_KEY = 'slidesaver_export_history';
  var exportHistoryCache = Object.create(null);

  function loadExportHistory(cb) {
    if (!chrome || !chrome.storage || !chrome.storage.local) {
      if (cb) cb(exportHistoryCache);
      return;
    }
    chrome.storage.local.get([STORAGE_HISTORY_KEY], function (res) {
      var data = res && res[STORAGE_HISTORY_KEY];
      if (data && typeof data === 'object') {
        exportHistoryCache = data;
      }
      refreshAllExportedBadges();
      if (cb) cb(exportHistoryCache);
    });
  }

  function recordExportHistory(key, info) {
    if (!key) return;
    exportHistoryCache[key] = {
      title: info.title || '',
      kind: info.kind || 'ppt',
      format: info.format || 'pdf',
      exportedAt: Date.now()
    };
    var keys = Object.keys(exportHistoryCache);
    if (keys.length > 300) {
      keys.sort(function (a, b) {
        return (exportHistoryCache[b].exportedAt || 0) - (exportHistoryCache[a].exportedAt || 0);
      });
      for (var i = 300; i < keys.length; i++) {
        delete exportHistoryCache[keys[i]];
      }
    }
    if (chrome && chrome.storage && chrome.storage.local) {
      var obj = {};
      obj[STORAGE_HISTORY_KEY] = exportHistoryCache;
      chrome.storage.local.set(obj);
    }
    refreshAllExportedBadges();
  }

  function formatHistoryTime(ms) {
    if (!ms) return '';
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    return (
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0') + ' ' +
      String(d.getHours()).padStart(2, '0') + ':' +
      String(d.getMinutes()).padStart(2, '0')
    );
  }

  function getUrlParam(name) {
    var href = window.location.href || '';
    var hashIdx = href.indexOf('#');
    var query = '';
    if (hashIdx !== -1) {
      var h = href.slice(hashIdx + 1);
      var qIdx = h.indexOf('?');
      if (qIdx !== -1) query = h.slice(qIdx + 1);
    }
    if (!query && window.location.search) {
      query = window.location.search.slice(1);
    }
    try {
      return new URLSearchParams(query).get(name) || '';
    } catch (e) {
      return '';
    }
  }

  function getCurrentPptHistoryKey() {
    var interactId = getUrlParam('interactid');
    if (interactId) return 'ppt:' + interactId;
    var t = state.title || readDomTitle();
    return t ? 'ppt:' + t : '';
  }

  function getCurrentExamHistoryKey() {
    var paperId = getUrlParam('testpaperid');
    if (paperId) return 'exam:' + paperId;
    return examState && examState.paper && examState.paper.title ? 'exam:' + examState.paper.title : '';
  }

  function getCurrentInteractHistoryKey(paper) {
    var target = paper || (interactState && interactState.paper) || null;
    return target && target.title ? 'interact:' + target.title : '';
  }

  function applyExportedBadge(elId, historyKey) {
    var badge = document.getElementById(elId);
    if (!badge) return;
    var rec = historyKey ? exportHistoryCache[historyKey] : null;
    if (rec) {
      badge.style.display = 'inline-flex';
      badge.textContent = '✓ 已导出';
      badge.title = '上次导出：' + formatHistoryTime(rec.exportedAt) + ' (' + String(rec.format || '').toUpperCase() + ')';
    } else {
      badge.style.display = 'none';
    }
  }

  function refreshAllExportedBadges() {
    applyExportedBadge('jmu-ppt-exported-badge', getCurrentPptHistoryKey());
    applyExportedBadge('jmu-exam-exported-badge', getCurrentExamHistoryKey());
    applyExportedBadge('jmu-interact-exported-badge', getCurrentInteractHistoryKey());
    if (ResourceUI && typeof ResourceUI.refreshBadges === 'function') {
      ResourceUI.refreshBadges();
    }
  }

  var state = {
    slides: [],
    title: '',
    capturedUrl: '',
    capturedAt: 0,
    totalRawItems: 0,
    skippedCount: 0,
    seenEndpointCount: 0,
    quality: 'high',
    isExporting: false,
    progressText: '',
    lastError: '',
    mountMode: 'none' // 'nav' | 'floating' | 'none'
  };

  var mountTimer = null;

  function loadSavedQuality() {
    if (!chrome || !chrome.storage || !chrome.storage.local) return;
    chrome.storage.local.get([STORAGE_QUALITY_KEY], function (res) {
      var saved = res && res[STORAGE_QUALITY_KEY];
      if (saved === 'high' || saved === 'lossless' || saved === 'compact' || saved === 'handout') {
        state.quality = saved;
        syncSelectUI();
      }
    });
  }

  function saveQuality(val) {
    if (val !== 'high' && val !== 'lossless' && val !== 'compact' && val !== 'handout') return;
    state.quality = val;
    syncSelectUI();
    if (chrome && chrome.storage && chrome.storage.local) {
      var obj = {};
      obj[STORAGE_QUALITY_KEY] = val;
      chrome.storage.local.set(obj);
    }
  }

  function syncSelectUI() {
    var select = document.getElementById('jmu-ppt-quality-select');
    if (select && select.value !== state.quality) {
      select.value = state.quality;
    }
  }

  function findNavContainer() {
    return (
      document.querySelector('.view-classroom .classroom-layout .classroom-nav') ||
      document.querySelector('.view-classroom .classroom-nav') ||
      document.querySelector('.classroom-nav')
    );
  }

  function readDomTitle() {
    var nav = findNavContainer();
    if (!nav) return '';
    var p = nav.querySelector('p');
    if (p && p.textContent && p.textContent.trim()) {
      return p.textContent.trim();
    }
    return '';
  }

  function removeBar() {
    if (mountTimer) {
      clearInterval(mountTimer);
      mountTimer = null;
    }
    var existing = document.getElementById(BAR_ID);
    if (existing && existing.parentNode) {
      existing.parentNode.removeChild(existing);
    }
    state.mountMode = 'none';
  }

  function updateButtonUI() {
    var btn = document.getElementById('jmu-ppt-download-btn');
    var select = document.getElementById('jmu-ppt-quality-select');
    var diagBtn = document.getElementById('jmu-ppt-diag-btn');

    if (btn) {
      if (state.isExporting) {
        btn.disabled = true;
        btn.textContent = state.progressText || '正在生成 PDF...';
        btn.classList.add('is-busy');
      } else {
        btn.disabled = false;
        btn.textContent = '下载 PDF (' + state.slides.length + '页)';
        btn.classList.remove('is-busy');
      }
    }

    if (select) {
      select.disabled = state.isExporting;
      select.value = state.quality;
    }

    if (diagBtn) {
      diagBtn.style.display = state.lastError ? 'inline-flex' : 'none';
    }

    applyExportedBadge('jmu-ppt-exported-badge', getCurrentPptHistoryKey());
  }

  function buildBarElement(isFloating) {
    var bar = document.createElement('div');
    bar.id = BAR_ID;
    bar.className = isFloating ? 'jmu-ppt-bar is-floating' : 'jmu-ppt-bar is-inline';

    var select = document.createElement('select');
    select.id = 'jmu-ppt-quality-select';
    select.className = 'jmu-ppt-select';
    select.title = '选择导出清晰度';

    for (var i = 0; i < QUALITY_OPTIONS.length; i++) {
      var opt = document.createElement('option');
      opt.value = QUALITY_OPTIONS[i].value;
      opt.textContent = QUALITY_OPTIONS[i].label;
      if (QUALITY_OPTIONS[i].value === state.quality) {
        opt.selected = true;
      }
      select.appendChild(opt);
    }

    select.addEventListener('change', function () {
      saveQuality(select.value);
    });

    var btn = document.createElement('button');
    btn.id = 'jmu-ppt-download-btn';
    btn.type = 'button';
    btn.className = 'jmu-ppt-btn';
    btn.textContent = '下载 PDF (' + state.slides.length + '页)';
    btn.addEventListener('click', function () {
      startExport();
    });

    var diagBtn = document.createElement('button');
    diagBtn.id = 'jmu-ppt-diag-btn';
    diagBtn.type = 'button';
    diagBtn.className = 'jmu-ppt-diag-btn';
    diagBtn.textContent = '复制诊断';
    diagBtn.title = '复制脱敏排查信息';
    diagBtn.style.display = state.lastError ? 'inline-flex' : 'none';
    diagBtn.addEventListener('click', function () {
      copyDiagnosticsToClipboard(diagBtn);
    });

    var exportedBadge = document.createElement('span');
    exportedBadge.id = 'jmu-ppt-exported-badge';
    exportedBadge.className = 'jmu-exported-badge';
    exportedBadge.style.display = 'none';

    bar.appendChild(select);
    bar.appendChild(btn);
    bar.appendChild(exportedBadge);
    bar.appendChild(diagBtn);

    return bar;
  }

  function mountBar() {
    if (!state.slides.length) return;

    if (mountTimer) {
      clearInterval(mountTimer);
      mountTimer = null;
    }

    var attempts = 0;
    var maxAttempts = 25; // 25 * 200ms = 5s

    function tryMount() {
      if (!state.slides.length) {
        if (mountTimer) {
          clearInterval(mountTimer);
          mountTimer = null;
        }
        return true;
      }

      var nav = findNavContainer();
      if (nav) {
        var existing = document.getElementById(BAR_ID);
        if (existing && existing.parentNode === nav) {
          updateButtonUI();
          return true;
        }
        removeBar();
        nav.appendChild(buildBarElement(false));
        state.mountMode = 'nav';
        updateButtonUI();
        return true;
      }

      attempts++;
      if (attempts >= maxAttempts && document.body) {
        removeBar();
        document.body.appendChild(buildBarElement(true));
        state.mountMode = 'floating';
        updateButtonUI();
        return true;
      }
      return false;
    }

    if (!tryMount()) {
      mountTimer = setInterval(function () {
        if (tryMount() && mountTimer) {
          clearInterval(mountTimer);
          mountTimer = null;
        }
      }, 200);
    }
  }

  function showToast(message, isError) {
    var toast = document.getElementById('jmu-ppt-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'jmu-ppt-toast';
      toast.className = 'jmu-ppt-toast';
      (document.body || document.documentElement).appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.toggle('is-error', Boolean(isError));
    toast.classList.add('is-visible');

    clearTimeout(toast.__hideTimer);
    toast.__hideTimer = setTimeout(function () {
      toast.classList.remove('is-visible');
    }, isError ? 5000 : 3000);
  }

  function buildDiagnostics() {
    var ddlBuckets = TodoRadar ? TodoRadar.buildDdlBuckets(ddlState.items) : null;
    return {
      version: chrome.runtime && chrome.runtime.getManifest ? chrome.runtime.getManifest().version : 'unknown',
      platform: window.location.hostname === 'kt.jmu.edu.cn' ? '集美大学智慧教学平台' : '课堂派',
      hasClassroomNav: Boolean(findNavContainer()),
      mountMode: state.mountMode,
      seenEndpointCount: state.seenEndpointCount,
      slidesCount: state.slides.length,
      totalRawItems: state.totalRawItems,
      skippedCount: state.skippedCount,
      quality: state.quality,
      examReady: Boolean(examState && examState.paper && examState.paper.questions.length > 0),
      interactReady: Boolean(interactState && interactState.paper && interactState.paper.questions.length > 0),
      resourceAvailable: Boolean(ResourceUI && ResourceUI.isAvailable && ResourceUI.isAvailable()),
      ddlPendingCount: ddlBuckets ? ddlBuckets.withDeadline.length : 0,
      hasError: Boolean(state.lastError || (examState && examState.lastError) || (interactState && interactState.lastError))
    };
  }

  function copyDiagnosticsToClipboard(triggerBtn) {
    var text = JSON.stringify(buildDiagnostics(), null, 2);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(function () {
          showToast('已复制脱敏诊断信息到剪贴板', false);
          if (triggerBtn) {
            var old = triggerBtn.textContent;
            triggerBtn.textContent = '已复制';
            setTimeout(function () {
              triggerBtn.textContent = old;
            }, 1500);
          }
        })
        .catch(function () {
          showToast('复制失败，请从控制台查看诊断信息', true);
          console.info('[SlideSaver 诊断]', text);
        });
    } else {
      console.info('[SlideSaver 诊断]', text);
      showToast('诊断信息已输出到开发者工具控制台', false);
    }
  }

  function fetchImageViaBackground(url) {
    return new Promise(function (resolve, reject) {
      chrome.runtime.sendMessage({ action: 'FETCH_IMAGE', url: url }, function (resp) {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message || '后台通信失败'));
          return;
        }
        if (!resp || !resp.ok || !resp.dataUrl) {
          var err = new Error((resp && resp.error) || '后台拉取图片失败');
          err.httpStatus = resp && resp.status ? resp.status : 0;
          reject(err);
          return;
        }
        resolve(resp);
      });
    });
  }

  function loadHtmlImage(src, useCrossOrigin) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      if (useCrossOrigin) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = function () {
        if (!img.naturalWidth || !img.naturalHeight) {
          reject(new Error('图片尺寸无效'));
          return;
        }
        resolve(img);
      };
      img.onerror = function () {
        reject(new Error('图片解码失败'));
      };
      img.src = src;
    });
  }

  function canvasEncode(img, mime, quality) {
    var canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    var ctx = canvas.getContext('2d');
    if (mime === 'image/jpeg') {
      // Fill white background to avoid black artifacts on transparent PNG slides
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0);
    var dataUrl = mime === 'image/jpeg' ? canvas.toDataURL('image/jpeg', quality) : canvas.toDataURL('image/png');
    canvas.width = 0;
    canvas.height = 0;
    return dataUrl;
  }

  async function processSingleSlide(slide, qualityMode) {
    var fetched = null;
    try {
      fetched = await fetchImageViaBackground(slide.url);
    } catch (bgErr) {
      if (bgErr && bgErr.httpStatus === 403) {
        throw bgErr;
      }
      // Fallback: direct CORS image load (in case host is outside whitelist but allows CORS)
      var fallbackImg = await loadHtmlImage(slide.url, true);
      var fbMime = qualityMode === 'lossless' ? 'image/png' : 'image/jpeg';
      var fbQ = qualityMode === 'compact' ? 0.7 : 0.9;
      return {
        dataUrl: canvasEncode(fallbackImg, fbMime, fbQ),
        format: fbMime === 'image/png' ? 'PNG' : 'JPEG',
        width: fallbackImg.naturalWidth,
        height: fallbackImg.naturalHeight
      };
    }

    var img = await loadHtmlImage(fetched.dataUrl, false);
    var width = img.naturalWidth;
    var height = img.naturalHeight;

    if (qualityMode === 'lossless') {
      if (fetched.mimeType === 'image/png') {
        return { dataUrl: fetched.dataUrl, format: 'PNG', width: width, height: height };
      }
      if (fetched.mimeType === 'image/jpeg') {
        return { dataUrl: fetched.dataUrl, format: 'JPEG', width: width, height: height };
      }
      return {
        dataUrl: canvasEncode(img, 'image/png'),
        format: 'PNG',
        width: width,
        height: height
      };
    }

    var jpegQuality = qualityMode === 'compact' ? 0.7 : 0.9;
    return {
      dataUrl: canvasEncode(img, 'image/jpeg', jpegQuality),
      format: 'JPEG',
      width: width,
      height: height
    };
  }

  async function processWithRetry(slide, qualityMode) {
    var lastErr = null;
    for (var attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        return await processSingleSlide(slide, qualityMode);
      } catch (err) {
        lastErr = err;
        if (err && err.httpStatus === 403) {
          throw err;
        }
        if (attempt < MAX_RETRIES) {
          await new Promise(function (r) {
            setTimeout(r, 500 * (attempt + 1));
          });
        }
      }
    }
    throw lastErr || new Error('第 ' + slide.index + ' 页加载失败');
  }

  async function mapWithConcurrency(items, limit, worker) {
    var results = new Array(items.length);
    var nextIndex = 0;

    async function runner() {
      while (true) {
        var current = nextIndex++;
        if (current >= items.length) return;
        results[current] = await worker(items[current], current);
      }
    }

    var workers = [];
    var count = Math.min(limit, items.length);
    for (var i = 0; i < count; i++) {
      workers.push(runner());
    }
    await Promise.all(workers);
    return results;
  }

  async function startExport() {
    if (state.isExporting) return;
    if (!state.slides.length) {
      showToast('尚未捕获到 PPT 课件数据，请刷新课件页面重试', true);
      return;
    }

    if (!globalThis.jspdf || !globalThis.jspdf.jsPDF) {
      state.lastError = 'jsPDF 库未加载';
      updateButtonUI();
      showToast('PDF 引擎未正确加载，请刷新页面重试', true);
      return;
    }

    state.isExporting = true;
    state.lastError = '';
    var total = state.slides.length;
    var done = 0;
    state.progressText = '下载图片 0/' + total + '...';
    updateButtonUI();

    try {
      var fetchQuality = state.quality === 'handout' ? 'high' : state.quality;
      var processedSlides = await mapWithConcurrency(
        state.slides,
        CONCURRENCY,
        async function (slide) {
          var result = await processWithRetry(slide, fetchQuality);
          done++;
          state.progressText = '下载图片 ' + done + '/' + total + '...';
          updateButtonUI();
          return result;
        }
      );

      state.progressText = state.quality === 'handout' ? '正在排版 A4 讲义...' : '正在合成 PDF...';
      updateButtonUI();

      // Yield a tick so the UI updates before synchronous PDF compilation
      await new Promise(function (r) {
        setTimeout(r, 30);
      });

      var latestTitle = Parser.extractTitle({
        pageUrl: window.location.href,
        domTitle: readDomTitle(),
        slides: state.slides,
        fallback: state.title || '课堂派PPT'
      });
      var filename = Parser.sanitizeFilename(latestTitle);

      if (state.quality === 'handout') {
        if (!PdfRenderer || typeof PdfRenderer.exportSlidesHandoutPdf !== 'function') {
          throw new Error('A4 讲义排版引擎未加载，请刷新页面重试');
        }
        var handoutName = filename + '_笔记讲义版.pdf';
        var handoutRes = await PdfRenderer.exportSlidesHandoutPdf(processedSlides, {
          title: filename,
          filename: handoutName
        });
        recordExportHistory(getCurrentPptHistoryKey(), {
          title: filename,
          kind: 'ppt',
          format: 'A4讲义PDF'
        });
        state.progressText = '已保存讲义 ✓';
        updateButtonUI();
        showToast('《' + handoutName + '》导出完成（共 ' + handoutRes.pageCount + ' 页 A4）', false);
      } else {
        var jsPDF = globalThis.jspdf.jsPDF;
        var first = processedSlides[0];
        var firstW = first.width * 0.75;
        var firstH = first.height * 0.75;

        var pdf = new jsPDF({
          orientation: firstW > firstH ? 'landscape' : 'portrait',
          unit: 'pt',
          format: [firstW, firstH],
          compress: true
        });

        for (var i = 0; i < processedSlides.length; i++) {
          var page = processedSlides[i];
          var w = page.width * 0.75;
          var h = page.height * 0.75;

          if (i > 0) {
            pdf.addPage([w, h], w > h ? 'landscape' : 'portrait');
          }
          pdf.addImage(page.dataUrl, page.format, 0, 0, w, h, undefined, 'FAST');
        }

        pdf.save(filename + '.pdf');
        recordExportHistory(getCurrentPptHistoryKey(), {
          title: filename,
          kind: 'ppt',
          format: 'PDF'
        });
        state.progressText = '已保存 PDF ✓';
        updateButtonUI();
        showToast('《' + filename + '.pdf》导出完成（共 ' + total + ' 页）', false);
      }

      setTimeout(function () {
        state.isExporting = false;
        state.progressText = '';
        updateButtonUI();
      }, 1800);
    } catch (err) {
      console.error('[SlideSaver] 导出失败:', err);
      state.isExporting = false;
      state.progressText = '';
      state.lastError = err && err.message ? err.message : '未知导出错误';
      updateButtonUI();
      showToast('导出失败：' + state.lastError, true);
    }
  }

  function handleCapturedPayload(msg) {
    if (!msg || !msg.payload) return;

    var extracted = Parser.extractSlidesFromPayload(msg.payload, window.location.protocol);
    state.totalRawItems = extracted.totalRawItems;
    state.skippedCount = extracted.skippedCount;

    if (!extracted.slides.length) {
      state.lastError = '拦截到接口但未解析到图片地址（原始条目数：' + extracted.totalRawItems + '）';
      return;
    }

    state.slides = extracted.slides;
    state.capturedUrl = window.location.href;
    state.capturedAt = msg.capturedAt || Date.now();
    state.lastError = '';
    state.title = Parser.extractTitle({
      pageUrl: window.location.href,
      domTitle: readDomTitle(),
      slides: extracted.slides,
      payload: msg.payload
    });

    mountBar();
    refreshAllExportedBadges();
  }

  // ==================== Test Review Page Export Module ====================
  var Exam = globalThis.SlideSaverExam;
  var DocxBuilder = globalThis.SlideSaverDocx;
  var PdfRenderer = globalThis.SlideSaverPdf;
  var EXAM_BAR_ID = 'jmu-exam-saver-bar';
  var STORAGE_EXAM_MODE_KEY = 'jmu_exam_saver_mode';
  var STORAGE_EXAM_FORMAT_KEY = 'jmu_exam_saver_format';

  var examState = {
    statusPayload: null,
    listPayload: null,
    paper: null,
    capturedUrl: '',
    capturedAt: 0,
    mode: 'review',   // 'review' | 'practice' | 'wrong'
    format: 'md',     // 'md' | 'word' | 'pdf'
    isExporting: false,
    progressText: '',
    lastError: '',
    mountMode: 'none'
  };

  var examMountTimer = null;
  var examDomPollTimer = null;

  function isTestDetailRoute() {
    var hash = window.location.hash || '';
    if (/class_studentTestDetail/i.test(hash)) return true;
    return Boolean(document.querySelector('.studentTestDetail-testpaper-view .student-detail-question-block'));
  }

  function syncInteractSelectPrefs() {
    var iMode = document.getElementById('jmu-interact-mode-select');
    var iFmt = document.getElementById('jmu-interact-format-select');
    if (iMode && iMode.querySelector('option[value="' + examState.mode + '"]')) {
      iMode.value = examState.mode;
    }
    if (iFmt) {
      iFmt.value = examState.format;
    }
  }

  function loadSavedExamPrefs() {
    if (!chrome || !chrome.storage || !chrome.storage.local) return;
    chrome.storage.local.get([STORAGE_EXAM_MODE_KEY, STORAGE_EXAM_FORMAT_KEY], function (res) {
      if (!res) return;
      var savedMode = res[STORAGE_EXAM_MODE_KEY];
      var savedFormat = res[STORAGE_EXAM_FORMAT_KEY];
      if (savedMode === 'review' || savedMode === 'practice' || savedMode === 'wrong') {
        examState.mode = savedMode;
      }
      if (savedFormat === 'md' || savedFormat === 'word' || savedFormat === 'pdf') {
        examState.format = savedFormat;
      }
      updateExamBarUI();
      syncInteractSelectPrefs();
    });
  }

  function saveExamPrefs(mode, format) {
    var toSave = {};
    if (mode === 'review' || mode === 'practice' || mode === 'wrong') {
      examState.mode = mode;
      toSave[STORAGE_EXAM_MODE_KEY] = mode;
    }
    if (format === 'md' || format === 'word' || format === 'pdf') {
      examState.format = format;
      toSave[STORAGE_EXAM_FORMAT_KEY] = format;
    }
    updateExamBarUI();
    syncInteractSelectPrefs();
    if (chrome && chrome.storage && chrome.storage.local && Object.keys(toSave).length > 0) {
      chrome.storage.local.set(toSave);
    }
  }

  function findExamHeaderContainer() {
    return (
      document.querySelector('.studentTestDetail-hader-box .head-cont') ||
      document.querySelector('.studentTestDetail-header-box .head-cont') ||
      document.querySelector('.studentTestDetail-hader-box') ||
      document.querySelector('.studentTestDetail-header-box')
    );
  }

  function removeExamBar() {
    if (examMountTimer) {
      clearInterval(examMountTimer);
      examMountTimer = null;
    }
    var existing = document.getElementById(EXAM_BAR_ID);
    if (existing && existing.parentNode) {
      existing.parentNode.removeChild(existing);
    }
    examState.mountMode = 'none';
  }

  function stopExamDomPolling() {
    if (examDomPollTimer) {
      clearInterval(examDomPollTimer);
      examDomPollTimer = null;
    }
  }

  function updateExamBarUI() {
    var modeSel = document.getElementById('jmu-exam-mode-select');
    var fmtSel = document.getElementById('jmu-exam-format-select');
    var btn = document.getElementById('jmu-exam-export-btn');
    if (!examState.paper || !Exam) return;

    var stats = Exam.getPaperStats(examState.paper);

    if (modeSel) {
      modeSel.disabled = examState.isExporting;
      modeSel.value = examState.mode;
      var wrongOpt = modeSel.querySelector('option[value="wrong"]');
      if (wrongOpt) {
        wrongOpt.textContent = '仅错题 (' + stats.missedCount + '题)';
      }
    }

    if (fmtSel) {
      fmtSel.disabled = examState.isExporting;
      fmtSel.value = examState.format;
    }

    if (btn) {
      if (examState.isExporting) {
        btn.disabled = true;
        btn.textContent = examState.progressText || '正在导出...';
        btn.classList.add('is-busy');
      } else {
        btn.disabled = false;
        btn.classList.remove('is-busy');
        if (examState.mode === 'wrong') {
          btn.textContent = '导出错题 (' + stats.missedCount + '题)';
        } else {
          btn.textContent = '导出试卷 (' + stats.total + '题)';
        }
      }
    }

    applyExportedBadge('jmu-exam-exported-badge', getCurrentExamHistoryKey());
  }

  function buildExamBarElement(isFloating) {
    var bar = document.createElement('div');
    bar.id = EXAM_BAR_ID;
    bar.className = isFloating
      ? 'jmu-ppt-bar jmu-exam-bar is-floating'
      : 'jmu-ppt-bar jmu-exam-bar is-exam-header';

    var stats = Exam && examState.paper ? Exam.getPaperStats(examState.paper) : { total: 0, missedCount: 0 };

    var modeSel = document.createElement('select');
    modeSel.id = 'jmu-exam-mode-select';
    modeSel.className = 'jmu-ppt-select';
    modeSel.title = '选择导出复习模式';
    [
      { value: 'review', label: '完整复习版' },
      { value: 'practice', label: '空白刷题版' },
      { value: 'wrong', label: '仅错题 (' + stats.missedCount + '题)' }
    ].forEach(function (optInfo) {
      var opt = document.createElement('option');
      opt.value = optInfo.value;
      opt.textContent = optInfo.label;
      if (optInfo.value === examState.mode) opt.selected = true;
      modeSel.appendChild(opt);
    });
    modeSel.addEventListener('change', function () {
      saveExamPrefs(modeSel.value, null);
    });

    var fmtSel = document.createElement('select');
    fmtSel.id = 'jmu-exam-format-select';
    fmtSel.className = 'jmu-ppt-select';
    fmtSel.title = '选择文档格式';
    [
      { value: 'md', label: 'Markdown (.md)' },
      { value: 'word', label: 'Word (.docx)' },
      { value: 'pdf', label: 'PDF (.pdf)' }
    ].forEach(function (optInfo) {
      var opt = document.createElement('option');
      opt.value = optInfo.value;
      opt.textContent = optInfo.label;
      if (optInfo.value === examState.format) opt.selected = true;
      fmtSel.appendChild(opt);
    });
    fmtSel.addEventListener('change', function () {
      saveExamPrefs(null, fmtSel.value);
    });

    var btn = document.createElement('button');
    btn.id = 'jmu-exam-export-btn';
    btn.type = 'button';
    btn.className = 'jmu-ppt-btn';
    btn.textContent = '导出试卷 (' + stats.total + '题)';
    btn.addEventListener('click', function () {
      startExamExport();
    });

    var exportedBadge = document.createElement('span');
    exportedBadge.id = 'jmu-exam-exported-badge';
    exportedBadge.className = 'jmu-exported-badge';
    exportedBadge.style.display = 'none';

    bar.appendChild(modeSel);
    bar.appendChild(fmtSel);
    bar.appendChild(btn);
    bar.appendChild(exportedBadge);
    return bar;
  }

  function mountExamBar() {
    if (!examState.paper || !examState.paper.questions.length || !isTestDetailRoute()) return;

    if (examMountTimer) {
      clearInterval(examMountTimer);
      examMountTimer = null;
    }

    var attempts = 0;
    var maxAttempts = 20;

    function tryMountExam() {
      if (!examState.paper || !isTestDetailRoute()) {
        if (examMountTimer) {
          clearInterval(examMountTimer);
          examMountTimer = null;
        }
        return true;
      }

      var header = findExamHeaderContainer();
      if (header) {
        var existing = document.getElementById(EXAM_BAR_ID);
        if (existing && existing.parentNode === header) {
          updateExamBarUI();
          return true;
        }
        removeExamBar();
        if (window.getComputedStyle(header).position === 'static') {
          header.style.position = 'relative';
        }
        header.appendChild(buildExamBarElement(false));
        examState.mountMode = 'header';
        updateExamBarUI();
        return true;
      }

      attempts++;
      if (attempts >= maxAttempts && document.body) {
        removeExamBar();
        document.body.appendChild(buildExamBarElement(true));
        examState.mountMode = 'floating';
        updateExamBarUI();
        return true;
      }
      return false;
    }

    if (!tryMountExam()) {
      examMountTimer = setInterval(function () {
        if (tryMountExam() && examMountTimer) {
          clearInterval(examMountTimer);
          examMountTimer = null;
        }
      }, 250);
    }
  }

  function triggerBlobDownload(content, mimeType, filename) {
    var blob = new Blob([content], { type: mimeType });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    (document.body || document.documentElement).appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 3000);
  }

  async function buildEmbeddedImageAssets(paper, onProgress) {
    var urls = Exam.collectAllImageUrls(paper, window.location.protocol);
    var assets = Object.create(null);
    if (!urls.length) return assets;

    function reportProgress(doneCount) {
      var text = '内嵌附图 ' + doneCount + '/' + urls.length + '...';
      if (typeof onProgress === 'function') {
        onProgress(text);
      } else {
        examState.progressText = text;
        updateExamBarUI();
      }
    }

    reportProgress(0);

    var done = 0;
    await mapWithConcurrency(urls, 3, async function (url) {
      try {
        var resp = await fetchImageViaBackground(url);
        if (resp && resp.ok && resp.dataUrl) {
          var width = 480;
          var height = 280;
          try {
            var img = await loadHtmlImage(resp.dataUrl, false);
            width = img.naturalWidth || width;
            height = img.naturalHeight || height;
          } catch (e) {
            // Keep default dimensions if decode fails
          }
          assets[url] = { dataUrl: resp.dataUrl, width: width, height: height };
        }
      } catch (e) {
        // Skip unreachable image
      } finally {
        done++;
        reportProgress(done);
      }
    });
    return assets;
  }

  async function startExamExport(overrideMode, overrideFormat) {
    if (!Exam) {
      showToast('试卷导出模块未加载，请刷新页面重试', true);
      return;
    }
    if (examState.isExporting) return;

    // Ensure latest paper data (try DOM fallback on-demand if API was not caught)
    if (!examState.paper && isTestDetailRoute()) {
      var domPaper = Exam.parseExamFromDom(document, window.location.protocol);
      if (domPaper && domPaper.questions.length > 0) {
        examState.paper = domPaper;
        examState.capturedUrl = window.location.href;
        examState.capturedAt = Date.now();
      }
    }

    if (!examState.paper || !examState.paper.questions.length) {
      showToast('未读取到试卷题目，请等待页面加载完成或刷新重试', true);
      return;
    }

    var mode = overrideMode || examState.mode;
    var format = overrideFormat || examState.format;
    var filtered = Exam.filterPaperByMode(examState.paper, mode);

    if (mode === 'wrong' && filtered.questions.length === 0) {
      showToast('恭喜！本卷全部拿满分数，暂无错题可导出', false);
      return;
    }

    examState.isExporting = true;
    examState.lastError = '';
    examState.progressText = '正在生成文档...';
    updateExamBarUI();

    try {
      if (format === 'md') {
        var mdText = Exam.generateMarkdown(examState.paper, mode);
        var mdFile = Exam.getExportFilename(examState.paper, mode, 'md');
        triggerBlobDownload('\uFEFF' + mdText, 'text/markdown;charset=utf-8', mdFile);
        showToast('已导出《' + mdFile + '》（共 ' + filtered.questions.length + ' 题）', false);
      } else if (format === 'word') {
        if (!DocxBuilder) throw new Error('Word 生成引擎未加载，请刷新页面重试');
        var wordAssets = await buildEmbeddedImageAssets(filtered);
        examState.progressText = '正在打包 Word...';
        updateExamBarUI();
        var docxBytes = DocxBuilder.buildExamDocxBytes(filtered, mode, {
          imageAssets: wordAssets
        });
        var docxFile = Exam.getExportFilename(examState.paper, mode, 'docx');
        triggerBlobDownload(
          docxBytes,
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          docxFile
        );
        showToast('已导出原生 Word《' + docxFile + '》（共 ' + filtered.questions.length + ' 题）', false);
      } else if (format === 'pdf') {
        if (!PdfRenderer) throw new Error('PDF 排版引擎未加载，请刷新页面重试');
        var pdfAssets = await buildEmbeddedImageAssets(filtered);
        examState.progressText = '正在排版生成 PDF...';
        updateExamBarUI();
        await new Promise(function (r) { setTimeout(r, 25); });
        var pdfFile = Exam.getExportFilename(examState.paper, mode, 'pdf');
        var pdfResult = await PdfRenderer.exportExamDirectPdf(filtered, mode, {
          imageAssets: pdfAssets,
          filename: pdfFile
        });
        showToast(
          '已直接保存《' + pdfFile + '》（共 ' + pdfResult.pageCount + ' 页 A4）',
          false
        );
      }

      recordExportHistory(getCurrentExamHistoryKey(), {
        title: examState.paper.title,
        kind: 'exam',
        format: format
      });

      examState.progressText = '导出完成 ✓';
      updateExamBarUI();
      setTimeout(function () {
        examState.isExporting = false;
        examState.progressText = '';
        updateExamBarUI();
      }, 1500);
    } catch (err) {
      console.error('[SlideSaver] 试卷导出失败:', err);
      examState.isExporting = false;
      examState.progressText = '';
      examState.lastError = err && err.message ? err.message : '试卷导出失败';
      updateExamBarUI();
      showToast('导出失败：' + examState.lastError, true);
    }
  }

  function rebuildExamPaperFromApi() {
    if (!Exam || !examState.listPayload) return;
    if (!isTestDetailRoute()) return;

    var domTitleEl = document.querySelector('.studentTestDetail-hader-box .head-cont span');
    var domScoreEl = document.querySelector('.studentTestDetail-content .desc .top span');
    var domTimeEl = document.querySelector('.studentTestDetail-content .desc .bot');

    var paper = Exam.normalizeExamFromApi(examState.statusPayload, examState.listPayload, {
      pageProtocol: window.location.protocol,
      domTitle: domTitleEl ? domTitleEl.textContent.trim() : '',
      domEarnedScore: domScoreEl ? domScoreEl.textContent.trim() : '',
      domSubmitTime: domTimeEl ? domTimeEl.textContent.replace(/^本次测试提交时间[:：]\s*/, '').trim() : ''
    });

    if (paper && paper.questions.length > 0) {
      stopExamDomPolling();
      examState.paper = paper;
      examState.capturedUrl = window.location.href;
      examState.capturedAt = Date.now();
      examState.lastError = '';
      mountExamBar();
      refreshAllExportedBadges();
    }
  }

  // ==================== Interactive Quiz ("互动答题") Review Modal Module ====================
  var INTERACT_BAR_ID = 'jmu-interact-saver-bar';
  var interactState = {
    statePayload: null,
    stateCapturedAt: 0,
    subjectPayload: null,
    subjectCapturedAt: 0,
    paper: null,
    dialogSig: '',
    wasDialogOpen: false,
    isExporting: false,
    progressText: '',
    lastError: ''
  };

  function removeInteractiveModalBars() {
    var bars = document.querySelectorAll('#' + INTERACT_BAR_ID);
    for (var i = 0; i < bars.length; i++) {
      if (bars[i].parentNode) {
        bars[i].parentNode.removeChild(bars[i]);
      }
    }
  }

  function resetInteractiveState(clearPayloads) {
    interactState.paper = null;
    interactState.dialogSig = '';
    interactState.progressText = '';
    interactState.lastError = '';
    if (clearPayloads) {
      interactState.statePayload = null;
      interactState.stateCapturedAt = 0;
      interactState.subjectPayload = null;
      interactState.subjectCapturedAt = 0;
    }
  }

  function findInteractiveReviewDialog() {
    var dialogs = document.querySelectorAll('.el-dialog__wrapper .el-dialog');
    for (var i = 0; i < dialogs.length; i++) {
      var d = dialogs[i];
      var wrapper = d.parentElement;
      if (wrapper && window.getComputedStyle(wrapper).display === 'none') continue;
      if (window.getComputedStyle(d).display === 'none') continue;
      var items = d.querySelectorAll('.el-dialog__body > ul.content > li, ul.content > li');
      if (!items || !items.length) continue;
      // Strict safety guard: only attach to read-only review modals (disabled inputs)
      var disabled = d.querySelectorAll('.el-radio.is-disabled, .el-checkbox.is-disabled, .is-disabled');
      if (disabled && disabled.length > 0) {
        return d;
      }
    }
    return null;
  }

  function getInteractiveDialogMeta(dialog) {
    var titleEl = dialog.querySelector('.el-dialog__header .el-dialog__title, .el-dialog__title');
    var title = titleEl ? titleEl.textContent.trim() : '';
    var items = dialog.querySelectorAll('.el-dialog__body > ul.content > li, ul.content > li');
    var firstStemEl = items.length > 0 ? items[0].querySelector('.content-box') : null;
    var firstStem = firstStemEl ? (firstStemEl.textContent || '').replace(/\s+/g, '').slice(0, 40) : '';
    return {
      title: title,
      itemCount: items.length,
      firstStem: firstStem,
      signature: title + '|' + items.length + '|' + firstStem
    };
  }

  function getInteractSubjectIdentity(payload) {
    var subData = (payload && payload.data) || {};
    var step = subData.step || {};
    var rawLists =
      (Array.isArray(subData.subjectList) && subData.subjectList) ||
      (Array.isArray(subData.lists) && subData.lists) ||
      (Array.isArray(subData.list) && subData.list) ||
      [];
    var firstId = rawLists.length > 0 && rawLists[0] && rawLists[0].id != null ? String(rawLists[0].id) : '';
    return String(step.id || '') + '|' + String(step.title || '').trim() + '|' + rawLists.length + '|' + firstId;
  }

  function doesInteractSubjectMatchDialog(subjectPayload, dialogMeta) {
    if (!subjectPayload || !dialogMeta) return false;
    var subData = subjectPayload.data || {};
    var step = subData.step || {};
    var stepTitle = typeof step.title === 'string' ? step.title.trim() : '';
    var rawLists =
      (Array.isArray(subData.subjectList) && subData.subjectList) ||
      (Array.isArray(subData.lists) && subData.lists) ||
      (Array.isArray(subData.list) && subData.list) ||
      [];
    if (!rawLists.length) return false;

    if (dialogMeta.title && stepTitle && stepTitle !== dialogMeta.title) {
      return false;
    }
    if (dialogMeta.itemCount > 0 && rawLists.length !== dialogMeta.itemCount) {
      return false;
    }
    if (dialogMeta.firstStem && Exam) {
      var apiFirstRaw = String(rawLists[0].title || rawLists[0].content || '');
      var apiFirstClean = Exam.htmlToMarkdownText(apiFirstRaw, window.location.protocol).replace(/\s+/g, '').slice(0, 40);
      if (apiFirstClean.length >= 6 && dialogMeta.firstStem.length >= 6) {
        var prefixLen = Math.min(8, apiFirstClean.length, dialogMeta.firstStem.length);
        if (
          apiFirstClean.indexOf(dialogMeta.firstStem.slice(0, prefixLen)) === -1 &&
          dialogMeta.firstStem.indexOf(apiFirstClean.slice(0, prefixLen)) === -1
        ) {
          return false;
        }
      }
    }
    return true;
  }

  function resolveInteractivePaper(dialog) {
    if (!Exam || !dialog) return null;
    var meta = getInteractiveDialogMeta(dialog);

    if (interactState.subjectPayload && doesInteractSubjectMatchDialog(interactState.subjectPayload, meta)) {
      var useStatePayload =
        interactState.statePayload &&
        (!interactState.subjectCapturedAt || Math.abs(interactState.stateCapturedAt - interactState.subjectCapturedAt) <= 10000)
          ? interactState.statePayload
          : null;

      var apiPaper = Exam.normalizeInteractiveFromApi(
        useStatePayload,
        interactState.subjectPayload,
        { pageProtocol: window.location.protocol, domTitle: meta.title, allowStandardAnswer: true }
      );
      if (apiPaper && apiPaper.questions.length > 0) {
        var domCheck = Exam.parseInteractiveFromDom(dialog, window.location.protocol);
        if (domCheck && domCheck.questions.length === apiPaper.questions.length) {
          for (var i = 0; i < apiPaper.questions.length; i++) {
            if (!apiPaper.questions[i].myAnswerText && domCheck.questions[i].myAnswerText) {
              apiPaper.questions[i].myAnswerText = domCheck.questions[i].myAnswerText;
              for (var o = 0; o < apiPaper.questions[i].options.length; o++) {
                if (apiPaper.questions[i].options[o] && domCheck.questions[i].options[o]) {
                  apiPaper.questions[i].options[o].isSelected = domCheck.questions[i].options[o].isSelected;
                }
              }
            }
          }
        }
        return apiPaper;
      }
    }
    return Exam.parseInteractiveFromDom(dialog, window.location.protocol);
  }

  async function startInteractiveExport(paper, mode, format, triggerBtn, badgeEl) {
    if (!paper || !paper.questions.length || interactState.isExporting) return;
    var filtered = Exam.filterPaperByMode(paper, mode);
    if (mode === 'wrong' && filtered.questions.length === 0) {
      showToast('本份互动答题无未满分记录（或平台未按题给分）', false);
      return;
    }

    interactState.isExporting = true;
    interactState.lastError = '';
    interactState.progressText = '正在导出...';
    var origText = triggerBtn ? triggerBtn.textContent : '';

    function setInteractProgress(text) {
      interactState.progressText = text;
      if (triggerBtn) {
        triggerBtn.disabled = true;
        triggerBtn.textContent = text;
      }
    }

    setInteractProgress('正在导出...');

    try {
      if (format === 'md') {
        var md = Exam.generateMarkdown(paper, mode);
        var mdFile = Exam.getExportFilename(paper, mode, 'md');
        triggerBlobDownload('\uFEFF' + md, 'text/markdown;charset=utf-8', mdFile);
        showToast('已导出互动答题《' + mdFile + '》', false);
      } else if (format === 'word') {
        if (!DocxBuilder) throw new Error('Word 生成引擎未加载，请刷新页面重试');
        var wAssets = await buildEmbeddedImageAssets(filtered, setInteractProgress);
        setInteractProgress('正在打包 Word...');
        var docxBytes = DocxBuilder.buildExamDocxBytes(filtered, mode, { imageAssets: wAssets });
        var docxFile = Exam.getExportFilename(paper, mode, 'docx');
        triggerBlobDownload(
          docxBytes,
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          docxFile
        );
        showToast('已导出原生 Word《' + docxFile + '》', false);
      } else if (format === 'pdf') {
        if (!PdfRenderer) throw new Error('PDF 排版引擎未加载，请刷新页面重试');
        var pAssets = await buildEmbeddedImageAssets(filtered, setInteractProgress);
        setInteractProgress('正在排版生成 PDF...');
        await new Promise(function (r) { setTimeout(r, 25); });
        var pdfFile = Exam.getExportFilename(paper, mode, 'pdf');
        var res = await PdfRenderer.exportExamDirectPdf(filtered, mode, {
          imageAssets: pAssets,
          filename: pdfFile
        });
        showToast('已保存《' + pdfFile + '》（共 ' + res.pageCount + ' 页 A4）', false);
      }
      var historyKey = getCurrentInteractHistoryKey(paper);
      recordExportHistory(historyKey, {
        title: paper.title,
        kind: 'interactive',
        format: format
      });
      if (badgeEl) {
        applyExportedBadge(badgeEl.id, historyKey);
      }
    } catch (err) {
      console.error('[SlideSaver] 互动答题导出失败:', err);
      interactState.lastError = err && err.message ? err.message : '未知错误';
      showToast('导出失败：' + interactState.lastError, true);
    } finally {
      interactState.isExporting = false;
      interactState.progressText = '';
      if (triggerBtn) {
        triggerBtn.disabled = false;
        triggerBtn.textContent = origText;
      }
    }
  }

  function tryMountInteractiveModalBar() {
    var dialog = findInteractiveReviewDialog();
    if (!dialog) {
      if (interactState.wasDialogOpen) {
        interactState.wasDialogOpen = false;
        removeInteractiveModalBars();
        if (!interactState.isExporting) {
          resetInteractiveState(true);
        }
      } else {
        removeInteractiveModalBars();
        if (
          !interactState.isExporting &&
          interactState.subjectCapturedAt &&
          Date.now() - interactState.subjectCapturedAt > 5000
        ) {
          resetInteractiveState(true);
        }
      }
      return;
    }

    interactState.wasDialogOpen = true;
    var meta = getInteractiveDialogMeta(dialog);
    var paper = resolveInteractivePaper(dialog);
    if (!paper || !paper.questions.length) return;

    var stats = Exam.getPaperStats(paper);
    var existingBar = dialog.querySelector('#' + INTERACT_BAR_ID);
    if (existingBar) {
      var sameModal =
        existingBar.getAttribute('data-ss-sig') === meta.signature &&
        existingBar.getAttribute('data-ss-source') === String(paper.source || '') &&
        existingBar.getAttribute('data-ss-score') === String(paper.earnedScore || '') &&
        existingBar.getAttribute('data-ss-missed') === String(stats.missedCount);
      if (sameModal) {
        interactState.paper = paper;
        interactState.dialogSig = meta.signature;
        applyExportedBadge('jmu-interact-exported-badge', getCurrentInteractHistoryKey(paper));
        return;
      }
      if (interactState.isExporting) return;
      if (existingBar.parentNode) existingBar.parentNode.removeChild(existingBar);
    }

    interactState.paper = paper;
    interactState.dialogSig = meta.signature;

    var bar = document.createElement('div');
    bar.id = INTERACT_BAR_ID;
    bar.className = 'jmu-ppt-bar jmu-interact-bar';
    bar.setAttribute('data-ss-sig', meta.signature);
    bar.setAttribute('data-ss-source', String(paper.source || ''));
    bar.setAttribute('data-ss-score', String(paper.earnedScore || ''));
    bar.setAttribute('data-ss-missed', String(stats.missedCount));

    var info = document.createElement('span');
    info.className = 'jmu-interact-meta';
    info.textContent =
      'SlideSaver · ' +
      paper.questions.length + '题' +
      (paper.earnedScore ? ' · 得分 ' + paper.earnedScore : '');

    var modeSel = document.createElement('select');
    modeSel.id = 'jmu-interact-mode-select';
    modeSel.className = 'jmu-ppt-select';
    var modes = [
      { value: 'review', label: '完整复习版' },
      { value: 'practice', label: '空白刷题版' }
    ];
    if (stats.missedCount > 0) {
      modes.push({ value: 'wrong', label: '仅错题 (' + stats.missedCount + '题)' });
    }
    var initialMode = examState.mode;
    if (initialMode === 'wrong' && stats.missedCount === 0) {
      initialMode = 'review';
    }
    modes.forEach(function (m) {
      var o = document.createElement('option');
      o.value = m.value;
      o.textContent = m.label;
      if (m.value === initialMode) o.selected = true;
      modeSel.appendChild(o);
    });
    modeSel.addEventListener('change', function () {
      saveExamPrefs(modeSel.value, null);
    });

    var fmtSel = document.createElement('select');
    fmtSel.id = 'jmu-interact-format-select';
    fmtSel.className = 'jmu-ppt-select';
    [
      { value: 'md', label: 'Markdown (.md)' },
      { value: 'word', label: 'Word (.docx)' },
      { value: 'pdf', label: 'PDF (.pdf)' }
    ].forEach(function (f) {
      var o = document.createElement('option');
      o.value = f.value;
      o.textContent = f.label;
      if (f.value === examState.format) o.selected = true;
      fmtSel.appendChild(o);
    });
    fmtSel.addEventListener('change', function () {
      saveExamPrefs(null, fmtSel.value);
    });

    var badge = document.createElement('span');
    badge.id = 'jmu-interact-exported-badge';
    badge.className = 'jmu-exported-badge';
    badge.style.display = 'none';

    var btn = document.createElement('button');
    btn.id = 'jmu-interact-export-btn';
    btn.type = 'button';
    btn.className = 'jmu-ppt-btn';
    btn.textContent = '导出互动答题 (' + paper.questions.length + '题)';
    btn.addEventListener('click', function () {
      var latestPaper = resolveInteractivePaper(dialog) || paper;
      startInteractiveExport(latestPaper, modeSel.value, fmtSel.value, btn, badge);
    });

    bar.appendChild(info);
    bar.appendChild(modeSel);
    bar.appendChild(fmtSel);
    bar.appendChild(btn);
    bar.appendChild(badge);

    var body = dialog.querySelector('.el-dialog__body');
    var summaryP = body && body.querySelector('p.title');
    if (summaryP && summaryP.parentNode) {
      summaryP.parentNode.insertBefore(bar, summaryP.nextSibling);
    } else if (body) {
      body.insertBefore(bar, body.firstChild);
    }
    applyExportedBadge('jmu-interact-exported-badge', getCurrentInteractHistoryKey(paper));
  }

  // ==================== Global Minimal DDL Floating Pill & Popover ====================
  var TodoRadar = globalThis.SlideSaverTodo;
  var ResourceUI = globalThis.SlideSaverResourceUI;
  var DDL_WIDGET_ID = 'jmu-ddl-widget';
  var STORAGE_CATALOG_KEY = 'slidesaver_course_catalog';
  var STORAGE_IGNORED_KEY = 'slidesaver_todo_ignored';
  var STORAGE_TODO_CACHE_KEY = 'slidesaver_todo_cache';

  var ddlState = {
    cachedTodoRows: [],
    catalog: Object.create(null),
    ignored: Object.create(null),
    courseNames: Object.create(null),
    items: [],
    isOpen: false,
    activeTab: 'ddl', // 'ddl' | 'noddl' | 'ignored'
    storageLoaded: false,
    isSyncing: false,
    syncStatusText: '',
    lastSyncAt: 0,
    lastSyncedCourses: 0
  };
  var pendingDdlOps = [];
  var ddlSyncTimeoutTimer = null;

  function runAfterDdlStorage(fn) {
    if (ddlState.storageLoaded) {
      fn();
    } else {
      pendingDdlOps.push(fn);
    }
  }

  function rememberCourseNames(map) {
    if (!map || typeof map !== 'object') return false;
    var updated = false;
    var ids = Object.keys(map);
    for (var i = 0; i < ids.length; i++) {
      var cid = String(ids[i] || '').trim();
      var cname = String(map[ids[i]] || '').trim();
      if (cid && cname && cname !== '课程活动' && ddlState.courseNames[cid] !== cname) {
        ddlState.courseNames[cid] = cname;
        updated = true;
      }
    }
    return updated;
  }

  function backfillCatalogCourseNames() {
    var changed = false;
    var keys = Object.keys(ddlState.catalog);
    for (var i = 0; i < keys.length; i++) {
      var entry = ddlState.catalog[keys[i]];
      if (!entry || !entry.courseId) continue;
      var known = ddlState.courseNames[entry.courseId];
      if (known && (!entry.courseName || entry.courseName === '课程活动')) {
        entry.courseName = known;
        changed = true;
      }
    }
    return changed;
  }

  function saveCatalogToStorage() {
    var allKeys = Object.keys(ddlState.catalog);
    if (allKeys.length > 600) {
      allKeys.sort(function (a, b) {
        return (ddlState.catalog[b].updatedAt || 0) - (ddlState.catalog[a].updatedAt || 0);
      });
      for (var j = 600; j < allKeys.length; j++) {
        delete ddlState.catalog[allKeys[j]];
      }
    }
    if (chrome && chrome.storage && chrome.storage.local) {
      var obj = {};
      obj[STORAGE_CATALOG_KEY] = ddlState.catalog;
      chrome.storage.local.set(obj);
    }
  }

  function saveTodoCacheToStorage() {
    if (ddlState.cachedTodoRows.length > 200) {
      ddlState.cachedTodoRows = ddlState.cachedTodoRows.slice(ddlState.cachedTodoRows.length - 200);
    }
    if (chrome && chrome.storage && chrome.storage.local) {
      var obj = {};
      obj[STORAGE_TODO_CACHE_KEY] = ddlState.cachedTodoRows;
      chrome.storage.local.set(obj);
    }
  }

  function isTodoRoute() {
    var hash = window.location.hash || '';
    return /#\/main\/todo\b/i.test(hash) || Boolean(document.querySelector('div.todo-content div.tabs-box'));
  }

  function isCourseDetailRoute() {
    var hash = window.location.hash || '';
    return /#\/main\/classDetail\b/i.test(hash) || Boolean(getUrlParam('courseid'));
  }

  function isTodoCompletedTabActive() {
    if (!isTodoRoute()) return false;
    var tabsBox = document.querySelector('div.todo-content div.tabs-box');
    if (!tabsBox) return false;
    var active = tabsBox.querySelector('.is-active, .active, [aria-selected="true"]');
    if (!active) return false;
    var txt = (active.textContent || '').trim();
    return /(已完成|已提交|已结束|已截止|已过期)/.test(txt);
  }

  function cleanCourseTitleCandidate(raw) {
    if (typeof raw !== 'string') return '';
    var txt = raw.replace(/\s+/g, ' ').trim();
    if (!txt || txt.length < 2 || txt.length > 60) return '';
    if (/^(返回|加课码|暂无课堂|课程学习|学习概览|驾驶舱|课程活动|\.\.\.)/.test(txt)) return '';
    if (/(加课码|人加入|暂无课堂)/.test(txt)) return '';
    return txt;
  }

  function readCourseNameFromDom() {
    var selectors = [
      '.topbar-course .course-title',
      '.course-title.text_overflow1',
      '.course-title',
      '.class-detail-shell .course-name',
      '.class-detail-header h1',
      '.header-left .title',
      '[class*="course-name"]',
      '[class*="courseName"]',
      '[class*="course-title"]',
      '[class*="courseTitle"]'
    ];
    for (var i = 0; i < selectors.length; i++) {
      var el = document.querySelector(selectors[i]);
      if (!el) continue;
      if (el.closest && el.closest('#' + DDL_WIDGET_ID)) continue;
      var cleaned = cleanCourseTitleCandidate(el.getAttribute('title') || el.textContent || '');
      if (cleaned) return cleaned;
    }

    // Fallback: locate top course header containing "加课码" and pick its leading title element
    try {
      var candidates = document.querySelectorAll('header, [class*="header"], [class*="top"]');
      for (var h = 0; h < candidates.length; h++) {
        var hdr = candidates[h];
        if (!hdr || (hdr.closest && hdr.closest('#' + DDL_WIDGET_ID))) continue;
        var hText = hdr.textContent || '';
        if (hText.indexOf('加课码') === -1 || hText.length > 260) continue;
        var leaves = hdr.querySelectorAll('h1, h2, h3, p, span, div');
        for (var l = 0; l < leaves.length; l++) {
          var leaf = leaves[l];
          if (leaf.children && leaf.children.length > 0) continue;
          var cand = cleanCourseTitleCandidate(leaf.getAttribute('title') || leaf.textContent || '');
          if (cand && cand.indexOf(';') === -1 && cand.indexOf('；') === -1) {
            return cand;
          }
        }
      }
    } catch (e) {
      // safe ignore
    }
    return '';
  }

  function shouldShowDdlWidget() {
    var hash = window.location.hash || '';
    // Hide on login page, PPT viewer, and test review page to keep study views distraction-free
    if (/#\/(login|homePage|coursewareStudy|class_studentTestDetail)/i.test(hash)) {
      return false;
    }
    if (document.querySelector('.view-classroom, .studentTestDetail-testpaper-view')) {
      return false;
    }
    return /#\/main\b/i.test(hash) || Boolean(document.querySelector('.cockpit-scroll-lock, .todo-content, .class-detail-shell'));
  }

  function seedCourseNamesFromState() {
    for (var i = 0; i < ddlState.cachedTodoRows.length; i++) {
      var r = ddlState.cachedTodoRows[i];
      if (!r) continue;
      var cid = r.courseid != null ? String(r.courseid).trim() : '';
      var cname = String(r.coursename || '').trim();
      if (cid && cname && cname !== '课程活动') {
        ddlState.courseNames[cid] = cname;
      }
    }
    var keys = Object.keys(ddlState.catalog);
    for (var k = 0; k < keys.length; k++) {
      var c = ddlState.catalog[keys[k]];
      if (c && c.courseId && c.courseName && c.courseName !== '课程活动') {
        ddlState.courseNames[c.courseId] = c.courseName;
      }
    }
  }

  function flushPendingDdlOps() {
    var queued = pendingDdlOps.splice(0, pendingDdlOps.length);
    for (var i = 0; i < queued.length; i++) {
      try {
        queued[i]();
      } catch (e) {
        // safe ignore
      }
    }
  }

  function loadDdlStorage(cb) {
    if (!chrome || !chrome.storage || !chrome.storage.local) {
      ddlState.storageLoaded = true;
      flushPendingDdlOps();
      rebuildDdlWidget();
      if (cb) cb();
      return;
    }
    chrome.storage.local.get(
      [STORAGE_CATALOG_KEY, STORAGE_IGNORED_KEY, STORAGE_TODO_CACHE_KEY],
      function (res) {
        if (res && res[STORAGE_CATALOG_KEY] && typeof res[STORAGE_CATALOG_KEY] === 'object') {
          ddlState.catalog = res[STORAGE_CATALOG_KEY];
        }
        if (res && res[STORAGE_IGNORED_KEY] && typeof res[STORAGE_IGNORED_KEY] === 'object') {
          ddlState.ignored = res[STORAGE_IGNORED_KEY];
        }
        if (res && Array.isArray(res[STORAGE_TODO_CACHE_KEY])) {
          ddlState.cachedTodoRows = res[STORAGE_TODO_CACHE_KEY];
        }
        seedCourseNamesFromState();
        ddlState.storageLoaded = true;
        flushPendingDdlOps();
        rebuildDdlWidget();
        if (cb) cb();
      }
    );
  }

  function toLightweightTodoRow(cur) {
    return {
      id: cur.id,
      contentid: cur.contentid,
      courseid: cur.courseid,
      coursename: cur.coursename,
      contenttype: cur.contenttype,
      contenttypename: cur.contenttypename,
      activitylabel: cur.activitylabel,
      contenttitle: cur.contenttitle,
      contentdescription: cur.contentdescription || cur.contentdescrption || '',
      starttime: cur.starttime || cur.begintime,
      endtime: cur.endtime,
      publish_time: cur.publish_time,
      dosubmit_status: cur.dosubmit_status,
      submit_state: cur.submit_state,
      studentSubmitState: cur.studentSubmitState,
      rehandup: cur.rehandup,
      studentRehandup: cur.studentRehandup,
      mstatus: cur.mstatus,
      grade: cur.grade,
      score: cur.score,
      studentLastgrade: cur.studentLastgrade,
      handup: cur.handup,
      is_submit: cur.is_submit,
      isSubmit: cur.isSubmit,
      isover: cur.isover,
      is_finish: cur.is_finish,
      stateText: cur.stateText,
      statusText: cur.statusText,
      handup_status_text: cur.handup_status_text
    };
  }

  function handleEnrolledCoursesPayload(payload) {
    if (!TodoRadar || !payload) return;
    runAfterDdlStorage(function () {
      var courses = TodoRadar.extractEnrolledCourses ? TodoRadar.extractEnrolledCourses(payload) : [];
      var nameMap = TodoRadar.extractCourseNames ? TodoRadar.extractCourseNames(payload) : {};
      for (var i = 0; i < courses.length; i++) {
        if (courses[i] && courses[i].id && courses[i].name) {
          nameMap[courses[i].id] = courses[i].name;
        }
      }
      if (rememberCourseNames(nameMap) && backfillCatalogCourseNames()) {
        saveCatalogToStorage();
        rebuildDdlWidget();
      }
    });
  }

  function startDdlSync() {
    if (!TodoRadar || ddlState.isSyncing) return;
    ddlState.isSyncing = true;
    ddlState.syncStatusText = '同步中...';
    renderDdlWidget();

    if (ddlSyncTimeoutTimer) {
      clearTimeout(ddlSyncTimeoutTimer);
      ddlSyncTimeoutTimer = null;
    }
    ddlSyncTimeoutTimer = setTimeout(function () {
      if (!ddlState.isSyncing) return;
      ddlState.isSyncing = false;
      ddlState.syncStatusText = '';
      renderDdlWidget();
      showToast('同步超时，请先刷新一次页面再重试', true);
    }, 28000);

    var seedMap = Object.create(null);
    var cids = Object.keys(ddlState.courseNames);
    for (var i = 0; i < cids.length; i++) {
      seedMap[cids[i]] = { id: cids[i], name: ddlState.courseNames[cids[i]] };
    }
    var curCourseId = getUrlParam('courseid');
    if (curCourseId && !seedMap[curCourseId]) {
      seedMap[curCourseId] = { id: curCourseId, name: readCourseNameFromDom() || '' };
    }
    var seedCourses = Object.keys(seedMap).map(function (k) { return seedMap[k]; });

    try {
      window.postMessage(
        {
          source: MESSAGE_SOURCE,
          type: 'REQUEST_DDL_SYNC',
          seedCourses: seedCourses
        },
        window.location.origin
      );
    } catch (e) {
      clearTimeout(ddlSyncTimeoutTimer);
      ddlSyncTimeoutTimer = null;
      ddlState.isSyncing = false;
      ddlState.syncStatusText = '';
      renderDdlWidget();
      showToast('触发同步失败，请刷新页面后重试', true);
    }
  }

  function applyDdlSyncResult(msg) {
    if (ddlSyncTimeoutTimer) {
      clearTimeout(ddlSyncTimeoutTimer);
      ddlSyncTimeoutTimer = null;
    }
    ddlState.isSyncing = false;
    ddlState.syncStatusText = '';

    if (!TodoRadar || !msg || !msg.ok) {
      renderDdlWidget();
      showToast((msg && msg.error) || '同步失败，请刷新当前页面后重试', true);
      return;
    }

    runAfterDdlStorage(function () {
      if (msg.courseNames && typeof msg.courseNames === 'object') {
        rememberCourseNames(msg.courseNames);
        backfillCatalogCourseNames();
      }

      var snapshots = Array.isArray(msg.courseSnapshots) ? msg.courseSnapshots : [];
      var completeScopes = Object.create(null); // scopeKey -> { [id]: true }

      for (var s = 0; s < snapshots.length; s++) {
        var snap = snapshots[s];
        if (!snap || !snap.courseId || !snap.contentType) continue;
        var scopeKey = String(snap.courseId) + ':' + String(snap.contentType);
        var seenInScope = Object.create(null);

        var extracted = TodoRadar.extractCourseCatalog(
          { data: { list: Array.isArray(snap.list) ? snap.list : [] } },
          {
            courseId: String(snap.courseId),
            courseName: snap.courseName || ddlState.courseNames[snap.courseId] || '',
            contentType: String(snap.contentType)
          }
        );

        var ek = Object.keys(extracted);
        for (var i = 0; i < ek.length; i++) {
          var idKey = ek[i];
          var inc = extracted[idKey];
          seenInScope[idKey] = true;
          var existing = ddlState.catalog[idKey];
          var resolvedName =
            (inc.courseName && inc.courseName !== '课程活动' ? inc.courseName : '') ||
            (snap.courseName && snap.courseName !== '课程活动' ? snap.courseName : '') ||
            (existing && existing.courseName && existing.courseName !== '课程活动' ? existing.courseName : '') ||
            ddlState.courseNames[snap.courseId] ||
            '';

          var nextState = inc.completionState;
          if (nextState === 'unknown' && existing) {
            nextState = existing.completionState || (existing.completed ? 'completed' : 'unknown');
          }

          ddlState.catalog[idKey] = {
            id: idKey,
            title: inc.title || (existing && existing.title) || '',
            endtimeMs: inc.endtimeMs != null ? inc.endtimeMs : null,
            starttimeMs: inc.starttimeMs != null ? inc.starttimeMs : ((existing && existing.starttimeMs) || null),
            courseId: String(snap.courseId),
            courseName: resolvedName,
            contentType: inc.contentType || String(snap.contentType),
            typeName: inc.typeName || (existing && existing.typeName) || '',
            completed: nextState === 'completed',
            completionState: nextState,
            updatedAt: Date.now()
          };
        }

        if (snap.complete) {
          completeScopes[scopeKey] = seenInScope;
        }
      }

      // Prune deleted / vanished catalog items inside completely-scanned (courseId, contentType) scopes
      var catKeys = Object.keys(ddlState.catalog);
      for (var c = 0; c < catKeys.length; c++) {
        var ck = catKeys[c];
        var entry = ddlState.catalog[ck];
        if (!entry || !entry.courseId || !entry.contentType) continue;
        var sk = String(entry.courseId) + ':' + String(entry.contentType);
        if (completeScopes[sk] && !completeScopes[sk][ck]) {
          delete ddlState.catalog[ck];
        }
      }

      // Reconcile cachedTodoRows against fresh filtered getTodoList + authoritative course snapshots
      var todoEntries = Array.isArray(msg.todoEntries) ? msg.todoEntries : [];
      var freshById = Object.create(null);

      for (var t = 0; t < todoEntries.length; t++) {
        var cur = todoEntries[t];
        if (!cur || typeof cur !== 'object') continue;
        var tid = cur.contentid != null ? String(cur.contentid) : String(cur.id || '');
        if (!tid) continue;
        var catRec = ddlState.catalog[tid];
        if ((TodoRadar.detectCompletedFlag && TodoRadar.detectCompletedFlag(cur)) || (catRec && catRec.completed)) {
          continue;
        }
        var curScope = (cur.courseid != null ? String(cur.courseid) : '') + ':' + (cur.contenttype != null ? String(cur.contenttype) : '');
        if (completeScopes[curScope] && !completeScopes[curScope][tid]) {
          // Item no longer exists on authoritative course content list
          continue;
        }
        freshById[tid] = toLightweightTodoRow(cur);
      }

      if (!msg.todoComplete) {
        for (var oi = 0; oi < ddlState.cachedTodoRows.length; oi++) {
          var prev = ddlState.cachedTodoRows[oi];
          if (!prev) continue;
          var pk = prev.contentid != null ? String(prev.contentid) : String(prev.id || '');
          if (!pk || freshById[pk]) continue;
          var pCat = ddlState.catalog[pk];
          if (pCat && pCat.completed) continue;
          var pScope = (prev.courseid != null ? String(prev.courseid) : '') + ':' + (prev.contenttype != null ? String(prev.contenttype) : '');
          if (completeScopes[pScope] && !completeScopes[pScope][pk]) continue;
          freshById[pk] = prev;
        }
      }

      ddlState.cachedTodoRows = Object.keys(freshById).map(function (k) { return freshById[k]; });
      ddlState.lastSyncAt = msg.syncedAt || Date.now();
      ddlState.lastSyncedCourses = msg.coursesScanned || 0;

      saveCatalogToStorage();
      saveTodoCacheToStorage();
      rebuildDdlWidget();

      var buckets = TodoRadar.buildDdlBuckets(ddlState.items);
      var failNote = msg.failedCourses > 0 ? '（' + msg.failedCourses + ' 门课程跳过）' : '';
      showToast(
        '同步完成（' + (msg.coursesScanned || 0) + ' 门课）：待处理 ' +
        buckets.withDeadline.length + ' 项，不限时 ' + buckets.noDeadline.length + ' 项' + failNote,
        false
      );
    });
  }

  function markCatalogItemCompleted(contentId, fallbackMeta) {
    if (!contentId) return false;
    var key = String(contentId);
    var existing = ddlState.catalog[key];
    if (existing && existing.completed && existing.completionState === 'completed') {
      return false;
    }
    var meta = fallbackMeta || {};
    ddlState.catalog[key] = Object.assign({}, existing || {}, {
      id: key,
      title: (existing && existing.title) || meta.title || '',
      endtimeMs: (existing && existing.endtimeMs) || meta.endtimeMs || null,
      starttimeMs: (existing && existing.starttimeMs) || meta.starttimeMs || null,
      courseId: (existing && existing.courseId) || meta.courseId || '',
      courseName: (existing && existing.courseName) || meta.courseName || '',
      contentType: (existing && existing.contentType) || meta.contentType || '',
      typeName: (existing && existing.typeName) || meta.typeName || '',
      completed: true,
      completionState: 'completed',
      updatedAt: Date.now()
    });
    return true;
  }

  function pruneTodoCacheByIds(idSet) {
    if (!idSet) return false;
    var beforeLen = ddlState.cachedTodoRows.length;
    if (!beforeLen) return false;
    ddlState.cachedTodoRows = ddlState.cachedTodoRows.filter(function (row) {
      if (!row) return false;
      var k = row.contentid != null ? String(row.contentid) : String(row.id || '');
      return !k || !idSet[k];
    });
    return ddlState.cachedTodoRows.length !== beforeLen;
  }

  function persistTodoRows(rawPayload, requestMeta, options) {
    if (!TodoRadar || !rawPayload) return;
    runAfterDdlStorage(function () {
      var opts = options || {};
      var learnedNames = TodoRadar.extractCourseNames ? TodoRadar.extractCourseNames(rawPayload) : {};
      var catalogChanged = false;
      if (rememberCourseNames(learnedNames) && backfillCatalogCourseNames()) {
        catalogChanged = true;
      }

      var reqMeta = Object.assign({}, requestMeta || {}, { fromHome: Boolean(opts.fromHome) });
      var analysis = TodoRadar.analyzeTodoListResponse
        ? TodoRadar.analyzeTodoListResponse(rawPayload, reqMeta)
        : {
            entries: TodoRadar.extractRawTodoEntries(rawPayload),
            isSuccess: true,
            isCompletedQuery: false,
            isFullSinglePage: false,
            filterContentType: '',
            filterCourseId: ''
          };

      if (!analysis.isSuccess) {
        if (catalogChanged) {
          saveCatalogToStorage();
          rebuildDdlWidget();
        }
        return;
      }

      var incoming = analysis.entries || [];
      var completedTab = analysis.isCompletedQuery || (!opts.fromHome && isTodoCompletedTabActive());

      if (completedTab) {
        // Items from a "已完成" tab must never enter pending cache; mark them completed instead
        var completedIds = Object.create(null);
        for (var ci = 0; ci < incoming.length; ci++) {
          var cItem = incoming[ci];
          if (!cItem || typeof cItem !== 'object') continue;
          var cKey = cItem.contentid != null ? String(cItem.contentid) : String(cItem.id || '');
          if (!cKey) continue;
          completedIds[cKey] = true;
          if (markCatalogItemCompleted(cKey, {
            title: cItem.contenttitle || cItem.title || '',
            courseId: cItem.courseid != null ? String(cItem.courseid) : '',
            courseName: cItem.coursename || ''
          })) {
            catalogChanged = true;
          }
        }
        var cachePruned = pruneTodoCacheByIds(completedIds);
        if (cachePruned) saveTodoCacheToStorage();
        if (catalogChanged) saveCatalogToStorage();
        if (cachePruned || catalogChanged) rebuildDdlWidget();
        return;
      }

      var incomingPendingById = Object.create(null);
      var explicitCompletedIds = Object.create(null);
      for (var j = 0; j < incoming.length; j++) {
        var cur = incoming[j];
        if (!cur || typeof cur !== 'object') continue;
        var ck = cur.contentid != null ? String(cur.contentid) : String(cur.id || '');
        if (!ck) continue;
        if (TodoRadar.detectCompletedFlag && TodoRadar.detectCompletedFlag(cur)) {
          explicitCompletedIds[ck] = true;
          if (markCatalogItemCompleted(ck, {
            title: cur.contenttitle || cur.title || '',
            courseId: cur.courseid != null ? String(cur.courseid) : '',
            courseName: cur.coursename || ''
          })) {
            catalogChanged = true;
          }
          continue;
        }
        incomingPendingById[ck] = toLightweightTodoRow(cur);
      }

      var byId = Object.create(null);
      var filterCt = analysis.filterContentType;
      var filterCid = analysis.filterCourseId;

      for (var i = 0; i < ddlState.cachedTodoRows.length; i++) {
        var prev = ddlState.cachedTodoRows[i];
        var pk = prev && (prev.contentid != null ? String(prev.contentid) : String(prev.id || ''));
        if (!pk || explicitCompletedIds[pk]) continue;

        if (analysis.isFullSinglePage) {
          var prevCt = prev.contenttype != null ? String(prev.contenttype) : '';
          var prevCid = prev.courseid != null ? String(prev.courseid) : '';
          var inScope =
            (!filterCt || prevCt === filterCt) &&
            (!filterCid || prevCid === filterCid);
          if (inScope && !incomingPendingById[pk]) {
            // Task vanished from authoritative full pending list -> mark completed so catalog won't resurrect it
            if (ddlState.catalog[pk] && !ddlState.catalog[pk].completed) {
              ddlState.catalog[pk].completed = true;
              ddlState.catalog[pk].completionState = 'completed';
              ddlState.catalog[pk].updatedAt = Date.now();
              catalogChanged = true;
            }
            continue;
          }
        }
        byId[pk] = prev;
      }

      var incomingKeys = Object.keys(incomingPendingById);
      for (var k = 0; k < incomingKeys.length; k++) {
        byId[incomingKeys[k]] = incomingPendingById[incomingKeys[k]];
      }

      ddlState.cachedTodoRows = Object.keys(byId).map(function (key) { return byId[key]; });
      saveTodoCacheToStorage();
      if (catalogChanged) saveCatalogToStorage();
      rebuildDdlWidget();
    });
  }

  function mergeCourseCatalog(payload, options) {
    if (!TodoRadar || !payload) return;
    runAfterDdlStorage(function () {
      var opts = options || {};
      var isAuthoritative = Boolean(opts.authoritative);

      var learnedNames = TodoRadar.extractCourseNames ? TodoRadar.extractCourseNames(payload) : {};
      var courseNameUpdated = rememberCourseNames(learnedNames);

      var courseId = getUrlParam('courseid');
      var submod = getUrlParam('submodulename');
      var domCourseName = isCourseDetailRoute() ? readCourseNameFromDom() : '';
      if (courseId && domCourseName) {
        if (rememberCourseNames((function () { var o = {}; o[courseId] = domCourseName; return o; })())) {
          courseNameUpdated = true;
        }
      }
      var courseName = domCourseName || (courseId && ddlState.courseNames[courseId]) || '';

      var extracted = TodoRadar.extractCourseCatalog(payload, {
        courseId: courseId,
        courseName: courseName,
        contentType: (submod === '4' || submod === '6' || submod === '3') ? submod : ''
      });

      var changed = courseNameUpdated ? backfillCatalogCourseNames() : false;
      var newlyCompletedIds = Object.create(null);
      var keys = Object.keys(extracted);

      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var inc = extracted[k];
        var existing = ddlState.catalog[k];

        var incCourseId = inc.courseId || (existing && existing.courseId) || '';
        var incCourseName =
          (inc.courseName && inc.courseName !== '课程活动' ? inc.courseName : '') ||
          (existing && existing.courseName && existing.courseName !== '课程活动' ? existing.courseName : '') ||
          (incCourseId && ddlState.courseNames[incCourseId]) ||
          '';

        var prevState = existing
          ? (existing.completionState || (existing.completed ? 'completed' : 'unknown'))
          : 'unknown';
        var nextState = prevState;
        if (inc.completionState === 'completed') {
          nextState = 'completed';
        } else if (inc.completionState === 'pending') {
          if (isAuthoritative || prevState !== 'completed') {
            nextState = 'pending';
          }
        }
        var nextCompleted = nextState === 'completed';

        var mergedEntry = {
          id: k,
          title: inc.title || (existing && existing.title) || '',
          endtimeMs: inc.endtimeMs != null ? inc.endtimeMs : ((existing && existing.endtimeMs) || null),
          starttimeMs: inc.starttimeMs != null ? inc.starttimeMs : ((existing && existing.starttimeMs) || null),
          courseId: incCourseId,
          courseName: incCourseName,
          contentType: inc.contentType || (existing && existing.contentType) || '',
          typeName: inc.typeName || (existing && existing.typeName) || '',
          completed: nextCompleted,
          completionState: nextState,
          updatedAt: Date.now()
        };

        var isDifferent =
          !existing ||
          existing.title !== mergedEntry.title ||
          existing.endtimeMs !== mergedEntry.endtimeMs ||
          existing.courseId !== mergedEntry.courseId ||
          existing.courseName !== mergedEntry.courseName ||
          existing.contentType !== mergedEntry.contentType ||
          Boolean(existing.completed) !== mergedEntry.completed ||
          existing.completionState !== mergedEntry.completionState;

        if (isDifferent) {
          ddlState.catalog[k] = mergedEntry;
          changed = true;
        }
        if (mergedEntry.completed) {
          newlyCompletedIds[k] = true;
        }
      }

      var cachePruned = pruneTodoCacheByIds(newlyCompletedIds);
      if (cachePruned) saveTodoCacheToStorage();
      if (!changed && !cachePruned) return;
      if (changed) saveCatalogToStorage();
      rebuildDdlWidget();
    });
  }

  // Fallback cross-check on visible course activity cards (homework/test/interactive tabs)
  function syncCourseDomCompletionStatus() {
    if (!TodoRadar || !ddlState.storageLoaded || !isCourseDetailRoute()) return;
    var courseId = getUrlParam('courseid');
    if (!courseId) return;

    var catalogChanged = false;
    var domCourseName = readCourseNameFromDom();
    if (domCourseName && ddlState.courseNames[courseId] !== domCourseName) {
      ddlState.courseNames[courseId] = domCourseName;
      if (backfillCatalogCourseNames()) {
        catalogChanged = true;
      }
    }

    var pendingForCourse = ddlState.items.filter(function (it) {
      return (
        it &&
        !it.completed &&
        !it.titleMissing &&
        it.courseId === courseId &&
        it.title &&
        it.title.length >= 2
      );
    });

    var completedIds = Object.create(null);
    if (pendingForCourse.length > 0) {
      var titleToItem = Object.create(null);
      var allCourseTitles = [];
      var seenTitleSet = Object.create(null);
      function addKnownTitle(t) {
        if (typeof t === 'string') {
          var cleanT = t.trim();
          if (cleanT.length >= 2 && !seenTitleSet[cleanT]) {
            seenTitleSet[cleanT] = true;
            allCourseTitles.push(cleanT);
          }
        }
      }
      for (var p = 0; p < pendingForCourse.length; p++) {
        titleToItem[pendingForCourse[p].title] = pendingForCourse[p];
        addKnownTitle(pendingForCourse[p].title);
      }
      var catKeysAll = Object.keys(ddlState.catalog);
      for (var ck = 0; ck < catKeysAll.length; ck++) {
        var ce = ddlState.catalog[catKeysAll[ck]];
        if (ce && ce.courseId === courseId) addKnownTitle(ce.title);
      }

      var DONE_BADGE_RE = /^(已提交|已批改|已批阅|已完成|已参与|已交卷|查看作答|得分\s*\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?)$/;
      var PENDING_BADGE_RE = /^(未提交|未完成|未作答|未参与|待提交|去提交|交作业|上传作业|提交作业|已打回|打回重交|重新提交|开始答题|继续答题|前往答题|去答题|去作答|去测试|参加测试|进入测试)$/;

      function inspectCardBadges(elCard) {
        var leaves = elCard.querySelectorAll('button, span, div, p, a');
        var hasDone = false;
        var hasPending = false;
        var typeTagCount = 0;
        for (var l = 0; l < leaves.length; l++) {
          var leaf = leaves[l];
          if (leaf.children && leaf.children.length > 0) continue;
          var lt = (leaf.textContent || '').trim();
          if (DONE_BADGE_RE.test(lt)) {
            hasDone = true;
          } else if (PENDING_BADGE_RE.test(lt)) {
            hasPending = true;
          } else if (/^(作业|测试|互动答题)$/.test(lt)) {
            typeTagCount++;
          }
        }
        return { hasDone: hasDone, hasPending: hasPending, typeTagCount: typeTagCount };
      }

      var rootEl = document.querySelector('.class-detail-shell, main, #app') || document.body;
      if (rootEl) {
        var nodes = rootEl.querySelectorAll('h1, h2, h3, h4, p, span, a, div');
        for (var i = 0; i < nodes.length; i++) {
          var el = nodes[i];
          if (el.children && el.children.length > 0) continue;
          if (el.closest && el.closest('#' + DDL_WIDGET_ID)) continue;
          var txt = (el.textContent || '').trim();
          var matchedItem = titleToItem[txt];
          if (!matchedItem || completedIds[matchedItem.contentId]) continue;

          // Walk up to the smallest single activity card container (never cross into sibling cards)
          var card = el.parentElement;
          var bestCard = null;
          var bestBadges = null;
          for (var depth = 0; depth < 6 && card && card !== document.body; depth++) {
            var cardText = (card.textContent || '').trim();
            if (cardText.length > 600) break;
            if (card.querySelector && card.querySelector('#' + DDL_WIDGET_ID)) break;
            var deadlineMatches = cardText.match(/(?:提交)?截止时间/g);
            if (deadlineMatches && deadlineMatches.length > 1) break;
            var containsOtherTitle = false;
            for (var t = 0; t < allCourseTitles.length; t++) {
              if (allCourseTitles[t] !== txt && cardText.indexOf(allCourseTitles[t]) !== -1) {
                containsOtherTitle = true;
                break;
              }
            }
            if (containsOtherTitle) break;
            var badges = inspectCardBadges(card);
            if (badges.typeTagCount > 1) break;
            bestCard = card;
            bestBadges = badges;
            if (badges.hasDone || badges.hasPending) break;
            card = card.parentElement;
          }
          if (!bestCard || !bestBadges) continue;

          if (bestBadges.hasDone && !bestBadges.hasPending) {
            completedIds[matchedItem.contentId] = true;
            if (markCatalogItemCompleted(matchedItem.contentId, {
              title: matchedItem.title,
              endtimeMs: matchedItem.deadlineMs,
              courseId: matchedItem.courseId,
              courseName: matchedItem.courseName !== '课程活动' ? matchedItem.courseName : domCourseName,
              contentType: matchedItem.contentType,
              typeName: matchedItem.typeName
            })) {
              catalogChanged = true;
            }
          }
        }
      }
    }

    var cachePruned = pruneTodoCacheByIds(completedIds);
    if (cachePruned) saveTodoCacheToStorage();
    if (catalogChanged) saveCatalogToStorage();
    if (cachePruned || catalogChanged) rebuildDdlWidget();
  }

  function toggleIgnoreTodo(ignoreKey) {
    if (!ignoreKey) return;
    if (ddlState.ignored[ignoreKey]) {
      delete ddlState.ignored[ignoreKey];
    } else {
      ddlState.ignored[ignoreKey] = Date.now();
    }
    if (chrome && chrome.storage && chrome.storage.local) {
      var obj = {};
      obj[STORAGE_IGNORED_KEY] = ddlState.ignored;
      chrome.storage.local.set(obj);
    }
    rebuildDdlWidget();
  }

  function removeDdlWidget() {
    var existing = document.getElementById(DDL_WIDGET_ID);
    if (existing && existing.parentNode) {
      existing.parentNode.removeChild(existing);
    }
  }

  // Silently repair blank test titles directly on native #/main/todo cards (no intrusive banner)
  function patchBlankTestTitlesInDom() {
    if (!isTodoRoute() || !ddlState.items.length) return;
    var cards = document.querySelectorAll('div.todo-content div.card-box div.item');
    if (!cards.length) return;

    var testItems = ddlState.items.filter(function (it) {
      return it.contentType === '6' || it.typeName === '测试';
    });
    if (!testItems.length) return;

    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var titleEl = card.querySelector('.title-row .list-title');
      if (!titleEl || titleEl.getAttribute('data-ss-patched')) continue;
      if (titleEl.textContent && titleEl.textContent.trim()) continue;

      var timeEl = card.querySelector('.h-time');
      var classEl = card.querySelector('.bottom .class');
      var timeTxt = timeEl ? timeEl.textContent.trim() : '';
      var classTxt = classEl ? classEl.textContent.trim() : '';

      var matched = null;
      for (var m = 0; m < testItems.length; m++) {
        var cand = testItems[m];
        if (classTxt.indexOf(cand.courseName) !== -1 && (!timeTxt || !cand.publishText || timeTxt.indexOf(cand.publishText.slice(0, 5)) !== -1)) {
          matched = cand;
          break;
        }
      }

      titleEl.setAttribute('data-ss-patched', '1');
      if (matched && matched.titleRepaired) {
        titleEl.textContent = matched.title;
        titleEl.style.color = '#1d4ed8';
      } else {
        titleEl.textContent = '未命名测试（进入课程后自动补全）';
        titleEl.style.color = '#94a3b8';
      }
    }
  }

  function renderDdlWidget() {
    if (!TodoRadar || !shouldShowDdlWidget() || !document.body) {
      removeDdlWidget();
      return;
    }

    var buckets = TodoRadar.buildDdlBuckets(ddlState.items);
    var totalDdl = buckets.withDeadline.length;
    var totalNoDdl = buckets.noDeadline.length;
    var urgent48h = buckets.urgent48hCount;
    var pillCount = totalDdl > 0 ? totalDdl : totalNoDdl;

    removeDdlWidget();
    var rootWrap = document.createElement('div');
    rootWrap.id = DDL_WIDGET_ID;
    rootWrap.className = 'ss-ddl-root';
    rootWrap.addEventListener('click', function (e) {
      e.stopPropagation();
    });

    // 1. Popover Card (only mounted when open)
    if (ddlState.isOpen) {
      var pop = document.createElement('div');
      pop.className = 'ss-ddl-popover';

      // Minimal single-row header
      var head = document.createElement('div');
      head.className = 'ss-ddl-head';

      var hTitle = document.createElement('span');
      hTitle.className = 'ss-ddl-heading';
      hTitle.textContent = 'DDL';
      head.appendChild(hTitle);

      var hTools = document.createElement('div');
      hTools.className = 'ss-ddl-tools';

      var syncBtn = document.createElement('button');
      syncBtn.type = 'button';
      syncBtn.className = 'ss-ddl-icon-btn is-sync';
      syncBtn.disabled = Boolean(ddlState.isSyncing);
      syncBtn.textContent = ddlState.isSyncing ? (ddlState.syncStatusText || '同步中...') : '同步';
      syncBtn.title = '一键同步全部课程最新作业、测试与互动答题';
      syncBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        startDdlSync();
      });
      hTools.appendChild(syncBtn);

      if (totalDdl > 0) {
        var icsBtn = document.createElement('button');
        icsBtn.type = 'button';
        icsBtn.className = 'ss-ddl-icon-btn';
        icsBtn.textContent = '导出日历';
        icsBtn.title = '导出 .ics 日历文件（含提前24h/2h提醒）';
        icsBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          var ics = TodoRadar.generateIcsCalendar(buckets.withDeadline);
          triggerBlobDownload(ics, 'text/calendar;charset=utf-8', 'DDL提醒.ics');
          showToast('已导出 ' + buckets.withDeadline.length + ' 条 DDL 到日历 (.ics)', false);
        });
        hTools.appendChild(icsBtn);
      }

      var closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'ss-ddl-close';
      closeBtn.textContent = '×';
      closeBtn.title = '关闭';
      closeBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        ddlState.isOpen = false;
        renderDdlWidget();
      });
      hTools.appendChild(closeBtn);

      head.appendChild(hTools);
      pop.appendChild(head);

      // Clean 2-tab Apple-style segmented control
      var seg = document.createElement('div');
      seg.className = 'ss-ddl-seg';

      function makeSegBtn(tabKey, label) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'ss-ddl-seg-btn' + (ddlState.activeTab === tabKey ? ' is-active' : '');
        b.textContent = label;
        b.addEventListener('click', function (e) {
          e.stopPropagation();
          ddlState.activeTab = tabKey;
          renderDdlWidget();
        });
        return b;
      }

      seg.appendChild(makeSegBtn('ddl', '待处理 (' + totalDdl + ')'));
      seg.appendChild(makeSegBtn('noddl', '不限时 (' + totalNoDdl + ')'));
      pop.appendChild(seg);

      // List Body
      var listWrap = document.createElement('div');
      listWrap.className = 'ss-ddl-list';

      var activeList =
        ddlState.activeTab === 'ddl'
          ? buckets.withDeadline
          : (ddlState.activeTab === 'noddl' ? buckets.noDeadline : buckets.ignoredList);

      if (!activeList.length) {
        var empty = document.createElement('div');
        empty.className = 'ss-ddl-empty';

        var emptyMsg = document.createElement('div');
        if (ddlState.activeTab === 'ddl' && totalDdl === 0 && totalNoDdl === 0) {
          emptyMsg.textContent = ddlState.lastSyncAt
            ? '全部课程暂无未完成的作业、测试或互动答题'
            : '还没有同步全部课程待办';
          empty.appendChild(emptyMsg);

          var syncNowBtn = document.createElement('button');
          syncNowBtn.type = 'button';
          syncNowBtn.className = 'ss-ddl-sync-btn';
          syncNowBtn.disabled = Boolean(ddlState.isSyncing);
          syncNowBtn.textContent = ddlState.isSyncing
            ? (ddlState.syncStatusText || '同步中...')
            : (ddlState.lastSyncAt ? '重新同步全部课程' : '一键同步全部课程');
          syncNowBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            startDdlSync();
          });
          empty.appendChild(syncNowBtn);
        } else if (ddlState.activeTab === 'ddl') {
          emptyMsg.textContent = '近期没有临近截止的作业或测试';
          empty.appendChild(emptyMsg);
        } else {
          emptyMsg.textContent = '这里空空如也';
          empty.appendChild(emptyMsg);
        }
        listWrap.appendChild(empty);
      } else {
        for (var i = 0; i < activeList.length; i++) {
          (function (it) {
            var row = document.createElement('div');
            row.className = 'ss-ddl-item';

            var topLine = document.createElement('div');
            topLine.className = 'ss-ddl-item-top';

            var dot = document.createElement('span');
            dot.className = 'ss-ddl-dot is-' + it.urgencyLevel;
            topLine.appendChild(dot);

            var titleLink = document.createElement('a');
            titleLink.className = 'ss-ddl-item-title' + (it.titleMissing ? ' is-muted' : '');
            titleLink.href = it.routeHash;
            titleLink.textContent = it.title;
            titleLink.title = it.title;
            titleLink.addEventListener('click', function () {
              ddlState.isOpen = false;
            });
            topLine.appendChild(titleLink);

            var timeBadge = document.createElement('span');
            timeBadge.className = 'ss-ddl-countdown is-' + it.urgencyLevel;
            timeBadge.textContent = it.countdownText;
            topLine.appendChild(timeBadge);

            var subLine = document.createElement('div');
            subLine.className = 'ss-ddl-item-sub';

            var meta = document.createElement('span');
            meta.className = 'ss-ddl-meta';
            meta.textContent =
              it.courseName +
              ' · ' +
              it.typeName +
              (it.deadlineShort ? ' · ' + it.deadlineShort : '');
            subLine.appendChild(meta);

            var hoverOps = document.createElement('div');
            hoverOps.className = 'ss-ddl-ops';

            var ignBtn = document.createElement('button');
            ignBtn.type = 'button';
            ignBtn.className = 'ss-ddl-op-btn';
            ignBtn.textContent = it.isIgnored ? '恢复' : '忽略';
            ignBtn.addEventListener('click', function (e) {
              e.stopPropagation();
              toggleIgnoreTodo(it.ignoreKey);
            });
            hoverOps.appendChild(ignBtn);

            subLine.appendChild(hoverOps);
            row.appendChild(topLine);
            row.appendChild(subLine);
            listWrap.appendChild(row);
          })(activeList[i]);
        }
      }
      pop.appendChild(listWrap);

      // Subtle minimal footer (only shows when useful)
      if (buckets.ignoredCount > 0 || !isTodoRoute()) {
        var foot = document.createElement('div');
        foot.className = 'ss-ddl-foot';

        var todoLink = document.createElement('a');
        todoLink.className = 'ss-ddl-foot-link';
        todoLink.href = '#/main/todo';
        todoLink.textContent = '打开完整待办 →';
        todoLink.addEventListener('click', function () {
          ddlState.isOpen = false;
        });
        foot.appendChild(todoLink);

        if (buckets.ignoredCount > 0) {
          var ignToggle = document.createElement('button');
          ignToggle.type = 'button';
          ignToggle.className = 'ss-ddl-foot-link';
          ignToggle.textContent =
            ddlState.activeTab === 'ignored'
              ? '返回待处理'
              : '已忽略 (' + buckets.ignoredCount + ')';
          ignToggle.addEventListener('click', function (e) {
            e.stopPropagation();
            ddlState.activeTab = ddlState.activeTab === 'ignored' ? 'ddl' : 'ignored';
            renderDdlWidget();
          });
          foot.appendChild(ignToggle);
        }
        pop.appendChild(foot);
      }

      rootWrap.appendChild(pop);
    }

    // 2. Floating Minimal Pill Button
    var pill = document.createElement('button');
    pill.type = 'button';
    pill.className =
      'ss-ddl-pill' +
      (urgent48h > 0 ? ' is-urgent' : (totalDdl > 0 ? ' is-active' : '')) +
      (ddlState.isOpen ? ' is-open' : '');
    pill.title = '查看作业与测试 DDL';

    var pillDot = document.createElement('span');
    pillDot.className = 'ss-ddl-pill-dot';
    pill.appendChild(pillDot);

    var pillLabel = document.createElement('span');
    pillLabel.textContent = pillCount > 0 ? 'DDL · ' + pillCount : 'DDL';
    pill.appendChild(pillLabel);

    pill.addEventListener('click', function (e) {
      e.stopPropagation();
      ddlState.isOpen = !ddlState.isOpen;
      if (ddlState.isOpen && totalDdl === 0 && totalNoDdl > 0 && ddlState.activeTab === 'ddl') {
        ddlState.activeTab = 'noddl';
      }
      renderDdlWidget();
    });

    rootWrap.appendChild(pill);
    document.body.appendChild(rootWrap);

    if (isTodoRoute()) {
      setTimeout(patchBlankTestTitlesInDom, 220);
    }
  }

  function rebuildDdlWidget() {
    if (!TodoRadar) return;
    ddlState.items = TodoRadar.normalizeTodoItems(
      ddlState.cachedTodoRows,
      ddlState.catalog,
      ddlState.ignored,
      Date.now()
    );
    renderDdlWidget();
  }

  // Close popover when clicking outside or pressing Escape
  document.addEventListener('click', function (e) {
    if (!ddlState.isOpen) return;
    if (e.target && e.target.isConnected === false) return;
    var rootEl = document.getElementById(DDL_WIDGET_ID);
    if (rootEl && !rootEl.contains(e.target)) {
      ddlState.isOpen = false;
      renderDdlWidget();
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && ddlState.isOpen) {
      ddlState.isOpen = false;
      renderDdlWidget();
    }
  });

  var uiObserverDebounce = null;
  function startUiObserver() {
    if (typeof MutationObserver === 'undefined') return;
    var obs = new MutationObserver(function () {
      if (uiObserverDebounce) return;
      uiObserverDebounce = setTimeout(function () {
        uiObserverDebounce = null;
        tryMountInteractiveModalBar();
        if (isTodoRoute()) {
          patchBlankTestTitlesInDom();
        }
        if (isCourseDetailRoute()) {
          syncCourseDomCompletionStatus();
        }
        if (shouldShowDdlWidget() && !document.getElementById(DDL_WIDGET_ID)) {
          renderDdlWidget();
        } else if (!shouldShowDdlWidget() && document.getElementById(DDL_WIDGET_ID)) {
          removeDdlWidget();
        }
        if (ResourceUI && typeof ResourceUI.onDomMutation === 'function') {
          ResourceUI.onDomMutation();
        }
      }, 280);
    });
    if (document.documentElement) {
      obs.observe(document.documentElement, { childList: true, subtree: true });
    }
  }

  function scheduleExamDomFallback() {
    stopExamDomPolling();
    if (!Exam || !isTestDetailRoute()) return;

    var tries = 0;
    examDomPollTimer = setInterval(function () {
      tries++;
      if (!isTestDetailRoute()) {
        stopExamDomPolling();
        return;
      }
      if (examState.paper && examState.paper.source === 'api') {
        stopExamDomPolling();
        return;
      }
      var domPaper = Exam.parseExamFromDom(document, window.location.protocol);
      if (domPaper && domPaper.questions.length > 0) {
        examState.paper = domPaper;
        examState.capturedUrl = window.location.href;
        examState.capturedAt = Date.now();
        examState.lastError = '';
        mountExamBar();
        stopExamDomPolling();
        return;
      }
      if (tries >= 20) {
        stopExamDomPolling();
      }
    }, 400);
  }

  function handleRouteChange() {
    var now = Date.now();

    if (state.slides.length && window.location.href !== state.capturedUrl && now - state.capturedAt >= 500) {
      state.slides = [];
      state.title = '';
      state.capturedUrl = '';
      state.lastError = '';
      removeBar();
    }

    if (examState.paper && window.location.href !== examState.capturedUrl && now - examState.capturedAt >= 500) {
      examState.statusPayload = null;
      examState.listPayload = null;
      examState.paper = null;
      examState.capturedUrl = '';
      examState.lastError = '';
      removeExamBar();
    }

    if (isTestDetailRoute()) {
      scheduleExamDomFallback();
    } else {
      stopExamDomPolling();
      removeExamBar();
    }

    interactState.wasDialogOpen = false;
    removeInteractiveModalBars();
    if (!interactState.isExporting) {
      resetInteractiveState(true);
    }

    ddlState.isOpen = false;
    renderDdlWidget();
    if (ResourceUI && typeof ResourceUI.onRouteChange === 'function') {
      ResourceUI.onRouteChange();
    }
  }

  // Listen to MAIN world page-hook messages
  window.addEventListener('message', function (event) {
    if (event.source !== window || event.origin !== window.location.origin) return;
    var msg = event.data;
    if (!msg || msg.source !== MESSAGE_SOURCE) return;

    if (Array.isArray(msg.seenEndpoints)) {
      state.seenEndpointCount = msg.seenEndpoints.length;
    }

    if (msg.type === 'PPT_LIST_CAPTURED') {
      handleCapturedPayload(msg);
    } else if (msg.type === 'TEST_STATUS_CAPTURED') {
      examState.statusPayload = msg.payload;
      rebuildExamPaperFromApi();
    } else if (msg.type === 'TEST_LIST_CAPTURED') {
      examState.listPayload = msg.payload;
      rebuildExamPaperFromApi();
    } else if (msg.type === 'INTERACT_STATE_CAPTURED') {
      interactState.statePayload = msg.payload;
      interactState.stateCapturedAt = Date.now();
      tryMountInteractiveModalBar();
      setTimeout(tryMountInteractiveModalBar, 250);
    } else if (msg.type === 'INTERACT_LIST_CAPTURED') {
      var prevId = interactState.subjectPayload ? getInteractSubjectIdentity(interactState.subjectPayload) : '';
      var nextId = getInteractSubjectIdentity(msg.payload);
      if (prevId && nextId !== prevId && Date.now() - interactState.stateCapturedAt > 3000) {
        interactState.statePayload = null;
        interactState.stateCapturedAt = 0;
      }
      interactState.subjectPayload = msg.payload;
      interactState.subjectCapturedAt = Date.now();
      tryMountInteractiveModalBar();
      setTimeout(tryMountInteractiveModalBar, 250);
    } else if (msg.type === 'COURSE_CONTENT_CAPTURED') {
      mergeCourseCatalog(msg.payload, { authoritative: true });
      setTimeout(syncCourseDomCompletionStatus, 350);
    } else if (msg.type === 'COURSES_CAPTURED') {
      handleEnrolledCoursesPayload(msg.payload);
    } else if (msg.type === 'HOME_DATA_CAPTURED') {
      persistTodoRows(msg.payload, msg.requestMeta, { fromHome: true });
      mergeCourseCatalog(msg.payload, { authoritative: false });
    } else if (msg.type === 'TODO_LIST_CAPTURED') {
      persistTodoRows(msg.payload, msg.requestMeta, { fromHome: false });
    } else if (msg.type === 'DDL_SYNC_PROGRESS') {
      if (ddlState.isSyncing) {
        ddlState.syncStatusText = msg.text || '同步中...';
        renderDdlWidget();
      }
    } else if (msg.type === 'DDL_SYNC_RESULT') {
      applyDdlSyncResult(msg);
    } else if (ResourceUI && typeof ResourceUI.handleHookMessage === 'function') {
      ResourceUI.handleHookMessage(msg);
    }
  });

  window.addEventListener('hashchange', handleRouteChange);
  window.addEventListener('popstate', handleRouteChange);

  // Popup communication
  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || typeof message !== 'object') return false;

    if (message.action === 'GET_STATUS') {
      // On-demand DOM scan if user opens popup directly on test detail page
      if (!examState.paper && Exam && isTestDetailRoute()) {
        var domPaper = Exam.parseExamFromDom(document, window.location.protocol);
        if (domPaper && domPaper.questions.length > 0) {
          examState.paper = domPaper;
          examState.capturedUrl = window.location.href;
          examState.capturedAt = Date.now();
          mountExamBar();
        }
      }

      // On-demand scan for active interactive review modal
      var activeInteractDialog = findInteractiveReviewDialog();
      var activeInteractPaper = activeInteractDialog ? resolveInteractivePaper(activeInteractDialog) : null;
      if (activeInteractPaper && activeInteractPaper.questions.length > 0) {
        interactState.paper = activeInteractPaper;
        tryMountInteractiveModalBar();
      } else if (!interactState.isExporting) {
        interactState.paper = null;
      }

      var examStats = examState.paper && Exam ? Exam.getPaperStats(examState.paper) : null;
      var interactStats = activeInteractPaper && Exam ? Exam.getPaperStats(activeInteractPaper) : null;
      var ddlAvailable = Boolean(TodoRadar && shouldShowDdlWidget());
      var ddlBuckets = TodoRadar ? TodoRadar.buildDdlBuckets(ddlState.items) : null;
      var resourceStatus = ResourceUI && ResourceUI.getStatus ? ResourceUI.getStatus() : null;
      var resourceAvailable = Boolean(resourceStatus && resourceStatus.available);

      var pageType =
        state.slides.length > 0
          ? 'ppt'
          : (examState.paper && examState.paper.questions.length > 0 && isTestDetailRoute()
            ? 'exam'
            : (activeInteractPaper && activeInteractPaper.questions.length > 0
              ? 'interact'
              : (resourceAvailable && resourceStatus.mode === 'resource'
                ? 'resource'
                : (ddlAvailable ? 'ddl' : (resourceAvailable ? 'resource' : 'none')))));

      var pptRec = exportHistoryCache[getCurrentPptHistoryKey()] || null;
      var examRec = exportHistoryCache[getCurrentExamHistoryKey()] || null;
      var interactRec = activeInteractPaper
        ? exportHistoryCache[getCurrentInteractHistoryKey(activeInteractPaper)] || null
        : null;

      function mapDdlSummaryItem(it) {
        return {
          title: it.title,
          courseName: it.courseName,
          typeName: it.typeName,
          countdownText: it.countdownText,
          deadlineShort: it.deadlineShort,
          urgencyLevel: it.urgencyLevel,
          routeHash: it.routeHash
        };
      }

      sendResponse({
        pageType: pageType,
        ready: state.slides.length > 0,
        title: state.title || readDomTitle() || '',
        slideCount: state.slides.length,
        quality: state.quality,
        isExporting: state.isExporting,
        progressText: state.progressText,
        lastError: state.lastError,
        mountMode: state.mountMode,
        exportedBefore: pptRec ? formatHistoryTime(pptRec.exportedAt) : '',
        exam: examState.paper && isTestDetailRoute()
          ? {
              ready: true,
              title: examState.paper.title,
              earnedScore: examState.paper.earnedScore,
              totalScore: examState.paper.totalScore,
              totalCount: examStats ? examStats.total : 0,
              missedCount: examStats ? examStats.missedCount : 0,
              mode: examState.mode,
              format: examState.format,
              isExporting: examState.isExporting,
              progressText: examState.progressText,
              lastError: examState.lastError,
              source: examState.paper.source,
              exportedBefore: examRec ? formatHistoryTime(examRec.exportedAt) : ''
            }
          : { ready: false },
        interact: activeInteractPaper && activeInteractPaper.questions.length > 0
          ? {
              ready: true,
              title: activeInteractPaper.title,
              earnedScore: activeInteractPaper.earnedScore,
              totalScore: activeInteractPaper.totalScore,
              totalCount: interactStats ? interactStats.total : 0,
              missedCount: interactStats ? interactStats.missedCount : 0,
              mode: examState.mode === 'wrong' && (!interactStats || interactStats.missedCount === 0) ? 'review' : examState.mode,
              format: examState.format,
              isExporting: interactState.isExporting,
              progressText: interactState.progressText,
              lastError: interactState.lastError,
              source: activeInteractPaper.source,
              exportedBefore: interactRec ? formatHistoryTime(interactRec.exportedAt) : ''
            }
          : { ready: false },
        ddl: ddlBuckets
          ? {
              available: ddlAvailable,
              withDeadlineCount: ddlBuckets.withDeadline.length,
              noDeadlineCount: ddlBuckets.noDeadline.length,
              urgent48hCount: ddlBuckets.urgent48hCount,
              ignoredCount: ddlBuckets.ignoredCount,
              topItems: ddlBuckets.withDeadline.slice(0, 3).map(mapDdlSummaryItem),
              topNoDdlItems: ddlBuckets.noDeadline.slice(0, 3).map(mapDdlSummaryItem)
            }
          : null,
        resource: resourceStatus,
        diagnostics: buildDiagnostics()
      });
      return false;
    }

    if (message.action === 'SET_QUALITY') {
      saveQuality(message.quality);
      sendResponse({ ok: true, quality: state.quality });
      return false;
    }

    if (message.action === 'START_EXPORT') {
      startExport();
      sendResponse({ ok: true });
      return false;
    }

    if (message.action === 'SET_EXAM_PREF') {
      saveExamPrefs(message.mode || null, message.format || null);
      sendResponse({ ok: true, mode: examState.mode, format: examState.format });
      return false;
    }

    if (message.action === 'START_EXAM_EXPORT') {
      startExamExport(message.mode, message.format);
      sendResponse({ ok: true });
      return false;
    }

    if (message.action === 'START_INTERACT_EXPORT') {
      var dlg = findInteractiveReviewDialog();
      var latestPaper = dlg ? resolveInteractivePaper(dlg) : null;
      if (!latestPaper || !latestPaper.questions.length) {
        showToast('未检测到已打开的互动答题查看弹窗', true);
        sendResponse({ ok: false });
        return false;
      }
      var dlgBtn = document.getElementById('jmu-interact-export-btn');
      var dlgBadge = document.getElementById('jmu-interact-exported-badge');
      var reqMode = message.mode || examState.mode;
      var reqFormat = message.format || examState.format;
      startInteractiveExport(latestPaper, reqMode, reqFormat, dlgBtn, dlgBadge);
      sendResponse({ ok: true });
      return false;
    }

    if (message.action === 'OPEN_DDL_POPOVER') {
      if (TodoRadar && shouldShowDdlWidget()) {
        var b = TodoRadar.buildDdlBuckets(ddlState.items);
        ddlState.isOpen = true;
        if (b.withDeadline.length === 0 && b.noDeadline.length > 0) {
          ddlState.activeTab = 'noddl';
        } else {
          ddlState.activeTab = 'ddl';
        }
        renderDdlWidget();
        sendResponse({ ok: true });
      } else {
        sendResponse({ ok: false });
      }
      return false;
    }

    if (message.action === 'SYNC_DDL_NOW') {
      if (TodoRadar && shouldShowDdlWidget()) {
        ddlState.isOpen = true;
        startDdlSync();
        sendResponse({ ok: true });
      } else {
        sendResponse({ ok: false });
      }
      return false;
    }

    if (message.action === 'EXPORT_DDL_ICS') {
      if (TodoRadar) {
        var bIcs = TodoRadar.buildDdlBuckets(ddlState.items);
        if (bIcs.withDeadline.length > 0) {
          var icsData = TodoRadar.generateIcsCalendar(bIcs.withDeadline);
          triggerBlobDownload(icsData, 'text/calendar;charset=utf-8', 'DDL提醒.ics');
          showToast('已导出 ' + bIcs.withDeadline.length + ' 条 DDL 到日历 (.ics)', false);
          sendResponse({ ok: true, count: bIcs.withDeadline.length });
          return false;
        }
      }
      showToast('当前暂无带明确截止时间的 DDL 可导出', false);
      sendResponse({ ok: false, count: 0 });
      return false;
    }

    if (message.action === 'OPEN_RESOURCE_PANEL') {
      if (ResourceUI && typeof ResourceUI.openPanel === 'function') {
        var opened = ResourceUI.openPanel();
        sendResponse({ ok: Boolean(opened) });
      } else {
        sendResponse({ ok: false });
      }
      return false;
    }

    if (message.action === 'NAVIGATE_HASH') {
      if (typeof message.hash === 'string' && /^#\/[a-zA-Z0-9_/?=&%.-]+$/.test(message.hash)) {
        window.location.hash = message.hash;
        ddlState.isOpen = false;
        sendResponse({ ok: true });
        return false;
      }
      sendResponse({ ok: false });
      return false;
    }

    return false;
  });

  // Init
  loadSavedQuality();
  loadSavedExamPrefs();
  loadExportHistory();
  loadDdlStorage();
  if (ResourceUI && typeof ResourceUI.init === 'function') {
    ResourceUI.init({
      showToast: showToast,
      recordExportHistory: recordExportHistory,
      getExportHistoryRec: function (key) {
        return key ? exportHistoryCache[key] || null : null;
      },
      formatHistoryTime: formatHistoryTime,
      shouldShowDdlWidget: shouldShowDdlWidget,
      closeDdlPopover: function () {
        if (ddlState.isOpen) {
          ddlState.isOpen = false;
          renderDdlWidget();
        }
      },
      readCourseNameFromDom: readCourseNameFromDom
    });
  }
  startUiObserver();
  if (isTestDetailRoute()) {
    scheduleExamDomFallback();
  }
  // Request cached payload in case page-hook fired before content script initialized
  try {
    window.postMessage(
      { source: MESSAGE_SOURCE, type: 'REQUEST_CACHE' },
      window.location.origin
    );
  } catch (e) {
    // ignore
  }
})();
