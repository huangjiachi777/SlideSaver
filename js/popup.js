(function () {
  'use strict';

  var STORAGE_QUALITY_KEY = 'jmu_ppt_saver_quality';
  var STORAGE_EXAM_MODE_KEY = 'jmu_exam_saver_mode';
  var STORAGE_EXAM_FORMAT_KEY = 'jmu_exam_saver_format';
  var STORAGE_CATALOG_KEY = 'slidesaver_course_catalog';
  var STORAGE_IGNORED_KEY = 'slidesaver_todo_ignored';
  var STORAGE_TODO_CACHE_KEY = 'slidesaver_todo_cache';

  var TodoRadar = globalThis.SlideSaverTodo || null;

  var badgeEl = document.getElementById('status-badge');
  var titleEl = document.getElementById('item-title');
  var hintEl = document.getElementById('status-hint');

  var pptPanel = document.getElementById('ppt-panel');
  var qualityEl = document.getElementById('quality-select');
  var downloadBtn = document.getElementById('download-btn');

  var examPanel = document.getElementById('exam-panel');
  var examModeEl = document.getElementById('exam-mode-select');
  var examFormatEl = document.getElementById('exam-format-select');
  var examExportBtn = document.getElementById('exam-export-btn');

  var resourcePanel = document.getElementById('resource-panel');
  var resourceOpenBtn = document.getElementById('resource-open-btn');

  var ddlPanel = document.getElementById('ddl-panel');
  var ddlResourceBtn = document.getElementById('ddl-resource-btn');
  var ddlListEl = document.getElementById('ddl-list');
  var ddlMoreEl = document.getElementById('ddl-more-note');
  var ddlSyncBtn = document.getElementById('ddl-sync-btn');
  var ddlOpenBtn = document.getElementById('ddl-open-btn');
  var ddlIcsBtn = document.getElementById('ddl-ics-btn');

  var offlineDdlStrip = document.getElementById('offline-ddl-strip');
  var offlineDdlText = document.getElementById('offline-ddl-text');

  var diagBtn = document.getElementById('diag-btn');

  var activeTabId = null;
  var latestDiagnostics = null;
  var latestExamInfo = null;
  var activePaperKind = 'exam'; // 'exam' | 'interact'
  var ddlEmptySyncMode = false;

  function showOnlyPanel(which) {
    pptPanel.style.display = which === 'ppt' ? 'block' : 'none';
    examPanel.style.display = which === 'exam' ? 'block' : 'none';
    if (resourcePanel) resourcePanel.style.display = which === 'resource' ? 'block' : 'none';
    ddlPanel.style.display = which === 'ddl' ? 'block' : 'none';
    if (which !== 'idle') {
      offlineDdlStrip.style.display = 'none';
    }
  }

  function renderOfflineCachedDdlStrip() {
    if (!TodoRadar || !chrome || !chrome.storage || !chrome.storage.local) return;
    chrome.storage.local.get(
      [STORAGE_TODO_CACHE_KEY, STORAGE_CATALOG_KEY, STORAGE_IGNORED_KEY],
      function (res) {
        if (!res) return;
        var rows = Array.isArray(res[STORAGE_TODO_CACHE_KEY]) ? res[STORAGE_TODO_CACHE_KEY] : [];
        var catalog = res[STORAGE_CATALOG_KEY] && typeof res[STORAGE_CATALOG_KEY] === 'object' ? res[STORAGE_CATALOG_KEY] : {};
        var ignored = res[STORAGE_IGNORED_KEY] && typeof res[STORAGE_IGNORED_KEY] === 'object' ? res[STORAGE_IGNORED_KEY] : {};
        if (!rows.length && !Object.keys(catalog).length) return;

        var items = TodoRadar.normalizeTodoItems(rows, catalog, ignored, Date.now());
        var buckets = TodoRadar.buildDdlBuckets(items);
        if (buckets.withDeadline.length > 0) {
          var urgentPart = buckets.urgent48hCount > 0 ? '（' + buckets.urgent48hCount + ' 项 48h 内）' : '';
          offlineDdlText.textContent = '待处理 DDL：' + buckets.withDeadline.length + ' 项' + urgentPart;
          offlineDdlStrip.style.display = 'flex';
        } else if (buckets.noDeadline.length > 0) {
          offlineDdlText.textContent = '本机缓存 ' + buckets.noDeadline.length + ' 项不限时任务';
          offlineDdlStrip.style.display = 'flex';
        }
      }
    );
  }

  function renderIdle(message, showOfflineDdl) {
    showOnlyPanel('ppt');
    badgeEl.textContent = '未检测到课件或试卷';
    badgeEl.className = 'status-badge idle';
    titleEl.textContent = '';
    hintEl.textContent =
      message ||
      '请进入 kt.jmu.edu.cn 的「互动课件」、「已交卷测试详情」或「互动答题」查看作答弹窗（如装插件前已打开，请刷新页面）。';
    downloadBtn.disabled = true;
    downloadBtn.textContent = '下载 PDF';
    if (showOfflineDdl) {
      renderOfflineCachedDdlStrip();
    } else {
      offlineDdlStrip.style.display = 'none';
    }
  }

  function updateExamButtonText() {
    if (!latestExamInfo) return;
    if (latestExamInfo.isExporting) {
      examExportBtn.disabled = true;
      examExportBtn.textContent = latestExamInfo.progressText || '正在导出...';
      return;
    }
    examExportBtn.disabled = false;
    var mode = examModeEl.value;
    if (mode === 'wrong') {
      examExportBtn.textContent = '导出错题 (' + latestExamInfo.missedCount + '题)';
    } else if (activePaperKind === 'interact') {
      examExportBtn.textContent = '导出互动答题 (' + latestExamInfo.totalCount + '题)';
    } else {
      examExportBtn.textContent = '导出试卷 (' + latestExamInfo.totalCount + '题)';
    }
  }

  function renderPaperStatus(info, kind) {
    activePaperKind = kind;
    latestExamInfo = info;
    showOnlyPanel('exam');

    var isInteract = kind === 'interact';
    var scoreBadge = info.earnedScore ? ' · ' + info.earnedScore + '分' : '';
    badgeEl.textContent =
      (isInteract ? '互动答题已就绪 · ' : '测试已就绪 · ') +
      info.totalCount +
      '题' +
      scoreBadge;
    badgeEl.className = isInteract ? 'status-badge interact' : 'status-badge exam';
    titleEl.textContent = info.title || (isInteract ? '互动答题' : '课后测试');

    var exportedNote = info.exportedBefore ? ' · ✓ 曾于 ' + info.exportedBefore + ' 导出' : '';
    if (info.lastError) {
      hintEl.textContent = '上次导出失败：' + info.lastError;
    } else if (isInteract) {
      var missedNote = info.missedCount > 0 ? '未满分 ' + info.missedCount + ' 题' : '可直接导出复习或刷题卷';
      hintEl.textContent = missedNote + exportedNote + '。也可点弹窗顶部导出条。';
    } else {
      hintEl.textContent =
        '未满分题目：' + info.missedCount + ' 题' + exportedNote + '。也可直接点页面顶部栏按钮导出。';
    }

    var wrongOpt = examModeEl.querySelector('option[value="wrong"]');
    if (wrongOpt) {
      if (isInteract && info.missedCount === 0) {
        wrongOpt.disabled = true;
        wrongOpt.hidden = true;
        wrongOpt.textContent = '错题本模式（无未满分记录）';
      } else {
        wrongOpt.disabled = false;
        wrongOpt.hidden = false;
        wrongOpt.textContent = '错题本模式（未满分 ' + info.missedCount + ' 题）';
      }
    }

    if (info.mode) {
      examModeEl.value = isInteract && info.missedCount === 0 && info.mode === 'wrong' ? 'review' : info.mode;
    } else if (isInteract && info.missedCount === 0 && examModeEl.value === 'wrong') {
      examModeEl.value = 'review';
    }
    if (info.format) examFormatEl.value = info.format;

    updateExamButtonText();
  }

  function renderResourceStatus(resource) {
    showOnlyPanel('resource');
    badgeEl.textContent = resource.mode === 'resource' ? '课程资料详情页' : '课程资料区就绪';
    badgeEl.className = 'status-badge ready';
    titleEl.textContent = resource.courseName || '课程资料下载';
    hintEl.textContent =
      resource.itemCount > 0
        ? '已提取 ' + resource.readyCount + ' 个可下载文件' + (resource.folderCount > 0 ? ' · ' + resource.folderCount + ' 个文件夹' : '') + '，点下方按钮展开面板下载。'
        : '支持一键提取资料区文件、进入子文件夹浏览、递归批量下载及在线预览直链保存。';
  }

  function renderDdlStatus(ddl, resource) {
    showOnlyPanel('ddl');
    titleEl.textContent = '';

    if (ddlResourceBtn) {
      if (resource && resource.available) {
        ddlResourceBtn.style.display = 'block';
        ddlResourceBtn.textContent =
          resource.readyCount > 0
            ? '打开本课资料下载面板（已提取 ' + resource.readyCount + ' 个）'
            : '打开本课资料下载面板';
      } else {
        ddlResourceBtn.style.display = 'none';
      }
    }

    var withDdl = ddl.withDeadlineCount || 0;
    var noDdl = ddl.noDeadlineCount || 0;
    var urgent = ddl.urgent48hCount || 0;
    var topList = withDdl > 0 ? (ddl.topItems || []) : (ddl.topNoDdlItems || []);

    if (urgent > 0) {
      badgeEl.textContent = 'DDL 概览 · ' + urgent + ' 项 48h 内截止';
      badgeEl.className = 'status-badge urgent';
    } else if (withDdl > 0) {
      badgeEl.textContent = 'DDL 概览 · ' + withDdl + ' 项待处理';
      badgeEl.className = 'status-badge exam';
    } else if (noDdl > 0) {
      badgeEl.textContent = 'DDL 概览 · ' + noDdl + ' 项不限时';
      badgeEl.className = 'status-badge idle';
    } else {
      badgeEl.textContent = 'DDL 概览 · 暂无待办';
      badgeEl.className = 'status-badge idle';
    }

    while (ddlListEl.firstChild) {
      ddlListEl.removeChild(ddlListEl.firstChild);
    }

    if (topList.length > 0) {
      hintEl.textContent =
        withDdl > 0
          ? '按截止时间排序，点击任务可直达对应课程；打开课件或测试页将自动切换导出面板。'
          : '近期暂无临近截止项，以下为不限时任务；打开课件或测试页将自动切换导出面板。';

      for (var i = 0; i < topList.length; i++) {
        (function (it) {
          var row = document.createElement('div');
          row.className = 'ddl-row';
          row.title = '点击前往：' + (it.courseName || '') + ' - ' + (it.title || '');

          var top = document.createElement('div');
          top.className = 'ddl-row-top';

          var dot = document.createElement('span');
          dot.className = 'ddl-dot is-' + (it.urgencyLevel || 'no_deadline');
          top.appendChild(dot);

          var itemTitle = document.createElement('span');
          itemTitle.className = 'ddl-item-title';
          itemTitle.textContent = it.title || '未命名任务';
          top.appendChild(itemTitle);

          var cd = document.createElement('span');
          cd.className = 'ddl-cd is-' + (it.urgencyLevel || 'no_deadline');
          cd.textContent = it.countdownText || '';
          top.appendChild(cd);

          var meta = document.createElement('div');
          meta.className = 'ddl-item-meta';
          meta.textContent =
            (it.courseName || '课程活动') +
            ' · ' +
            (it.typeName || '任务') +
            (it.deadlineShort ? ' · ' + it.deadlineShort : '');

          row.appendChild(top);
          row.appendChild(meta);
          row.addEventListener('click', function () {
            if (activeTabId === null || !it.routeHash) return;
            chrome.tabs.sendMessage(
              activeTabId,
              { action: 'NAVIGATE_HASH', hash: it.routeHash },
              function () {
                void chrome.runtime.lastError;
                window.close();
              }
            );
          });
          ddlListEl.appendChild(row);
        })(topList[i]);
      }

      var totalInBucket = withDdl > 0 ? withDdl : noDdl;
      if (totalInBucket > topList.length) {
        ddlMoreEl.style.display = 'block';
        ddlMoreEl.textContent =
          '还有 ' + (totalInBucket - topList.length) + ' 项未展开' +
          (withDdl > 0 && noDdl > 0 ? '，另有 ' + noDdl + ' 项不限时任务' : '');
      } else if (withDdl > 0 && noDdl > 0) {
        ddlMoreEl.style.display = 'block';
        ddlMoreEl.textContent = '另有 ' + noDdl + ' 项不限时任务可在页面 DDL 面板查看';
      } else {
        ddlMoreEl.style.display = 'none';
      }

      ddlEmptySyncMode = false;
      ddlOpenBtn.textContent = '展开面板';
    } else {
      hintEl.textContent =
        '尚未同步到待办任务。点击下方「一键同步」即可自动拉取全部在修课程的最新作业、测试与互动答题。';
      ddlMoreEl.style.display = 'none';
      ddlEmptySyncMode = true;
      ddlOpenBtn.textContent = '去待办页';
    }

    ddlIcsBtn.style.display = withDdl > 0 ? 'inline-block' : 'none';
  }

  function renderStatus(status) {
    latestDiagnostics = status.diagnostics || null;
    if (latestDiagnostics) {
      diagBtn.style.display = 'inline';
    }

    if (status.quality) {
      qualityEl.value = status.quality;
    }

    if (status.pageType === 'exam' && status.exam && status.exam.ready) {
      renderPaperStatus(status.exam, 'exam');
      return;
    }

    if (status.pageType === 'interact' && status.interact && status.interact.ready) {
      renderPaperStatus(status.interact, 'interact');
      return;
    }

    if (status.pageType === 'resource' && status.resource && status.resource.available) {
      renderResourceStatus(status.resource);
      return;
    }

    if (status.pageType === 'ddl' && status.ddl) {
      renderDdlStatus(status.ddl, status.resource);
      return;
    }

    showOnlyPanel('ppt');

    if (!status.ready) {
      if (status.lastError) {
        badgeEl.textContent = '捕获异常';
        badgeEl.className = 'status-badge error';
        titleEl.textContent = '';
        hintEl.textContent = status.lastError + '。可点击下方“复制诊断信息”用于排查。';
      } else {
        renderIdle(null, false);
      }
      return;
    }

    badgeEl.textContent = '课件已就绪 · 共 ' + status.slideCount + ' 页';
    badgeEl.className = 'status-badge ready';
    titleEl.textContent = status.title || '课堂派互动课件';
    var pptExportedNote = status.exportedBefore ? '✓ 曾于 ' + status.exportedBefore + ' 导出。' : '';
    hintEl.textContent = status.lastError
      ? '上次导出失败：' + status.lastError
      : pptExportedNote + '也可以直接点击课件页顶部导航栏里的「下载 PDF」按钮。';

    if (status.isExporting) {
      downloadBtn.disabled = true;
      downloadBtn.textContent = status.progressText || '正在生成 PDF...';
    } else {
      downloadBtn.disabled = false;
      downloadBtn.textContent = '下载 PDF (' + status.slideCount + '页)';
    }
  }

  function loadDefaultPrefs() {
    chrome.storage.local.get(
      [STORAGE_QUALITY_KEY, STORAGE_EXAM_MODE_KEY, STORAGE_EXAM_FORMAT_KEY],
      function (res) {
        if (!res) return;
        if (res[STORAGE_QUALITY_KEY]) qualityEl.value = res[STORAGE_QUALITY_KEY];
        if (res[STORAGE_EXAM_MODE_KEY]) examModeEl.value = res[STORAGE_EXAM_MODE_KEY];
        if (res[STORAGE_EXAM_FORMAT_KEY]) examFormatEl.value = res[STORAGE_EXAM_FORMAT_KEY];
      }
    );
  }

  function refreshStatus() {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var tab = tabs && tabs[0];
      if (!tab || typeof tab.id !== 'number') {
        renderIdle(null, true);
        return;
      }

      activeTabId = tab.id;
      chrome.tabs.sendMessage(tab.id, { action: 'GET_STATUS' }, function (resp) {
        if (chrome.runtime.lastError || !resp) {
          renderIdle(
            '当前标签页未启用插件。请切换到 kt.jmu.edu.cn、ketangpai.com 或 ketangpai.cn 页面使用（如刚装好插件请刷新该页）。',
            true
          );
          return;
        }
        renderStatus(resp);
      });
    });
  }

  qualityEl.addEventListener('change', function () {
    var val = qualityEl.value;
    var obj = {};
    obj[STORAGE_QUALITY_KEY] = val;
    chrome.storage.local.set(obj);

    if (activeTabId !== null) {
      chrome.tabs.sendMessage(activeTabId, { action: 'SET_QUALITY', quality: val }, function () {
        void chrome.runtime.lastError;
      });
    }
  });

  downloadBtn.addEventListener('click', function () {
    if (activeTabId === null) return;
    downloadBtn.disabled = true;
    downloadBtn.textContent = '已触发下载，请看页面进度...';
    chrome.tabs.sendMessage(activeTabId, { action: 'START_EXPORT' }, function () {
      void chrome.runtime.lastError;
    });
  });

  function syncExamPrefToTab() {
    var obj = {};
    obj[STORAGE_EXAM_MODE_KEY] = examModeEl.value;
    obj[STORAGE_EXAM_FORMAT_KEY] = examFormatEl.value;
    chrome.storage.local.set(obj);
    updateExamButtonText();

    if (activeTabId !== null) {
      chrome.tabs.sendMessage(
        activeTabId,
        { action: 'SET_EXAM_PREF', mode: examModeEl.value, format: examFormatEl.value },
        function () {
          void chrome.runtime.lastError;
        }
      );
    }
  }

  examModeEl.addEventListener('change', syncExamPrefToTab);
  examFormatEl.addEventListener('change', syncExamPrefToTab);

  examExportBtn.addEventListener('click', function () {
    if (activeTabId === null) return;
    examExportBtn.disabled = true;
    examExportBtn.textContent = '已触发导出...';
    var action = activePaperKind === 'interact' ? 'START_INTERACT_EXPORT' : 'START_EXAM_EXPORT';
    chrome.tabs.sendMessage(
      activeTabId,
      { action: action, mode: examModeEl.value, format: examFormatEl.value },
      function () {
        void chrome.runtime.lastError;
      }
    );
  });

  function triggerOpenResourcePanel() {
    if (activeTabId === null) return;
    chrome.tabs.sendMessage(activeTabId, { action: 'OPEN_RESOURCE_PANEL' }, function () {
      void chrome.runtime.lastError;
      window.close();
    });
  }

  if (resourceOpenBtn) {
    resourceOpenBtn.addEventListener('click', triggerOpenResourcePanel);
  }
  if (ddlResourceBtn) {
    ddlResourceBtn.addEventListener('click', triggerOpenResourcePanel);
  }

  if (ddlSyncBtn) {
    ddlSyncBtn.addEventListener('click', function () {
      if (activeTabId === null) return;
      chrome.tabs.sendMessage(activeTabId, { action: 'SYNC_DDL_NOW' }, function () {
        void chrome.runtime.lastError;
        window.close();
      });
    });
  }

  ddlOpenBtn.addEventListener('click', function () {
    if (activeTabId === null) return;
    var msg = ddlEmptySyncMode
      ? { action: 'NAVIGATE_HASH', hash: '#/main/todo' }
      : { action: 'OPEN_DDL_POPOVER' };
    chrome.tabs.sendMessage(activeTabId, msg, function () {
      void chrome.runtime.lastError;
      window.close();
    });
  });

  ddlIcsBtn.addEventListener('click', function () {
    if (activeTabId === null) return;
    var oldText = ddlIcsBtn.textContent;
    ddlIcsBtn.disabled = true;
    ddlIcsBtn.textContent = '导出中...';
    chrome.tabs.sendMessage(activeTabId, { action: 'EXPORT_DDL_ICS' }, function () {
      void chrome.runtime.lastError;
      ddlIcsBtn.textContent = '已导出 ✓';
      setTimeout(function () {
        ddlIcsBtn.disabled = false;
        ddlIcsBtn.textContent = oldText;
      }, 1400);
    });
  });

  diagBtn.addEventListener('click', function () {
    if (!latestDiagnostics) return;
    var text = JSON.stringify(latestDiagnostics, null, 2);
    navigator.clipboard
      .writeText(text)
      .then(function () {
        var old = diagBtn.textContent;
        diagBtn.textContent = '已复制 ✓';
        setTimeout(function () {
          diagBtn.textContent = old;
        }, 1500);
      })
      .catch(function () {});
  });

  loadDefaultPrefs();
  refreshStatus();
})();
