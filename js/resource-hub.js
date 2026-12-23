(function (root) {
  'use strict';

  var STRONG_EXT_RE = /\.(mp4|m4v|webm|mov|mkv|avi|wmv|flv|m3u8|mp3|m4a|wav|aac|pdf|ppt|pptx|pps|ppsx|pptm|doc|docx|docm|xls|xlsx|xlsm|csv|zip|rar|7z|tar|gz|png|jpe?g|gif|webp|bmp|svg|epub|caj)$/i;
  var WEAK_EXT_RE = /\.(txt|md|json|xml|html?)$/i;
  var APPENDABLE_EXT_SET = {
    pdf: 1, ppt: 1, pptx: 1, pps: 1, ppsx: 1, pptm: 1,
    doc: 1, docx: 1, docm: 1, xls: 1, xlsx: 1, xlsm: 1, csv: 1,
    zip: 1, rar: 1, '7z': 1, tar: 1, gz: 1,
    mp4: 1, m4v: 1, webm: 1, mov: 1, mkv: 1, avi: 1, wmv: 1, flv: 1,
    mp3: 1, m4a: 1, wav: 1, aac: 1,
    png: 1, jpg: 1, jpeg: 1, gif: 1, webp: 1, bmp: 1, svg: 1,
    txt: 1, md: 1, json: 1, epub: 1, caj: 1
  };
  var VIDEO_EXT_SET = {
    mp4: 1, m4v: 1, webm: 1, mov: 1, mkv: 1, avi: 1, wmv: 1, flv: 1
  };

  function decodeHtmlEntities(str) {
    return String(str || '')
      .replace(/\\u0026/gi, '&')
      .replace(/\\u003d/gi, '=')
      .replace(/&amp;/gi, '&')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'");
  }

  function isHostInDomain(host, domain) {
    var h = String(host || '').toLowerCase();
    var d = String(domain || '').toLowerCase();
    return h === d || h.endsWith('.' + d);
  }

  function isKetangpaiHost(host) {
    var h = String(host || '').toLowerCase();
    return isHostInDomain(h, 'ketangpai.com') || isHostInDomain(h, 'ketangpai.cn');
  }

  function isClassroomHost(host) {
    var h = String(host || '').toLowerCase();
    return h === 'kt.jmu.edu.cn' || h === 'ktopenapi.jmu.edu.cn' || isKetangpaiHost(h);
  }

  function isPlatformResourceHost(host) {
    var h = String(host || '').toLowerCase();
    return h === 'ktoss.jmu.edu.cn' || isClassroomHost(h);
  }

  function isAllowedResourceHost(host) {
    var h = String(host || '').toLowerCase();
    return (
      isPlatformResourceHost(h) ||
      isHostInDomain(h, 'aliyuncs.com') ||
      isHostInDomain(h, 'myqcloud.com')
    );
  }

  function isOssHost(urlObj) {
    if (!urlObj || !urlObj.hostname) return false;
    var h = urlObj.hostname.toLowerCase();
    return (
      h === 'ktoss.jmu.edu.cn' ||
      isHostInDomain(h, 'attachments.ketangpai.com') ||
      isHostInDomain(h, 'attachments.ketangpai.cn') ||
      isHostInDomain(h, 'aliyuncs.com') ||
      isHostInDomain(h, 'myqcloud.com')
    );
  }

  function isDownloadEndpoint(urlObjOrStr) {
    try {
      var u = typeof urlObjOrStr === 'string' ? new URL(urlObjOrStr) : urlObjOrStr;
      if (!u || !u.hostname) return false;
      var h = u.hostname.toLowerCase();
      if (
        (isHostInDomain(h, 'downloadv5.ketangpai.com') || isHostInDomain(h, 'downloadv5.ketangpai.cn')) &&
        /^\/File\/download\//i.test(u.pathname)
      ) {
        return true;
      }
      if (isClassroomHost(h) && /\/File\/download\//i.test(u.pathname)) {
        return true;
      }
      return false;
    } catch (e) {
      return false;
    }
  }

  function hasAttachmentDispositionParam(urlObjOrStr) {
    try {
      var u = typeof urlObjOrStr === 'string' ? new URL(urlObjOrStr) : urlObjOrStr;
      if (!u || !u.searchParams) return false;
      var rcd = u.searchParams.get('response-content-disposition') || '';
      return /attachment/i.test(rcd);
    } catch (e) {
      return false;
    }
  }

  function hasOssSign(urlObj) {
    if (!urlObj || !urlObj.searchParams) return false;
    return (
      urlObj.searchParams.has('OSSAccessKeyId') ||
      urlObj.searchParams.has('AWSAccessKeyId') ||
      urlObj.searchParams.has('Signature') ||
      urlObj.searchParams.has('X-Amz-Signature') ||
      urlObj.searchParams.has('q-signature')
    );
  }

  function extractFurl(containerUrl, baseUrl) {
    if (!containerUrl) return null;
    var raw = decodeHtmlEntities(containerUrl);
    var match = raw.match(/(?:^|[?&])furl=/i);
    var idx = match ? match.index + match[0].length : -1;
    if (idx < 0) {
      var plainIdx = raw.indexOf('furl=');
      if (plainIdx < 0) return null;
      idx = plainIdx + 5;
    }

    var v = raw.slice(idx);
    var cut = v.search(/["'\s>]/);
    if (cut >= 0) v = v.slice(0, cut);

    var wasEncoded = /^https?%3A|^%2F%2F/i.test(v);
    if (wasEncoded) {
      // Encoded furl ends cleanly at the next unencoded '&' or '#' of the outer container URL
      var outerAmp = v.search(/[&#]/);
      if (outerAmp >= 0) v = v.slice(0, outerAmp);
      for (var round = 0; round < 2; round++) {
        if (/^https?:\/\//i.test(v)) break;
        try {
          var decoded = decodeURIComponent(v);
          if (decoded === v) break;
          v = decoded;
        } catch (e) {
          break;
        }
      }
      return v || null;
    }

    // Unencoded furl inside container URL: preserve inner params (e.g. partNumber=2), strip known outer viewer params only
    var outerViewerParamRe = /^(i|furl|viewerMode|readonly|hidecmb|simple|route_key|skin|lang|from|t|_w_[a-z0-9_]+)$/i;
    try {
      var parsedV = new URL(v, baseUrl || 'https://kt.jmu.edu.cn/');
      var hasSignature = Boolean(parsedV.searchParams.get('Signature') || parsedV.searchParams.get('X-Amz-Signature'));
      if (hasSignature) {
        var kept = [];
        parsedV.searchParams.forEach(function (val, key) {
          if (!outerViewerParamRe.test(key)) {
            kept.push([key, val]);
          }
        });
        if (kept.length > 0) {
          var rebuilt = new URL(parsedV.origin + parsedV.pathname);
          for (var ki = 0; ki < kept.length; ki++) {
            rebuilt.searchParams.append(kept[ki][0], kept[ki][1]);
          }
          return rebuilt.href;
        }
      }
    } catch (e) {
      // fall through to safeguard below
    }

    // Safeguard: when outer viewer URL holds unencoded OSS/AWS signature params separately
    try {
      var cu = new URL(raw, baseUrl || 'https://kt.jmu.edu.cn/');
      var sig = cu.searchParams.get('Signature');
      if (sig) {
        var baseV = v.indexOf('?') === -1 && v.indexOf('&') !== -1 ? v.slice(0, v.indexOf('&')) : v;
        var fu = new URL(baseV, baseUrl || 'https://kt.jmu.edu.cn/');
        var copyKeys = ['Expires', 'OSSAccessKeyId', 'AWSAccessKeyId', 'security-token', 'response-content-disposition'];
        for (var ci = 0; ci < copyKeys.length; ci++) {
          var ck = copyKeys[ci];
          var cv = cu.searchParams.get(ck);
          if (cv && !fu.searchParams.has(ck)) fu.searchParams.set(ck, cv);
        }
        if (!fu.searchParams.has('Signature')) fu.searchParams.set('Signature', sig);
        return fu.href;
      }
    } catch (e) {
      // keep v as-is
    }

    return v || null;
  }

  function toPublicOss(furl, baseUrl) {
    if (!furl) return '';
    try {
      var u = new URL(furl, baseUrl || 'https://kt.jmu.edu.cn/');
      u.hostname = u.hostname.replace(/-internal(?=\.)/i, '');
      if (u.protocol === 'http:') {
        u.protocol = 'https:';
      }
      return u.href;
    } catch (e) {
      return String(furl);
    }
  }

  function absoluteUrl(value, baseUrl) {
    if (!value) return null;
    var v = String(value).trim().replace(/^['"]|['"]$/g, '');
    v = decodeHtmlEntities(v).replace(/\\\//g, '/');
    if (!v || /^(data|blob|javascript|mailto|tel):/i.test(v)) return null;
    if (v.indexOf('//') === 0) v = 'https:' + v;
    try {
      var u = new URL(v, baseUrl || 'https://kt.jmu.edu.cn/');
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      return u.href;
    } catch (e) {
      return null;
    }
  }

  function directFileUrl(value, baseUrl) {
    if (!value) return null;
    var furl = extractFurl(value, baseUrl);
    if (furl) {
      var absFurl = absoluteUrl(furl, baseUrl);
      if (absFurl) {
        try {
          var fu = new URL(absFurl);
          if (
            STRONG_EXT_RE.test(fu.pathname) ||
            isOssHost(fu) ||
            isDownloadEndpoint(fu) ||
            hasOssSign(fu)
          ) {
            return toPublicOss(absFurl, baseUrl);
          }
        } catch (e) {
          // ignore
        }
      }
    }

    var abs = absoluteUrl(value, baseUrl);
    if (!abs) return null;
    try {
      var u = new URL(abs);
      // PluginApp preview pages must be fetched and parsed for embedded file URLs
      if (/\/PluginApp\//i.test(u.pathname)) return null;
      if (isDownloadEndpoint(u)) return toPublicOss(abs, baseUrl);
      if (STRONG_EXT_RE.test(u.pathname)) return toPublicOss(abs, baseUrl);
      if (isOssHost(u) && !/\.(html?|php|jsp|aspx)$/i.test(u.pathname)) {
        return toPublicOss(abs, baseUrl);
      }
      if (hasOssSign(u)) return toPublicOss(abs, baseUrl);
      if (WEAK_EXT_RE.test(u.pathname) && hasOssSign(u)) return toPublicOss(abs, baseUrl);
    } catch (e) {
      // ignore
    }
    return null;
  }

  function htmlToFileUrl(html, baseUrl) {
    var text = decodeHtmlEntities(html).replace(/\\\//g, '/');
    var fallback = null;
    var m;

    function acceptOrHold(cand) {
      if (!cand) return null;
      var missing = inspectMissingOssSign(cand);
      if (!missing || !missing.length) return cand;
      if (!fallback) fallback = cand;
      return null;
    }

    var mediaRe = /<(?:iframe|frame|source|video|audio)\b[^>]*\b(?:src|href)\s*=\s*["']([^"']+)["']/gi;
    while ((m = mediaRe.exec(text)) !== null) {
      var ok1 = acceptOrHold(directFileUrl(m[1], baseUrl));
      if (ok1) return ok1;
    }

    var linkRe = /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi;
    while ((m = linkRe.exec(text)) !== null) {
      var ok2 = acceptOrHold(directFileUrl(m[1], baseUrl));
      if (ok2) return ok2;
    }

    var urlRe = /(?:https?:)?\/\/[^\s"'<>\\]+/gi;
    while ((m = urlRe.exec(text)) !== null) {
      var cleaned = m[0].replace(/[),;]+$/, '');
      var ok3 = acceptOrHold(directFileUrl(cleaned, baseUrl));
      if (ok3) return ok3;
    }

    var ok4 = acceptOrHold(directFileUrl(extractFurl(text, baseUrl), baseUrl));
    return ok4 || fallback;
  }

  function extractNestedPreviewUrl(html, baseUrl) {
    var text = decodeHtmlEntities(html).replace(/\\\//g, '/');
    var frameRe = /<(?:iframe|frame)\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi;
    var m;
    while ((m = frameRe.exec(text)) !== null) {
      var abs = absoluteUrl(m[1], baseUrl);
      if (abs && /\/PluginApp\//i.test(abs)) {
        return abs;
      }
    }
    return null;
  }

  function inspectMissingOssSign(urlStr) {
    if (!urlStr) return null;
    try {
      var u = new URL(urlStr);
      var h = u.hostname.toLowerCase();
      var hasAwsKey = u.searchParams.has('AWSAccessKeyId');
      var hasAliKey = u.searchParams.has('OSSAccessKeyId');
      var hasExpOrSig = u.searchParams.has('Expires') || u.searchParams.has('Signature');

      // AWS S3 v2 signed storage (e.g. ktoss.jmu.edu.cn)
      if (hasAwsKey || (h === 'ktoss.jmu.edu.cn' && hasExpOrSig && !hasAliKey)) {
        var awsReq = ['AWSAccessKeyId', 'Expires', 'Signature'];
        var awsMissing = [];
        for (var a = 0; a < awsReq.length; a++) {
          if (!String(u.searchParams.get(awsReq[a]) || '').trim()) awsMissing.push(awsReq[a]);
        }
        return awsMissing.length ? awsMissing : null;
      }

      var isAliyunSignedHost =
        isHostInDomain(h, 'attachments.ketangpai.com') ||
        isHostInDomain(h, 'attachments.ketangpai.cn') ||
        isHostInDomain(h, 'aliyuncs.com');
      if (!isAliyunSignedHost && !hasAliKey) {
        return null;
      }
      var required = ['OSSAccessKeyId', 'Expires', 'Signature'];
      var missing = [];
      for (var i = 0; i < required.length; i++) {
        if (!String(u.searchParams.get(required[i]) || '').trim()) {
          missing.push(required[i]);
        }
      }
      return missing.length ? missing : null;
    } catch (e) {
      return null;
    }
  }

  function urlExt(url) {
    try {
      var m = new URL(url).pathname.match(/\.([a-z0-9]{2,5})$/i);
      return m ? m[1].toLowerCase() : '';
    } catch (e) {
      return '';
    }
  }

  function isHlsUrl(url) {
    return typeof url === 'string' && /\.m3u8(\?|$)/i.test(url);
  }

  function sanitizeResourceFilename(name, fallback) {
    var def = fallback || '课程资料';
    var raw = String(name || '').trim();
    if (!raw) return def;
    var cleaned = raw
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .replace(/\s+/g, ' ')
      .replace(/[. ]+$/g, '')
      .trim();
    if (!cleaned) return def;
    if (cleaned.length > 140) {
      var extMatch = cleaned.match(/(\.[a-z0-9]{1,8})$/i);
      if (extMatch && extMatch[1].length <= 9) {
        var ext = extMatch[1];
        cleaned = cleaned.slice(0, 140 - ext.length).trim() + ext;
      } else {
        cleaned = cleaned.slice(0, 140).trim();
      }
    }
    return cleaned || def;
  }

  function resolveDownloadFilename(name, url) {
    var safe = sanitizeResourceFilename(name, '');
    var ue = urlExt(url);

    if (!safe && url) {
      try {
        var seg = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || '');
        safe = sanitizeResourceFilename(seg, '课程资料');
      } catch (e) {
        safe = '课程资料';
      }
    }
    if (!safe) safe = '课程资料';

    if (!ue) return safe;

    var m = safe.match(/\.([a-z0-9]{1,6})$/i);
    var ne = m ? m[1].toLowerCase() : '';

    // Transcoded videos (e.g. .wmv/.avi -> .mp4): align extension to actual media
    if (VIDEO_EXT_SET[ue]) {
      if (!ne) return safe + '.' + ue;
      if (VIDEO_EXT_SET[ne] && ne !== ue) {
        return safe.replace(/\.[^.]+$/, '.' + ue);
      }
      return safe;
    }

    // Append missing known extension when item title omitted it
    if (!ne && APPENDABLE_EXT_SET[ue]) {
      return safe + '.' + ue;
    }

    return safe;
  }

  function getFileExtBadge(name, isFolder) {
    if (isFolder) return { cls: 'folder', label: 'DIR' };
    var clean = String(name || '').trim();
    var parts = clean.split('.');
    var e = parts.length > 1 ? parts.pop().toLowerCase() : '';
    if (e === 'ppt' || e === 'pptx' || e === 'pps' || e === 'ppsx' || e === 'pptm') {
      return { cls: 'ppt', label: 'PPT' };
    }
    if (e === 'pdf') return { cls: 'pdf', label: 'PDF' };
    if (e === 'doc' || e === 'docx' || e === 'docm') return { cls: 'doc', label: 'DOC' };
    if (e === 'xls' || e === 'xlsx' || e === 'xlsm' || e === 'csv') return { cls: 'xls', label: 'XLS' };
    if (e === 'zip' || e === 'rar' || e === '7z' || e === 'tar' || e === 'gz') return { cls: 'zip', label: 'ZIP' };
    if (VIDEO_EXT_SET[e] || e === 'm3u8') return { cls: 'video', label: 'MP4' };
    if (e === 'mp3' || e === 'm4a' || e === 'wav' || e === 'aac') return { cls: 'audio', label: 'AUD' };
    if (e === 'png' || e === 'jpg' || e === 'jpeg' || e === 'gif' || e === 'webp') return { cls: 'img', label: 'IMG' };
    return { cls: 'other', label: (e || 'FILE').toUpperCase().slice(0, 4) };
  }

  function parsePageParams(href) {
    var target = typeof href === 'string' ? href : '';
    var hash = '';
    var search = '';
    var hashIdx = target.indexOf('#');
    if (hashIdx !== -1) {
      hash = target.slice(hashIdx);
    }
    try {
      var u = new URL(target);
      search = u.search ? u.search.slice(1) : '';
      if (!hash && u.hash) hash = u.hash;
    } catch (e) {
      // fallback for relative strings
    }

    var hashRoute = hash.split('?')[0].toLowerCase();
    var hashQuery = hash.indexOf('?') !== -1 ? hash.slice(hash.indexOf('?') + 1) : '';
    var params = new URLSearchParams(hashQuery || search);

    return {
      route: hashRoute,
      params: params,
      courseid: params.get('courseid') || params.get('courseId') || '',
      courserole: params.get('courserole') || '0',
      id: params.get('id') || '',
      type: params.get('type') || '2',
      submodulename: params.get('submodulename') || ''
    };
  }

  function getResourcePageMode(href) {
    var info = parsePageParams(href);
    var r = info.route || '';
    // Never activate on login, PPT viewer, or test detail page
    if (/\/(login|homepage|coursewarestudy|class_studenttestdetail)\b/i.test(r)) {
      return 'none';
    }
    if (!info.courseid) return 'none';
    if (r.indexOf('resource_detail') !== -1 || (info.id && r.indexOf('classdetail') === -1)) {
      return 'resource';
    }
    if (r.indexOf('classdetail') !== -1 || info.courseid) {
      return 'course';
    }
    return 'none';
  }

  function isFolderItem(item) {
    if (!item || typeof item !== 'object' || !item.id) return false;
    if (String(item.item_type) === '3') return true;
    return (
      !item.attachment &&
      !item.title &&
      !item.playurl &&
      !item.downloadurl &&
      !item.rurl &&
      !item.url &&
      Boolean(item.name) &&
      String(item.contenttype) === '0' &&
      String(item.contentid) === '0'
    );
  }

  function folderJobFromItem(item) {
    var name = String(item.name || item.title || '未命名文件夹').trim();
    return {
      kind: 'folder',
      title: name,
      name: name,
      size: '',
      folderid: String(item.id),
      resource: String(item.id),
      oss: null,
      error: null
    };
  }

  function normalizeAttachmentArray(rawAtt) {
    if (!rawAtt) return [];
    if (Array.isArray(rawAtt)) return rawAtt.filter(Boolean);
    if (typeof rawAtt === 'object') return [rawAtt];
    return [];
  }

  function formatBytesIfNumeric(sizeVal) {
    if (sizeVal === undefined || sizeVal === null || sizeVal === '') return '';
    if (typeof sizeVal === 'string' && /[a-zA-Z]/.test(sizeVal)) {
      return sizeVal.trim();
    }
    var n = Number(sizeVal);
    if (!isFinite(n) || n <= 0) return '';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1073741824) return (n / 1048576).toFixed(2) + ' MB';
    return (n / 1073741824).toFixed(2) + ' GB';
  }

  function fileJobsFromItem(item) {
    if (!item || typeof item !== 'object') return [];
    var title = String(item.title || item.name || '').trim();
    var atts = normalizeAttachmentArray(item.attachment || item.attachments || item.files);
    var itemPlay = item.playurl || item.videourl || item.video_url || null;
    var itemDl = item.downloadurl || item.downurl || item.fileurl || item.url || null;
    var itemRurl = item.rurl || item.pluginUrl || item.preview_url || item.previewUrl || null;
    var itemRestricted =
      String(item.isdownload) === '0' ||
      String(item.is_download) === '0' ||
      String(item.candownload) === '0' ||
      String(item.allow_download) === '0';

    if (!atts.length) {
      if (!(itemPlay || itemDl || itemRurl)) return [];
      return [
        {
          kind: 'file',
          title: title,
          name: String(item.name || title || '未命名文件').trim(),
          size: formatBytesIfNumeric(item.size),
          rurl: itemRurl,
          playurl: itemPlay,
          downloadurl: itemDl,
          oss: null,
          isAttachment: false,
          restrictedDownload: itemRestricted,
          resource: item.id != null ? String(item.id) : '',
          fileid: item.fileid != null ? String(item.fileid) : null,
          hls: false,
          missing: null,
          error: null
        }
      ];
    }

    var jobs = [];
    for (var i = 0; i < atts.length; i++) {
      var att = atts[i];
      if (!att || typeof att !== 'object') continue;
      var attPlay = att.playurl || att.videourl || att.video_url || itemPlay;
      var attDl = att.downloadurl || att.downurl || att.fileurl || att.url || itemDl;
      var attRurl = att.rurl || att.pluginUrl || att.preview_url || att.previewUrl || itemRurl;
      if (!(attPlay || attDl || attRurl)) continue;

      var attRestricted =
        itemRestricted ||
        String(att.isdownload) === '0' ||
        String(att.is_download) === '0' ||
        String(att.candownload) === '0';

      jobs.push({
        kind: 'file',
        title: title,
        name: String(att.name || att.filename || title || '未命名文件').trim(),
        size: formatBytesIfNumeric(att.size || att.filesize),
        rurl: attRurl,
        playurl: attPlay,
        downloadurl: attDl,
        oss: null,
        isAttachment: false,
        restrictedDownload: attRestricted,
        resource: item.id != null ? String(item.id) : '',
        fileid: att.fileid != null ? String(att.fileid) : (att.id != null ? String(att.id) : null),
        hls: false,
        missing: null,
        error: null
      });
    }
    return jobs;
  }

  function extractJobsFromItems(items) {
    if (!Array.isArray(items)) return [];
    var jobs = [];
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item || typeof item !== 'object') continue;
      if (isFolderItem(item)) {
        jobs.push(folderJobFromItem(item));
      } else {
        var fileJobs = fileJobsFromItem(item);
        for (var j = 0; j < fileJobs.length; j++) {
          jobs.push(fileJobs[j]);
        }
      }
    }
    return jobs;
  }

  function getPreviewUrl(job, baseUrl) {
    if (!job || job.kind === 'folder') return '';
    var raw = job.rurl || job.pluginUrl || job.playurl || job.oss || '';
    if (!raw) return '';
    return absoluteUrl(raw, baseUrl || 'https://kt.jmu.edu.cn/') || '';
  }

  function getCandidateSourceUrls(job) {
    if (!job || job.kind === 'folder') return [];
    // Official /File/download/ endpoints (e.g. ktopenapi.jmu.edu.cn, downloadv5.ketangpai.com)
    // stream original files with Content-Disposition directly; prioritize them ahead of viewers.
    var rawList = isDownloadEndpoint(job.downloadurl)
      ? [job.downloadurl, job.playurl, job.rurl]
      : [job.playurl, job.downloadurl, job.rurl];
    var seen = Object.create(null);
    var out = [];
    for (var i = 0; i < rawList.length; i++) {
      var u = rawList[i];
      if (typeof u !== 'string') continue;
      var trimmed = u.trim();
      if (!trimmed || seen[trimmed]) continue;
      seen[trimmed] = true;
      out.push(trimmed);
    }
    return out;
  }

  function finalizeResolvedJob(job, resolvedUrl, opts) {
    var options = opts || {};
    if (!resolvedUrl) {
      job.oss = null;
      job.hls = false;
      job.missing = null;
      job.error = options.error || '无法提取直链';
      return job;
    }

    var oss = toPublicOss(resolvedUrl);
    job.oss = oss;
    job.name = resolveDownloadFilename(job.name, oss);
    job.hls = isHlsUrl(oss);
    job.isAttachment = Boolean(
      options.isAttachment || isDownloadEndpoint(oss) || hasAttachmentDispositionParam(oss)
    );
    job.missing = inspectMissingOssSign(oss);
    job.error = null;
    return job;
  }

  function buildResourceHistoryKey(job) {
    if (!job || job.kind === 'folder') return '';
    if (job.fileid) return 'res:f:' + job.fileid;
    if (job.resource && job.name) return 'res:r:' + job.resource + ':' + job.name;
    if (job.name) return 'res:n:' + job.name;
    return '';
  }

  function dedupeFileJobs(list) {
    var out = [];
    var seen = Object.create(null);
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r || r.kind === 'folder') continue;
      var key = r.oss || r.fileid || ((r.resource || '') + ':' + (r.name || ''));
      if (!key || seen[key]) continue;
      seen[key] = true;
      out.push(r);
    }
    return out;
  }

  var api = {
    decodeHtmlEntities: decodeHtmlEntities,
    isHostInDomain: isHostInDomain,
    isClassroomHost: isClassroomHost,
    isPlatformResourceHost: isPlatformResourceHost,
    isAllowedResourceHost: isAllowedResourceHost,
    isOssHost: isOssHost,
    isDownloadEndpoint: isDownloadEndpoint,
    hasAttachmentDispositionParam: hasAttachmentDispositionParam,
    hasOssSign: hasOssSign,
    extractFurl: extractFurl,
    toPublicOss: toPublicOss,
    absoluteUrl: absoluteUrl,
    directFileUrl: directFileUrl,
    htmlToFileUrl: htmlToFileUrl,
    extractNestedPreviewUrl: extractNestedPreviewUrl,
    inspectMissingOssSign: inspectMissingOssSign,
    urlExt: urlExt,
    isHlsUrl: isHlsUrl,
    sanitizeResourceFilename: sanitizeResourceFilename,
    resolveDownloadFilename: resolveDownloadFilename,
    getFileExtBadge: getFileExtBadge,
    parsePageParams: parsePageParams,
    getResourcePageMode: getResourcePageMode,
    isFolderItem: isFolderItem,
    folderJobFromItem: folderJobFromItem,
    fileJobsFromItem: fileJobsFromItem,
    extractJobsFromItems: extractJobsFromItems,
    getPreviewUrl: getPreviewUrl,
    getCandidateSourceUrls: getCandidateSourceUrls,
    finalizeResolvedJob: finalizeResolvedJob,
    buildResourceHistoryKey: buildResourceHistoryKey,
    dedupeFileJobs: dedupeFileJobs
  };

  root.SlideSaverResource = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
