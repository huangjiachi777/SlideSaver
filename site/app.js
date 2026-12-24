(function () {
  'use strict';

  var cfg = window.SLIDESAVER_SITE_CONFIG || {};
  var downloads = cfg.downloads || {};
  var videoCfg = cfg.videoTutorial || {};
  var feedbackCfg = cfg.feedback || {};
  var contactCfg = cfg.contact || {};

  var toastEl = document.getElementById('site-toast');
  var toastTimer = null;

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.remove('is-visible');
    }, 2600);
  }

  function copyText(text, okMsg) {
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(function () {
          showToast(okMsg || '已复制到剪贴板');
        })
        .catch(function () {
          fallbackCopy(text, okMsg);
        });
    } else {
      fallbackCopy(text, okMsg);
    }
  }

  function fallbackCopy(text, okMsg) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(okMsg || '已复制到剪贴板');
    } catch (e) {
      showToast('复制失败，请手动复制');
    }
    document.body.removeChild(ta);
  }

  function isSafeHttpUrl(url) {
    return typeof url === 'string' && /^https?:\/\//i.test(url.trim());
  }

  function isSafeAssetOrHttpUrl(url) {
    if (typeof url !== 'string') return false;
    var trimmed = url.trim();
    return /^(\.\/|\/(?!\/)|https?:\/\/)/i.test(trimmed);
  }

  function isValidBvid(bvid) {
    return typeof bvid === 'string' && /^BV[0-9A-Za-z]{6,20}$/.test(bvid.trim());
  }

  // Legacy anchor redirects so old shared links (#install / #faq / #feedback) keep working cleanly
  function handleLegacyHashRedirect() {
    var path = (window.location.pathname || '').toLowerCase();
    var isHome = path === '/' || path.endsWith('/index.html') || path.endsWith('/');
    if (!isHome) return;
    var hash = (window.location.hash || '').toLowerCase();
    if (hash === '#install') {
      window.location.replace('./install.html');
    } else if (hash === '#faq') {
      window.location.replace('./help.html#faq');
    } else if (hash === '#feedback') {
      window.location.replace('./help.html#feedback');
    }
  }

  // 1. Bind config text placeholders
  function bindConfigValues() {
    var map = {
      version: cfg.version || 'v1.4.1',
      updatedAt: cfg.updatedAt || '2026-12-23',
      supportedPlatforms: cfg.supportedPlatforms || '集美大学智慧教学平台（kt.jmu.edu.cn） · 课堂派（*.ketangpai.com / *.ketangpai.cn）',
      zipFileName: downloads.zipFileName || 'SlideSaver-v1.4.1.zip',
      zipSizeHint: downloads.zipSizeHint || '约 294 KB · 含完整离线扩展包'
    };

    var nodes = document.querySelectorAll('[data-bind]');
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute('data-bind');
      if (map[key] !== undefined) {
        nodes[i].textContent = map[key];
      }
    }

    var zipFile = downloads.zipFileName || 'SlideSaver-v1.4.1.zip';
    var zipUrl = isSafeAssetOrHttpUrl(downloads.zipUrl)
      ? downloads.zipUrl.trim()
      : '/dl/' + zipFile;
    if (window.location.protocol === 'file:' && /^\/dl\//.test(zipUrl)) {
      zipUrl = './downloads/' + zipFile;
    }
    var zipBtns = [document.getElementById('hero-zip-btn'), document.getElementById('banner-zip-btn')];
    for (var z = 0; z < zipBtns.length; z++) {
      if (!zipBtns[z]) continue;
      zipBtns[z].href = zipUrl;
      zipBtns[z].setAttribute('download', zipFile);
    }

    // Official Store primary buttons (Edge & Chrome Web Store)
    var hasEdgeStore = isSafeHttpUrl(downloads.edgeStoreUrl);
    var hasChromeStore = isSafeHttpUrl(downloads.chromeStoreUrl);

    if (hasEdgeStore || hasChromeStore) {
      var heroEdge = document.getElementById('hero-edge-btn');
      var bannerEdge = document.getElementById('banner-edge-btn');
      var heroChrome = document.getElementById('hero-chrome-btn');
      var bannerChrome = document.getElementById('banner-chrome-btn');
      var heroZip = document.getElementById('hero-zip-btn');
      var heroZipLabel = document.getElementById('hero-zip-label');
      var bannerZip = document.getElementById('banner-zip-btn');
      var bannerZipLabel = document.getElementById('banner-zip-label');
      var edgeBadge = document.getElementById('edge-store-badge');
      var chromeBadge = document.getElementById('chrome-store-badge');
      var actionNote = document.getElementById('download-action-note');
      var storeReadyHint = document.getElementById('store-ready-hint');

      if (hasEdgeStore) {
        var edgeUrl = downloads.edgeStoreUrl.trim();
        if (heroEdge) {
          heroEdge.href = edgeUrl;
          heroEdge.classList.remove('is-hidden');
        }
        if (bannerEdge) {
          bannerEdge.href = edgeUrl;
          bannerEdge.classList.remove('is-hidden');
        }
        if (edgeBadge) edgeBadge.classList.remove('is-hidden');
      }

      if (hasChromeStore) {
        var chromeUrl = downloads.chromeStoreUrl.trim();
        if (heroChrome) {
          heroChrome.href = chromeUrl;
          heroChrome.classList.remove('is-hidden');
        }
        if (bannerChrome) {
          bannerChrome.href = chromeUrl;
          bannerChrome.classList.remove('is-hidden');
        }
        if (chromeBadge) chromeBadge.classList.remove('is-hidden');
      }

      if (heroZip) {
        heroZip.classList.remove('btn-primary');
        heroZip.classList.add('btn-secondary');
      }
      if (heroZipLabel) {
        heroZipLabel.textContent = hasChromeStore ? '离线安装包 (ZIP)' : 'Chrome / 离线包 (ZIP)';
      }
      if (bannerZip) {
        bannerZip.classList.remove('btn-primary', 'btn-lg');
        bannerZip.classList.add('btn-secondary');
      }
      if (bannerZipLabel) {
        bannerZipLabel.textContent = hasChromeStore
          ? '下载离线 ZIP（直连 / 手动安装）'
          : '下载离线 ZIP（Chrome / 手动）';
      }
      if (actionNote) actionNote.classList.remove('is-hidden');
      if (storeReadyHint) storeReadyHint.classList.remove('is-hidden');
    }

    if (isSafeHttpUrl(downloads.githubRepoUrl)) {
      var footerGh = document.getElementById('footer-github-link');
      if (footerGh) {
        footerGh.href = downloads.githubRepoUrl.trim();
        footerGh.classList.remove('is-hidden');
      }
    }
  }

  // 2. Browser detection & Edge/Chrome tutorial toggle
  var BROWSER_GUIDES = {
    edge: {
      label: 'Microsoft Edge',
      extUrl: 'edge://extensions/',
      step3Title: '开启「开发人员模式」',
      step3Desc: '在 Edge 扩展页的左侧栏（窄屏时在左上方菜单中）找到「开发人员模式」开关，点击将其打开。',
      devLabel: '开发人员模式',
      devPos: '位于页面左侧栏',
      step4Title: '点击「加载解压缩的扩展」并刷新生效',
      step4Desc: '点击页面顶部的「加载解压缩的扩展」，选中第 1 步解压出来的文件夹（含 manifest.json 那一层）；回到教学平台页面按 F5 刷新，右下角出现 ● DDL（进入课程页还会显示「资料下载」）即可生效！',
      loadBtn: '加载解压缩的扩展'
    },
    chrome: {
      label: 'Google Chrome',
      extUrl: 'chrome://extensions/',
      step3Title: '开启右上角「开发者模式」',
      step3Desc: '在 Chrome 扩展程序页面的右上角找到「开发者模式」开关，点击将其打开（开关变蓝）。',
      devLabel: '开发者模式',
      devPos: '位于页面右上角',
      step4Title: '点击「加载已解压的扩展程序」并刷新生效',
      step4Desc: '点击左上角出现的「加载已解压的扩展程序」，选中第 1 步解压出来的文件夹（含 manifest.json 那一层）；回到教学平台页面按 F5 刷新，右下角出现 ● DDL（进入课程页还会显示「资料下载」）即可生效！',
      loadBtn: '加载已解压的扩展程序'
    }
  };

  var currentBrowser = 'edge';

  function detectUserBrowser() {
    var ua = navigator.userAgent || '';
    var isMobile = /Mobile|Android|iPhone|iPad|iPod|MicroMessenger|QQ\//i.test(ua);
    var isEdge = /Edg\//i.test(ua);
    var isChrome = /Chrome\//i.test(ua) && !isEdge;
    var isMac = /Mac OS X|Macintosh/i.test(ua);
    var isWin = /Windows/i.test(ua);
    var osName = isWin ? 'Windows' : (isMac ? 'macOS' : '桌面端');

    var detectText = document.getElementById('browser-detect-text');
    var fbBrowser = document.getElementById('fb-browser');
    var mobileNotice = document.getElementById('mobile-notice');
    var copySiteUrlBtn = document.getElementById('copy-site-url-btn');

    if (isMobile) {
      currentBrowser = 'edge';
      if (detectText) detectText.textContent = '浏览器扩展仅支持电脑端安装，请复制链接到电脑 Edge / Chrome 打开';
      if (mobileNotice) mobileNotice.classList.remove('is-hidden');
      if (copySiteUrlBtn) {
        copySiteUrlBtn.addEventListener('click', function () {
          copyText(window.location.href, '已复制官网链接，快发到电脑浏览器打开吧');
        });
      }
      if (fbBrowser && !fbBrowser.value) fbBrowser.value = '移动端预览（需电脑端安装）';
      return;
    }

    var hasEdgeStore = isSafeHttpUrl(downloads.edgeStoreUrl);
    var hasChromeStore = isSafeHttpUrl(downloads.chromeStoreUrl);

    if (isEdge) {
      currentBrowser = 'edge';
      if (detectText) {
        detectText.textContent = hasEdgeStore
          ? '已识别 Microsoft Edge · 点上方按钮一键直装，国内直连且自动更新'
          : '已识别 Microsoft Edge · 离线教程已自动对齐 Edge 步骤';
      }
      if (fbBrowser && !fbBrowser.value) fbBrowser.value = 'Microsoft Edge / ' + osName;
    } else if (isChrome) {
      currentBrowser = 'chrome';
      if (hasChromeStore) {
        // Promote Chrome Web Store button to primary first slot for Chrome users
        var heroGroup = document.getElementById('hero-cta-group');
        var heroChromeBtn = document.getElementById('hero-chrome-btn');
        var heroEdgeBtn = document.getElementById('hero-edge-btn');
        if (heroGroup && heroChromeBtn && heroEdgeBtn) {
          heroGroup.insertBefore(heroChromeBtn, heroEdgeBtn);
          heroChromeBtn.classList.remove('btn-teal');
          heroChromeBtn.classList.add('btn-primary');
          heroEdgeBtn.classList.remove('btn-primary');
          heroEdgeBtn.classList.add('btn-teal');
        }
        var bannerGroup = document.getElementById('banner-actions-group');
        var bannerChromeBtn = document.getElementById('banner-chrome-btn');
        var bannerEdgeBtn = document.getElementById('banner-edge-btn');
        if (bannerGroup && bannerChromeBtn && bannerEdgeBtn) {
          bannerGroup.insertBefore(bannerChromeBtn, bannerEdgeBtn);
          bannerChromeBtn.classList.remove('btn-teal');
          bannerChromeBtn.classList.add('btn-primary');
          bannerEdgeBtn.classList.remove('btn-primary');
          bannerEdgeBtn.classList.add('btn-teal');
        }
      }
      if (detectText) {
        detectText.textContent = hasChromeStore
          ? '已识别 Google Chrome · 点上方一键直装，打不开商店可直接下离线包'
          : hasEdgeStore
            ? '已识别 Google Chrome · 请下载离线包（ZIP），教程已对齐 Chrome'
            : '已识别 Google Chrome · 离线教程已自动对齐 Chrome 步骤';
      }
      if (fbBrowser && !fbBrowser.value) fbBrowser.value = 'Google Chrome / ' + osName;
    } else {
      currentBrowser = 'edge';
      if (fbBrowser && !fbBrowser.value) fbBrowser.value = '桌面浏览器 / ' + osName;
    }
  }

  // Interactive Hero Showcase Tabs
  function initHeroShowcase() {
    var tabs = document.querySelectorAll('[data-showcase]');
    var panes = document.querySelectorAll('[data-showcase-pane]');
    if (!tabs.length || !panes.length) return;

    function activate(key) {
      for (var i = 0; i < tabs.length; i++) {
        var on = tabs[i].getAttribute('data-showcase') === key;
        tabs[i].classList.toggle('is-active', on);
        tabs[i].setAttribute('aria-selected', on ? 'true' : 'false');
      }
      for (var j = 0; j < panes.length; j++) {
        panes[j].classList.toggle('is-active', panes[j].getAttribute('data-showcase-pane') === key);
      }
    }

    for (var t = 0; t < tabs.length; t++) {
      tabs[t].addEventListener('click', function () {
        activate(this.getAttribute('data-showcase'));
      });
    }
  }

  function applyBrowserGuide(which) {
    var g = BROWSER_GUIDES[which] || BROWSER_GUIDES.edge;
    currentBrowser = which === 'chrome' ? 'chrome' : 'edge';

    var segBtns = document.querySelectorAll('[data-browser]');
    for (var i = 0; i < segBtns.length; i++) {
      segBtns[i].classList.toggle('is-active', segBtns[i].getAttribute('data-browser') === currentBrowser);
    }

    var map = {
      'ext-url-code': g.extUrl,
      'step2-url-text': g.extUrl,
      'diag-url-text': g.extUrl,
      'step3-title': g.step3Title,
      'step3-desc': g.step3Desc,
      'diag-dev-label': g.devLabel,
      'diag-dev-pos': g.devPos,
      'step4-title': g.step4Title,
      'step4-desc': g.step4Desc,
      'diag-load-btn': g.loadBtn
    };
    var ids = Object.keys(map);
    for (var k = 0; k < ids.length; k++) {
      var el = document.getElementById(ids[k]);
      if (el) el.textContent = map[ids[k]];
    }
  }

  // 3. Tutorial tab switch (Graphic Guide vs Video)
  function initTutorialTabs() {
    var tabs = document.querySelectorAll('[data-tutorial-tab]');
    var panelGuide = document.getElementById('panel-guide');
    var panelVideo = document.getElementById('panel-video');

    for (var i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener('click', function () {
        var target = this.getAttribute('data-tutorial-tab');
        for (var j = 0; j < tabs.length; j++) {
          var isAct = tabs[j].getAttribute('data-tutorial-tab') === target;
          tabs[j].classList.toggle('is-active', isAct);
          tabs[j].setAttribute('aria-selected', isAct ? 'true' : 'false');
        }
        if (panelGuide) panelGuide.classList.toggle('is-hidden', target !== 'guide');
        if (panelVideo) panelVideo.classList.toggle('is-hidden', target !== 'video');
      });
    }

    var browserBtns = document.querySelectorAll('[data-browser]');
    for (var b = 0; b < browserBtns.length; b++) {
      browserBtns[b].addEventListener('click', function () {
        applyBrowserGuide(this.getAttribute('data-browser'));
      });
    }

    var copyUrlBtn = document.getElementById('copy-ext-url-btn');
    if (copyUrlBtn) {
      copyUrlBtn.addEventListener('click', function () {
        var url = BROWSER_GUIDES[currentBrowser].extUrl;
        copyText(url, '已复制 ' + url + '，粘贴到浏览器地址栏回车即可');
      });
    }
  }

  // 4. Video tutorial renderer
  function renderVideoSection() {
    var titleEl = document.getElementById('video-title');
    var durEl = document.getElementById('video-duration');
    var watchEl = document.getElementById('video-watch-link');
    var stage = document.getElementById('video-stage');
    if (!stage) return;

    if (titleEl && videoCfg.title) titleEl.textContent = videoCfg.title;
    if (durEl && videoCfg.duration) durEl.textContent = videoCfg.duration;

    var bvid = isValidBvid(videoCfg.bilibiliBvid) ? videoCfg.bilibiliBvid.trim() : '';
    var embedUrl = isSafeHttpUrl(videoCfg.embedUrl) ? videoCfg.embedUrl.trim() : '';
    var mp4Url = isSafeAssetOrHttpUrl(videoCfg.mp4Url) ? videoCfg.mp4Url.trim() : '';
    var watchUrl = isSafeHttpUrl(videoCfg.watchUrl)
      ? videoCfg.watchUrl.trim()
      : (bvid ? 'https://www.bilibili.com/video/' + encodeURIComponent(bvid) : '');

    if (watchEl && watchUrl) {
      watchEl.href = watchUrl;
      watchEl.classList.remove('is-hidden');
    }

    stage.textContent = '';

    if (bvid || embedUrl) {
      var iframe = document.createElement('iframe');
      iframe.src =
        embedUrl ||
        'https://player.bilibili.com/player.html?bvid=' + encodeURIComponent(bvid) + '&page=1&high_quality=1&danmaku=0';
      iframe.setAttribute('allowfullscreen', 'true');
      iframe.setAttribute('allow', 'fullscreen; picture-in-picture');
      iframe.setAttribute('loading', 'lazy');
      iframe.setAttribute('referrerpolicy', 'no-referrer');
      iframe.title = videoCfg.title || 'SlideSaver 安装视频教程';
      stage.appendChild(iframe);
      return;
    }

    if (mp4Url) {
      var video = document.createElement('video');
      video.src = mp4Url;
      if (isSafeAssetOrHttpUrl(videoCfg.posterUrl)) {
        video.poster = videoCfg.posterUrl.trim();
      }
      video.controls = true;
      video.playsInline = true;
      video.preload = 'metadata';
      stage.appendChild(video);
      return;
    }

    // Friendly end-user placeholder until video tutorial is published
    var box = document.createElement('div');
    box.className = 'video-placeholder';

    var playIcon = document.createElement('div');
    playIcon.className = 'video-play-badge';
    playIcon.textContent = '▶';

    var h4 = document.createElement('h4');
    h4.textContent = '安装视频教程正在准备中';

    var p = document.createElement('p');
    p.textContent = '现在可以直接对照「图文分步教程」操作，只需 4 步、约 30 秒就能完成 ZIP 解压与加载安装。';

    var switchBtn = document.createElement('button');
    switchBtn.type = 'button';
    switchBtn.className = 'btn btn-primary btn-sm';
    switchBtn.textContent = '先看 4 步图文教程 →';
    switchBtn.addEventListener('click', function () {
      var guideTab = document.querySelector('[data-tutorial-tab="guide"]');
      if (guideTab) guideTab.click();
    });

    box.appendChild(playIcon);
    box.appendChild(h4);
    box.appendChild(p);
    box.appendChild(switchBtn);
    stage.appendChild(box);
  }

  // 5. Feedback channels & template generator
  function initFeedbackSection() {
    var linksWrap = document.getElementById('feedback-external-links');
    if (linksWrap) {
      linksWrap.textContent = '';
      var hasSeparateSchoolForm = isSafeHttpUrl(feedbackCfg.schoolAdaptUrl);
      var externalButtons = [
        {
          url: feedbackCfg.bugFormUrl,
          label: hasSeparateSchoolForm ? '在线提交反馈表单 ↗' : '在线反馈 / 申请适配新学校 ↗',
          cls: 'btn btn-primary btn-sm'
        },
        { url: feedbackCfg.schoolAdaptUrl, label: '申请适配我的学校 ↗', cls: 'btn btn-teal btn-sm' },
        { url: feedbackCfg.githubIssuesUrl, label: 'GitHub Issues ↗', cls: 'btn btn-secondary btn-sm' }
      ];
      for (var i = 0; i < externalButtons.length; i++) {
        if (!isSafeHttpUrl(externalButtons[i].url)) continue;
        var a = document.createElement('a');
        a.href = externalButtons[i].url.trim();
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.className = externalButtons[i].cls;
        a.textContent = externalButtons[i].label;
        linksWrap.appendChild(a);
      }
    }

    var mailBtn = document.getElementById('fb-open-mail-btn');
    var email = typeof contactCfg.email === 'string' ? contactCfg.email.trim() : '';
    if (mailBtn && email) {
      mailBtn.classList.remove('is-hidden');
      mailBtn.addEventListener('click', function () {
        var payload = buildFeedbackText();
        var subj = '[SlideSaver] ' + (document.getElementById('fb-type').value || '用户反馈');
        window.location.href =
          'mailto:' + encodeURIComponent(email) +
          '?subject=' + encodeURIComponent(subj) +
          '&body=' + encodeURIComponent(payload);
      });
    }

    var form = document.getElementById('feedback-helper-form');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var text = buildFeedbackText();
        copyText(text, '反馈内容已复制，可直接发给作者或贴入反馈问卷');
      });
    }
  }

  function buildFeedbackText() {
    var typeVal = (document.getElementById('fb-type') && document.getElementById('fb-type').value) || 'Bug 反馈';
    var browserVal = (document.getElementById('fb-browser') && document.getElementById('fb-browser').value.trim()) || '未填写';
    var descVal = (document.getElementById('fb-desc') && document.getElementById('fb-desc').value.trim()) || '（请补充具体页面与现象）';
    var diagVal = (document.getElementById('fb-diag') && document.getElementById('fb-diag').value.trim()) || '';

    var lines = [
      '【SlideSaver ' + typeVal + '】',
      '版本：' + (cfg.version || 'v1.4.1'),
      '环境：' + browserVal,
      '说明：' + descVal
    ];
    if (diagVal) {
      lines.push('脱敏诊断信息：\n' + diagVal);
    }
    return lines.join('\n');
  }

  // 6. Contact channels list (auto-hides unconfigured channels so no developer placeholder ever leaks)
  function renderContactSection() {
    var listEl = document.getElementById('contact-cards');
    if (!listEl) return;
    listEl.textContent = '';

    var candidates = [
      {
        title: 'QQ 交流反馈群',
        value: typeof contactCfg.qqGroup === 'string' ? contactCfg.qqGroup.trim() : '',
        actionType: isSafeHttpUrl(contactCfg.qqGroupUrl) ? 'link' : 'copy',
        actionLabel: isSafeHttpUrl(contactCfg.qqGroupUrl) ? '一键加群' : '复制群号',
        href: contactCfg.qqGroupUrl,
        copyValue: contactCfg.qqGroup
      },
      {
        title: '作者微信',
        value: typeof contactCfg.wechatId === 'string' ? contactCfg.wechatId.trim() : '',
        actionType: 'copy',
        actionLabel: '复制微信号',
        copyValue: contactCfg.wechatId
      },
      {
        title: '联系邮箱',
        value: typeof contactCfg.email === 'string' ? contactCfg.email.trim() : '',
        actionType: 'copy',
        actionLabel: '复制邮箱',
        copyValue: contactCfg.email
      }
    ];

    if (isSafeHttpUrl(contactCfg.bilibiliUrl)) {
      candidates.push({
        title: 'B 站主页（教程与更新动态）',
        value: '查看最新功能演示与安装视频',
        actionType: 'link',
        actionLabel: '去看看 ↗',
        href: contactCfg.bilibiliUrl
      });
    }
    if (isSafeHttpUrl(contactCfg.xiaohongshuUrl)) {
      candidates.push({
        title: '小红书主页',
        value: '期末复习工具与效率分享',
        actionType: 'link',
        actionLabel: '去看看 ↗',
        href: contactCfg.xiaohongshuUrl
      });
    }

    var activeItems = candidates.filter(function (it) { return Boolean(it.value); });

    if (!activeItems.length) {
      var emptyCard = document.createElement('div');
      emptyCard.className = 'contact-item';
      var emptyMeta = document.createElement('div');
      emptyMeta.className = 'contact-meta';
      var emptyTitle = document.createElement('strong');
      emptyTitle.textContent = '联系方式即将公开';
      var emptySpan = document.createElement('span');
      emptySpan.className = 'is-placeholder';
      emptySpan.textContent = '欢迎先使用左侧反馈工具复制反馈信息，或等待作者补充交流群与联系渠道。';
      emptyMeta.appendChild(emptyTitle);
      emptyMeta.appendChild(emptySpan);
      emptyCard.appendChild(emptyMeta);
      listEl.appendChild(emptyCard);
    } else {
      for (var i = 0; i < activeItems.length; i++) {
        (function (it) {
          var card = document.createElement('div');
          card.className = 'contact-item';

          var meta = document.createElement('div');
          meta.className = 'contact-meta';

          var strong = document.createElement('strong');
          strong.textContent = it.title;
          meta.appendChild(strong);

          var span = document.createElement('span');
          span.textContent = it.value;
          meta.appendChild(span);

          card.appendChild(meta);

          if (it.actionType === 'link' && isSafeHttpUrl(it.href)) {
            var link = document.createElement('a');
            link.href = it.href.trim();
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.className = 'btn btn-secondary btn-xs';
            link.textContent = it.actionLabel;
            card.appendChild(link);
          } else if (it.copyValue) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn btn-secondary btn-xs';
            btn.textContent = it.actionLabel;
            btn.addEventListener('click', function () {
              copyText(String(it.copyValue).trim(), '已复制：' + String(it.copyValue).trim());
            });
            card.appendChild(btn);
          }

          listEl.appendChild(card);
        })(activeItems[i]);
      }
    }

    var hasAfdian = isSafeHttpUrl(contactCfg.afdianUrl);
    var qrUrl = contactCfg.coffeeQrUrl || contactCfg.sponsorQrUrl;
    var coffeeTitle = contactCfg.coffeeTitle || contactCfg.sponsorTitle;
    var coffeeDesc = contactCfg.coffeeDesc || contactCfg.sponsorDesc;
    var hasCoffeeQr = isSafeAssetOrHttpUrl(qrUrl);
    if (hasAfdian || hasCoffeeQr) {
      var coffeeCard = document.getElementById('coffee-card');
      var coffeeTitleEl = document.getElementById('coffee-title');
      var coffeeDescEl = document.getElementById('coffee-desc');
      var coffeeLinkEl = document.getElementById('coffee-link');
      var coffeeQrWrap = document.getElementById('coffee-qr-wrap');
      var coffeeQrImg = document.getElementById('coffee-qr-img');

      if (coffeeTitleEl && coffeeTitle) coffeeTitleEl.textContent = coffeeTitle;
      if (coffeeDescEl && coffeeDesc) coffeeDescEl.textContent = coffeeDesc;
      if (hasAfdian && coffeeLinkEl) {
        coffeeLinkEl.href = contactCfg.afdianUrl.trim();
        coffeeLinkEl.classList.remove('is-hidden');
      }
      if (hasCoffeeQr && coffeeQrWrap && coffeeQrImg) {
        coffeeQrImg.src = qrUrl.trim();
        coffeeQrWrap.classList.remove('is-hidden');
      }
      if (coffeeCard) coffeeCard.classList.remove('is-hidden');
    }
  }

  // 7. Smooth SPA-like page navigation (hover/idle prefetch + sliding nav indicator + zero-flash swap)
  var INTERNAL_PAGES = {
    '': 'index.html',
    'index': 'index.html',
    'index.html': 'index.html',
    'install': 'install.html',
    'install.html': 'install.html',
    'help': 'help.html',
    'help.html': 'help.html',
    'privacy': 'privacy.html',
    'privacy.html': 'privacy.html'
  };

  var pageHtmlCache = {};
  var inflightPrefetches = {};
  var navSeq = 0;
  var activePage = normalizeInternalPage(window.location.pathname) || 'index.html';
  var navIndicatorEl = null;
  var routeProgressEl = null;
  var prefersReducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function normalizeInternalPage(pathname) {
    var clean = String(pathname || '/').replace(/\/+$/, '');
    var seg = clean.split('/').pop() || '';
    var key = seg.toLowerCase();
    return Object.prototype.hasOwnProperty.call(INTERNAL_PAGES, key)
      ? INTERNAL_PAGES[key]
      : null;
  }

  function resolveInternalUrl(href) {
    if (!href) return null;
    try {
      var u = new URL(href, window.location.href);
      if (u.origin !== window.location.origin) return null;
      var page = normalizeInternalPage(u.pathname);
      if (!page) return null;
      return { url: u, page: page };
    } catch (e) {
      return null;
    }
  }

  function getRouteProgressBar() {
    if (!routeProgressEl) {
      routeProgressEl = document.createElement('div');
      routeProgressEl.className = 'route-progress';
      routeProgressEl.setAttribute('aria-hidden', 'true');
      document.body.appendChild(routeProgressEl);
    }
    return routeProgressEl;
  }

  function ensureNavIndicator() {
    var nav = document.querySelector('.nav-links');
    if (!nav) return null;
    if (!navIndicatorEl || !nav.contains(navIndicatorEl)) {
      navIndicatorEl = nav.querySelector('.nav-indicator');
      if (!navIndicatorEl) {
        navIndicatorEl = document.createElement('span');
        navIndicatorEl.className = 'nav-indicator';
        navIndicatorEl.setAttribute('aria-hidden', 'true');
        nav.insertBefore(navIndicatorEl, nav.firstChild);
      }
      nav.classList.add('has-indicator');
    }
    return navIndicatorEl;
  }

  function closeMobileMenu() {
    var btn = document.querySelector('.nav-menu-btn');
    var drawer = document.getElementById('mobile-nav-drawer');
    if (btn) {
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-label', '打开导航菜单');
    }
    if (drawer) {
      drawer.classList.remove('is-open');
      drawer.setAttribute('aria-hidden', 'true');
    }
  }

  function toggleMobileMenu() {
    var btn = document.querySelector('.nav-menu-btn');
    var drawer = document.getElementById('mobile-nav-drawer');
    if (!btn || !drawer) return;
    var opening = !drawer.classList.contains('is-open');
    btn.setAttribute('aria-expanded', opening ? 'true' : 'false');
    btn.setAttribute('aria-label', opening ? '关闭导航菜单' : '打开导航菜单');
    drawer.classList.toggle('is-open', opening);
    drawer.setAttribute('aria-hidden', opening ? 'false' : 'true');
  }

  function initMobileMenu() {
    var btn = document.querySelector('.nav-menu-btn');
    var drawer = document.getElementById('mobile-nav-drawer');
    if (!btn || !drawer) return;

    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      toggleMobileMenu();
    });

    document.addEventListener('click', function (e) {
      if (!drawer.classList.contains('is-open')) return;
      var header = document.querySelector('.site-header');
      if (header && !header.contains(e.target)) {
        closeMobileMenu();
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && drawer.classList.contains('is-open')) {
        closeMobileMenu();
      }
    });
  }

  function updateNavState(targetPage, animate) {
    // Keep mobile drawer active state in sync
    var drawerLinks = document.querySelectorAll('#mobile-nav-drawer a');
    for (var m = 0; m < drawerLinks.length; m++) {
      var mInfo = resolveInternalUrl(drawerLinks[m].getAttribute('href'));
      var mMatch = Boolean(mInfo && mInfo.page === targetPage);
      drawerLinks[m].classList.toggle('is-current', mMatch);
      if (mMatch) {
        drawerLinks[m].setAttribute('aria-current', 'page');
      } else {
        drawerLinks[m].removeAttribute('aria-current');
      }
    }

    var nav = document.querySelector('.nav-links');
    if (!nav) return;
    var indicator = ensureNavIndicator();
    var links = nav.querySelectorAll('a');
    var activeLink = null;

    for (var i = 0; i < links.length; i++) {
      var info = resolveInternalUrl(links[i].getAttribute('href'));
      var isMatch = Boolean(info && info.page === targetPage);
      links[i].classList.toggle('is-current', isMatch);
      if (isMatch) {
        links[i].setAttribute('aria-current', 'page');
        activeLink = links[i];
      } else {
        links[i].removeAttribute('aria-current');
      }
    }

    if (!indicator) return;
    if (!activeLink) {
      indicator.classList.remove('is-ready');
      return;
    }

    var left = activeLink.offsetLeft;
    var top = activeLink.offsetTop;
    var width = activeLink.offsetWidth;
    var height = activeLink.offsetHeight;
    if (!width || !height) return;

    if (animate && !prefersReducedMotion) {
      indicator.classList.add('is-animated');
    } else {
      indicator.classList.remove('is-animated');
    }

    indicator.style.width = width + 'px';
    indicator.style.height = height + 'px';
    indicator.style.transform = 'translate3d(' + left + 'px, ' + top + 'px, 0)';
    indicator.classList.add('is-ready');

    if (!animate) {
      // Force layout commit before enabling future animations
      void indicator.offsetWidth;
    }
  }

  function fetchPageHtml(pageKey, fetchHref) {
    if (pageHtmlCache[pageKey]) {
      return Promise.resolve(pageHtmlCache[pageKey]);
    }
    if (inflightPrefetches[pageKey]) {
      return inflightPrefetches[pageKey];
    }
    var reqUrl = fetchHref || ('./' + pageKey);
    var p = fetch(reqUrl, { credentials: 'same-origin' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.text();
      })
      .then(function (html) {
        pageHtmlCache[pageKey] = html;
        delete inflightPrefetches[pageKey];
        return html;
      })
      .catch(function (err) {
        delete inflightPrefetches[pageKey];
        throw err;
      });
    inflightPrefetches[pageKey] = p;
    return p;
  }

  function prefetchPage(pageKey, href) {
    if (window.location.protocol === 'file:') return;
    if (!pageKey || pageHtmlCache[pageKey] || inflightPrefetches[pageKey]) return;
    fetchPageHtml(pageKey, href).catch(function () {
      // Silent prefetch ignore
    });
  }

  function warmOtherPagesInBackground() {
    if (window.location.protocol === 'file:' || typeof window.fetch !== 'function') return;
    var all = ['index.html', 'install.html', 'help.html', 'privacy.html'];
    var run = function () {
      for (var i = 0; i < all.length; i++) {
        prefetchPage(all[i], './' + all[i]);
      }
    };
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(run, { timeout: 1200 });
    } else {
      setTimeout(run, 380);
    }
  }

  function scrollToHashOrTop(hash) {
    if (hash && hash.length > 1) {
      var id = decodeURIComponent(hash.slice(1));
      var targetEl = document.getElementById(id);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'start' });
        return;
      }
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }

  function initPageContent() {
    bindConfigValues();
    detectUserBrowser();
    initHeroShowcase();
    applyBrowserGuide(currentBrowser);
    initTutorialTabs();
    renderVideoSection();
    initFeedbackSection();
    renderContactSection();
  }

  function navigateSmoothly(resolved, pushHistory) {
    var seq = ++navSeq;
    var targetPage = resolved.page;
    var targetUrl = resolved.url;

    // Same-page navigation (e.g. clicking current nav or hash anchor)
    if (targetPage === activePage) {
      if (pushHistory && targetUrl.href !== window.location.href) {
        window.history.pushState({ page: targetPage }, '', targetUrl.pathname + targetUrl.search + targetUrl.hash);
      }
      scrollToHashOrTop(targetUrl.hash);
      return;
    }

    // Immediately glide the top nav indicator for instant tactile response
    updateNavState(targetPage, true);

    var progressBar = getRouteProgressBar();
    var slowTimer = setTimeout(function () {
      if (seq === navSeq) {
        progressBar.classList.remove('is-done');
        progressBar.classList.add('is-active');
      }
    }, 120);

    var mainEl = document.querySelector('main');
    if (mainEl) {
      // Stop any active video cleanly before swapping
      var videos = mainEl.querySelectorAll('video');
      for (var v = 0; v < videos.length; v++) {
        try { videos[v].pause(); } catch (e) {}
      }
    }

    var leaveWait = prefersReducedMotion || !mainEl
      ? Promise.resolve()
      : new Promise(function (resolve) {
          mainEl.classList.remove('page-entering', 'page-entered');
          mainEl.classList.add('page-leaving');
          setTimeout(resolve, 105);
        });

    Promise.all([
      fetchPageHtml(targetPage, targetUrl.pathname + targetUrl.search),
      leaveWait
    ])
      .then(function (results) {
        clearTimeout(slowTimer);
        if (seq !== navSeq) return;

        var html = results[0];
        var parser = new DOMParser();
        var nextDoc = parser.parseFromString(html, 'text/html');
        var nextMain = nextDoc.querySelector('main');
        var curMain = document.querySelector('main');
        if (!nextMain || !curMain) {
          window.location.href = targetUrl.href;
          return;
        }

        // Sync document title
        if (nextDoc.title) {
          document.title = nextDoc.title;
        }

        // Sync footer links cleanly
        var nextFooter = nextDoc.querySelector('footer.site-footer');
        var curFooter = document.querySelector('footer.site-footer');
        if (nextFooter && curFooter) {
          curFooter.innerHTML = nextFooter.innerHTML;
        }

        // Swap main element attributes & content while invisible
        curMain.className = nextMain.className;
        if (nextMain.id) {
          curMain.id = nextMain.id;
        } else {
          curMain.removeAttribute('id');
        }
        curMain.innerHTML = nextMain.innerHTML;
        activePage = targetPage;

        if (pushHistory) {
          window.history.pushState({ page: targetPage }, '', targetUrl.pathname + targetUrl.search + targetUrl.hash);
        }

        // Re-initialize interactive widgets inside the newly swapped <main>
        initPageContent();
        updateNavState(targetPage, true);

        // Reset scroll before revealing new page
        if (targetUrl.hash && targetUrl.hash.length > 1) {
          scrollToHashOrTop(targetUrl.hash);
        } else {
          window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
        }

        // Crisp 200ms glide-in animation
        if (!prefersReducedMotion) {
          curMain.classList.remove('page-leaving', 'page-entered');
          curMain.classList.add('page-entering');
          requestAnimationFrame(function () {
            requestAnimationFrame(function () {
              if (seq !== navSeq) return;
              curMain.classList.remove('page-entering');
              curMain.classList.add('page-entered');
            });
          });
        } else {
          curMain.classList.remove('page-leaving', 'page-entering');
          curMain.classList.add('page-entered');
        }

        if (progressBar.classList.contains('is-active')) {
          progressBar.classList.remove('is-active');
          progressBar.classList.add('is-done');
          setTimeout(function () {
            progressBar.classList.remove('is-done');
          }, 260);
        }
      })
      .catch(function () {
        clearTimeout(slowTimer);
        if (seq !== navSeq) return;
        window.location.href = targetUrl.href;
      });
  }

  function initSmoothNavigation() {
    var currentPage = normalizeInternalPage(window.location.pathname) || 'index.html';
    initMobileMenu();
    updateNavState(currentPage, false);

    // Re-align sliding indicator on resize / container layout change / font settle
    var syncIndicator = function () {
      if (window.innerWidth >= 680) {
        closeMobileMenu();
      }
      updateNavState(activePage, false);
    };
    var resizeTimer = null;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(syncIndicator, 40);
    });
    var navEl = document.querySelector('.nav-links');
    if (navEl && typeof window.ResizeObserver === 'function') {
      var ro = new ResizeObserver(function () {
        requestAnimationFrame(syncIndicator);
      });
      ro.observe(navEl);
    }
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(syncIndicator);
    }

    if (window.location.protocol === 'file:' || typeof window.fetch !== 'function' || !window.history || !window.history.pushState) {
      return;
    }

    // Record initial state for back/forward
    try {
      window.history.replaceState({ page: currentPage }, '', window.location.href);
    } catch (e) {}

    // Prefetch on hover / focus / touchstart
    function handleWarmIntent(e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a || a.hasAttribute('download') || a.target === '_blank') return;
      var info = resolveInternalUrl(a.getAttribute('href'));
      if (info) prefetchPage(info.page, info.url.pathname + info.url.search);
    }
    document.addEventListener('mouseover', handleWarmIntent, { passive: true });
    document.addEventListener('focusin', handleWarmIntent, { passive: true });
    document.addEventListener('touchstart', handleWarmIntent, { passive: true });

    // Intercept normal left clicks on internal 4 pages
    document.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a || a.hasAttribute('download')) return;
      if (a.target && a.target !== '_self') return;
      var rawHref = a.getAttribute('href') || '';
      if (!rawHref || rawHref.charAt(0) === '#') return;

      var info = resolveInternalUrl(rawHref);
      if (!info) return;

      e.preventDefault();
      closeMobileMenu();
      navigateSmoothly(info, true);
    });

    // Browser Back / Forward support
    window.addEventListener('popstate', function () {
      closeMobileMenu();
      var info = resolveInternalUrl(window.location.href);
      if (info) {
        navigateSmoothly(info, false);
      }
    });

    warmOtherPagesInBackground();
  }

  // Init
  handleLegacyHashRedirect();
  initPageContent();
  initSmoothNavigation();
})();
