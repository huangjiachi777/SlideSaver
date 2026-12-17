'use strict';

function parseHttpsUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function isHostInDomain(host, domain) {
  return host === domain || host.endsWith('.' + domain);
}

function isClassroomHost(host) {
  return host === 'kt.jmu.edu.cn' || isHostInDomain(host, 'ketangpai.com');
}

function isPlatformImageHost(host) {
  return host === 'ktoss.jmu.edu.cn' || isClassroomHost(host);
}

function isAllowedImageHost(host) {
  return isPlatformImageHost(host)
    || isHostInDomain(host, 'aliyuncs.com')
    || isHostInDomain(host, 'myqcloud.com');
}

function inferImageMimeType(contentType, urlString) {
  if (typeof contentType === 'string') {
    const clean = contentType.split(';')[0].trim().toLowerCase();
    if (clean.startsWith('image/')) {
      return clean;
    }
  }
  const lowerPath = urlString.split('?')[0].toLowerCase();
  if (lowerPath.endsWith('.jpg') || lowerPath.endsWith('.jpeg')) return 'image/jpeg';
  if (lowerPath.endsWith('.webp')) return 'image/webp';
  if (lowerPath.endsWith('.gif')) return 'image/gif';
  if (lowerPath.endsWith('.bmp')) return 'image/bmp';
  return 'image/png';
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  const parts = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    parts.push(String.fromCharCode.apply(null, slice));
  }
  return btoa(parts.join(''));
}

async function fetchImageAsDataUrl(urlString) {
  const url = parseHttpsUrl(urlString);
  if (!url || !isAllowedImageHost(url.hostname)) {
    return { ok: false, status: 0, error: '图片地址不在扩展的 HTTPS 访问范围内' };
  }

  let response = await fetch(url.href, {
    method: 'GET',
    credentials: 'omit',
    cache: 'force-cache'
  });

  if ((response.status === 401 || response.status === 403) && !response.redirected && isPlatformImageHost(url.hostname)) {
    response = await fetch(url.href, {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      redirect: 'error'
    });
  }

  const responseUrl = parseHttpsUrl(response.url);
  if (!responseUrl || !isAllowedImageHost(responseUrl.hostname)) {
    return { ok: false, status: 0, error: '图片响应地址不在扩展的 HTTPS 访问范围内' };
  }

  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      error:
        response.status === 403
          ? '图片链接签名可能已过期（HTTP 403），请刷新课件页后重试'
          : `图片请求失败（HTTP ${response.status}）`
    };
  }

  const buffer = await response.arrayBuffer();
  if (!buffer || buffer.byteLength === 0) {
    return {
      ok: false,
      status: response.status,
      error: '返回了空图片数据'
    };
  }

  const mimeType = inferImageMimeType(response.headers.get('content-type'), responseUrl.href);
  const base64 = arrayBufferToBase64(buffer);

  return {
    ok: true,
    status: response.status,
    mimeType,
    byteLength: buffer.byteLength,
    dataUrl: `data:${mimeType};base64,${base64}`
  };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;

  if (message.action === 'PING') {
    sendResponse({ ok: true });
    return false;
  }

  if (message.action === 'FETCH_IMAGE') {
    const source = parseHttpsUrl(sender.url);
    if (sender.id !== chrome.runtime.id || !sender.tab || sender.frameId !== 0 || !source || !isClassroomHost(source.hostname)) {
      sendResponse({ ok: false, status: 0, error: '图片请求必须来自受支持的课件页面' });
      return false;
    }
    fetchImageAsDataUrl(message.url)
      .then((result) => sendResponse(result))
      .catch(() => {
        sendResponse({
          ok: false,
          status: 0,
          error: '图片网络请求异常'
        });
      });
    return true;
  }

  return false;
});
