(function (root) {
  'use strict';

  var IMAGE_URL_FIELDS = [
    'src',
    'url',
    'img',
    'imgUrl',
    'imgurl',
    'pic',
    'picUrl',
    'fileUrl',
    'file_url',
    'ossUrl',
    'image',
    'imageUrl'
  ];

  var ALLOWED_IMAGE_HOST_SUFFIXES = [
    '.jmu.edu.cn',
    '.ketangpai.com',
    '.ketangpai.cn',
    '.aliyuncs.com',
    '.myqcloud.com'
  ];

  function normalizeImageUrl(rawUrl, pageProtocol) {
    if (typeof rawUrl !== 'string') return null;
    var trimmed = rawUrl.trim();
    if (!trimmed) return null;

    var protocol = pageProtocol === 'http:' ? 'http:' : 'https:';
    if (trimmed.indexOf('//') === 0) {
      trimmed = protocol + trimmed;
    }

    try {
      var parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return null;
      }
      return parsed.href;
    } catch (e) {
      return null;
    }
  }

  function isAllowedImageHost(urlString) {
    try {
      var parsed = new URL(urlString);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return false;
      }
      var host = parsed.hostname.toLowerCase();
      for (var i = 0; i < ALLOWED_IMAGE_HOST_SUFFIXES.length; i++) {
        var suffix = ALLOWED_IMAGE_HOST_SUFFIXES[i];
        var bare = suffix.slice(1);
        if (host === bare || host.endsWith(suffix)) {
          return true;
        }
      }
      return false;
    } catch (e) {
      return false;
    }
  }

  function stripQueryAndHash(urlString) {
    if (typeof urlString !== 'string') return '';
    try {
      var u = new URL(urlString);
      return u.origin + u.pathname;
    } catch (e) {
      return urlString.split('?')[0].split('#')[0];
    }
  }

  function toList(candidate) {
    if (!candidate) return null;
    if (Array.isArray(candidate)) return candidate;
    if (typeof candidate === 'object') {
      var keys = Object.keys(candidate);
      if (keys.length === 0) return null;
      var numericKeys = keys.filter(function (k) {
        return /^\d+$/.test(k);
      });
      if (numericKeys.length > 0 && numericKeys.length === keys.length) {
        numericKeys.sort(function (a, b) {
          return Number(a) - Number(b);
        });
        return numericKeys.map(function (k) {
          return candidate[k];
        });
      }
    }
    return null;
  }

  function findCandidateArray(payload) {
    if (!payload || typeof payload !== 'object') return [];

    var paths = [
      payload.data && payload.data.data,
      payload.data && payload.data.list,
      payload.data && payload.data.lists,
      payload.data && payload.data.items,
      payload.data && payload.data.pages,
      payload.data,
      payload.list,
      payload.lists,
      payload.items
    ];

    for (var i = 0; i < paths.length; i++) {
      var list = toList(paths[i]);
      if (list && list.length > 0) {
        return list;
      }
    }
    return [];
  }

  function extractItemUrl(item) {
    if (typeof item === 'string') return item;
    if (!item || typeof item !== 'object') return null;

    for (var i = 0; i < IMAGE_URL_FIELDS.length; i++) {
      var val = item[IMAGE_URL_FIELDS[i]];
      if (typeof val === 'string' && val.trim()) {
        return val;
      }
    }
    return null;
  }

  function extractSlidesFromPayload(payload, pageProtocol) {
    var rawList = findCandidateArray(payload);
    var slides = [];
    var seen = Object.create(null);
    var skippedCount = 0;

    for (var i = 0; i < rawList.length; i++) {
      var item = rawList[i];
      var rawUrl = extractItemUrl(item);
      var url = normalizeImageUrl(rawUrl, pageProtocol);
      if (!url) {
        skippedCount++;
        continue;
      }
      if (seen[url]) {
        continue;
      }
      seen[url] = true;

      var titleHint = '';
      if (item && typeof item === 'object') {
        if (item.task && typeof item.task.title === 'string' && item.task.title.trim()) {
          titleHint = item.task.title.trim();
        } else if (typeof item.title === 'string' && item.title.trim()) {
          titleHint = item.title.trim();
        }
      }

      slides.push({
        index: slides.length + 1,
        url: url,
        titleHint: titleHint
      });
    }

    return {
      slides: slides,
      totalRawItems: rawList.length,
      skippedCount: skippedCount
    };
  }

  function extractFilenameFromUrl(href) {
    if (typeof href !== 'string' || !href) return '';
    try {
      var searchParts = [];
      var hashIndex = href.indexOf('#');
      if (hashIndex !== -1) {
        var hashPart = href.slice(hashIndex + 1);
        var hashQueryIndex = hashPart.indexOf('?');
        if (hashQueryIndex !== -1) {
          searchParts.push(hashPart.slice(hashQueryIndex + 1));
        }
      }
      var parsed = new URL(href);
      if (parsed.search) {
        searchParts.push(parsed.search.slice(1));
      }

      for (var i = 0; i < searchParts.length; i++) {
        var params = new URLSearchParams(searchParts[i]);
        var filename = params.get('filename') || params.get('title') || params.get('name');
        if (filename && filename.trim()) {
          return filename.trim();
        }
      }
    } catch (e) {
      return '';
    }
    return '';
  }

  function extractTitle(options) {
    var opts = options || {};
    var fallback = opts.fallback || '课堂派PPT';

    var fromUrl = extractFilenameFromUrl(opts.pageUrl);
    if (fromUrl) return fromUrl;

    if (typeof opts.domTitle === 'string' && opts.domTitle.trim()) {
      return opts.domTitle.trim();
    }

    if (Array.isArray(opts.slides)) {
      for (var i = 0; i < opts.slides.length; i++) {
        if (opts.slides[i] && opts.slides[i].titleHint) {
          return opts.slides[i].titleHint;
        }
      }
    }

    var payload = opts.payload;
    if (payload && typeof payload === 'object') {
      var payloadTitle =
        (payload.data && typeof payload.data.title === 'string' && payload.data.title.trim()) ||
        (payload.data && typeof payload.data.filename === 'string' && payload.data.filename.trim()) ||
        (typeof payload.title === 'string' && payload.title.trim()) ||
        '';
      if (payloadTitle) return payloadTitle;
    }

    return fallback;
  }

  function sanitizeFilename(title, fallback) {
    var defaultName = fallback || '课堂派PPT';
    if (typeof title !== 'string') return defaultName;

    var cleaned = title
      .trim()
      .replace(/\.(pptx?|pdf)$/i, '')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .replace(/\s+/g, ' ')
      .replace(/[. ]+$/g, '')
      .trim();

    if (!cleaned) return defaultName;
    if (cleaned.length > 120) {
      cleaned = cleaned.slice(0, 120).trim();
    }
    return cleaned || defaultName;
  }

  function inferImageMimeType(contentType, urlString) {
    if (typeof contentType === 'string') {
      var normalized = contentType.split(';')[0].trim().toLowerCase();
      if (normalized.indexOf('image/') === 0) {
        return normalized;
      }
    }

    var cleanUrl = stripQueryAndHash(urlString).toLowerCase();
    if (cleanUrl.endsWith('.jpg') || cleanUrl.endsWith('.jpeg')) return 'image/jpeg';
    if (cleanUrl.endsWith('.webp')) return 'image/webp';
    if (cleanUrl.endsWith('.gif')) return 'image/gif';
    if (cleanUrl.endsWith('.bmp')) return 'image/bmp';
    return 'image/png';
  }

  function arrayBufferToBase64(buffer) {
    var bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    var chunkSize = 0x8000;
    var parts = [];
    for (var i = 0; i < bytes.length; i += chunkSize) {
      var sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
      parts.push(String.fromCharCode.apply(null, sub));
    }
    var binary = parts.join('');
    if (typeof btoa === 'function') {
      return btoa(binary);
    }
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(bytes).toString('base64');
    }
    throw new Error('Base64 encoder unavailable');
  }

  var api = {
    normalizeImageUrl: normalizeImageUrl,
    isAllowedImageHost: isAllowedImageHost,
    stripQueryAndHash: stripQueryAndHash,
    extractSlidesFromPayload: extractSlidesFromPayload,
    extractFilenameFromUrl: extractFilenameFromUrl,
    extractTitle: extractTitle,
    sanitizeFilename: sanitizeFilename,
    inferImageMimeType: inferImageMimeType,
    arrayBufferToBase64: arrayBufferToBase64
  };

  root.JmuPptParser = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
