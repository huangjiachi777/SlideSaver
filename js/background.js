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

function isKetangpaiHost(host) {
  return isHostInDomain(host, 'ketangpai.com') || isHostInDomain(host, 'ketangpai.cn');
}

function isClassroomHost(host) {
  return host === 'kt.jmu.edu.cn' || isKetangpaiHost(host);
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

const MAX_PREVIEW_HTML_BYTES = 512 * 1024;
const MAX_RESOURCE_FILE_BYTES = 35 * 1024 * 1024;

async function cancelBodyQuietly(response) {
  try {
    if (response && response.body && typeof response.body.cancel === 'function') {
      await response.body.cancel();
    }
  } catch {
    // ignore
  }
}

async function readStreamLimited(response, maxBytes, keepPartial) {
  if (!response || !response.body || typeof response.body.getReader !== 'function') {
    const buf = await response.arrayBuffer();
    if (buf.byteLength > maxBytes) {
      if (keepPartial) {
        return { exceeded: true, bytes: new Uint8Array(buf, 0, maxBytes), byteLength: maxBytes };
      }
      return { exceeded: true, bytes: null, byteLength: buf.byteLength };
    }
    return { exceeded: false, bytes: new Uint8Array(buf), byteLength: buf.byteLength };
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  let exceeded = false;

  try {
    while (true) {
      const step = await reader.read();
      if (step.done) break;
      const chunk = step.value;
      if (!chunk || !chunk.byteLength) continue;
      if (total + chunk.byteLength > maxBytes) {
        exceeded = true;
        if (keepPartial && total < maxBytes) {
          chunks.push(chunk.subarray(0, maxBytes - total));
          total = maxBytes;
        }
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
        if (!keepPartial) {
          return { exceeded: true, bytes: null, byteLength: total + chunk.byteLength };
        }
        break;
      }
      total += chunk.byteLength;
      chunks.push(chunk);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    merged.set(chunks[i], offset);
    offset += chunks[i].byteLength;
  }
  return { exceeded, bytes: merged, byteLength: total };
}

function isSamePlatformFamily(senderHost, targetHost) {
  const s = String(senderHost || '').toLowerCase();
  const t = String(targetHost || '').toLowerCase();
  if (s === 'kt.jmu.edu.cn') {
    return t === 'kt.jmu.edu.cn' || t === 'ktoss.jmu.edu.cn';
  }
  if (isKetangpaiHost(s)) {
    return isKetangpaiHost(t);
  }
  return false;
}

function isAuthorizedPreviewCredTarget(senderOrigin, senderHost, targetUrl) {
  if (!targetUrl) return false;
  if (senderOrigin && targetUrl.origin === senderOrigin) return true;
  const s = String(senderHost || '').toLowerCase();
  const t = String(targetUrl.hostname || '').toLowerCase();
  // Ketangpai PluginApp previews live on document/openapiv5/www.ketangpai.{com,cn} (never attach creds to OSS attachment hosts)
  if (isKetangpaiHost(s) && isKetangpaiHost(t)) {
    return !isHostInDomain(t, 'attachments.ketangpai.com') && !isHostInDomain(t, 'attachments.ketangpai.cn');
  }
  return false;
}

async function resolveResourcePreview(urlString, senderOrigin, senderHost) {
  const url = parseHttpsUrl(urlString);
  if (!url || !isAllowedImageHost(url.hostname)) {
    return { ok: false, status: 0, error: '预览地址不在扩展的 HTTPS 访问范围内' };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 15000) : null;

  try {
    const useCreds = isPlatformImageHost(url.hostname) && isAuthorizedPreviewCredTarget(senderOrigin, senderHost, url);
    let response = await fetch(url.href, {
      method: 'GET',
      credentials: useCreds ? 'include' : 'omit',
      redirect: useCreds ? 'manual' : 'follow',
      cache: 'no-store',
      signal: controller ? controller.signal : undefined
    });

    // Never allow a credentialed preview fetch to silently follow cross-origin redirects
    if (useCreds && response.status >= 300 && response.status < 400) {
      const locationHdr = response.headers.get('location') || '';
      await cancelBodyQuietly(response);
      if (!locationHdr) {
        return { ok: false, status: response.status, error: '预览页重定向缺少目标地址' };
      }
      let nextUrl = null;
      try {
        nextUrl = new URL(locationHdr, url.href);
      } catch {
        nextUrl = null;
      }
      const nextParsed = nextUrl ? parseHttpsUrl(nextUrl.href) : null;
      if (!nextParsed) {
        return { ok: false, status: response.status, error: '预览重定向地址不受支持' };
      }
      if (!isAllowedImageHost(nextParsed.hostname)) {
        if (/(?:^|[?&])furl=/i.test(nextParsed.search || nextParsed.href)) {
          return {
            ok: true,
            status: response.status,
            kind: 'redirect_url',
            finalUrl: nextParsed.href,
            isAttachment: false
          };
        }
        return { ok: false, status: response.status, error: '预览重定向地址不在扩展访问范围内' };
      }
      const sameOriginHop = nextParsed.origin === url.origin;
      response = await fetch(nextParsed.href, {
        method: 'GET',
        credentials: sameOriginHop ? 'include' : 'omit',
        redirect: sameOriginHop ? 'error' : 'follow',
        cache: 'no-store',
        signal: controller ? controller.signal : undefined
      });
    } else if (useCreds && response.type === 'opaqueredirect') {
      await cancelBodyQuietly(response);
      return { ok: false, status: 0, error: '预览页发生了受限重定向' };
    }

    const finalHref = response.url || url.href;
    const finalParsed = parseHttpsUrl(finalHref);
    const inAllowlist = Boolean(finalParsed && isAllowedImageHost(finalParsed.hostname));

    // If redirected to an external HTTPS viewer URL carrying furl=, return URL only without reading body
    if (!inAllowlist) {
      await cancelBodyQuietly(response);
      if (finalParsed && /(?:^|[?&])furl=/i.test(finalParsed.search || finalHref)) {
        return {
          ok: true,
          status: response.status,
          kind: 'redirect_url',
          finalUrl: finalHref,
          isAttachment: false
        };
      }
      return {
        ok: false,
        status: response.status,
        error: '预览重定向地址不在扩展访问范围内'
      };
    }

    if (!response.ok) {
      await cancelBodyQuietly(response);
      return {
        ok: false,
        status: response.status,
        error: response.status === 403 ? '预览权限受限或链接已过期（HTTP 403）' : `预览页请求失败（HTTP ${response.status}）`
      };
    }

    const disp = response.headers.get('content-disposition') || '';
    const ct = (response.headers.get('content-type') || '').toLowerCase();
    const isAttachment = /attachment/i.test(disp);
    const isNonHtml = Boolean(ct && !/(text\/html|application\/xhtml|application\/json|javascript|text\/plain)/i.test(ct));

    if (isAttachment || isNonHtml) {
      await cancelBodyQuietly(response);
      return {
        ok: true,
        status: response.status,
        kind: 'binary',
        finalUrl: finalHref,
        isAttachment,
        contentType: ct
      };
    }

    const bodyRead = await readStreamLimited(response, MAX_PREVIEW_HTML_BYTES, true);
    const html = bodyRead.bytes ? new TextDecoder('utf-8').decode(bodyRead.bytes) : '';
    return {
      ok: true,
      status: response.status,
      kind: 'html',
      finalUrl: finalHref,
      isAttachment: false,
      html
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchResourceFile(urlString, senderHost) {
  const url = parseHttpsUrl(urlString);
  if (!url || !isAllowedImageHost(url.hostname)) {
    return { ok: false, status: 0, error: '文件地址不在扩展的 HTTPS 访问范围内' };
  }

  let response = await fetch(url.href, {
    method: 'GET',
    credentials: 'omit',
    cache: 'no-store'
  });

  if (
    (response.status === 401 || response.status === 403) &&
    !response.redirected &&
    isPlatformImageHost(url.hostname) &&
    isSamePlatformFamily(senderHost, url.hostname)
  ) {
    await cancelBodyQuietly(response);
    response = await fetch(url.href, {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      redirect: 'error'
    });
  }

  const responseUrl = parseHttpsUrl(response.url);
  if (!responseUrl || !isAllowedImageHost(responseUrl.hostname)) {
    await cancelBodyQuietly(response);
    return { ok: false, status: 0, error: '文件响应地址不在扩展的 HTTPS 访问范围内' };
  }

  if (!response.ok) {
    await cancelBodyQuietly(response);
    return {
      ok: false,
      status: response.status,
      error:
        response.status === 403
          ? '文件直链签名可能已过期（HTTP 403），请点击「重新提取」后再试'
          : `文件下载失败（HTTP ${response.status}）`
    };
  }

  const clHeader = response.headers.get('content-length');
  const expectedBytes = clHeader ? Number(clHeader) : 0;
  if (isFinite(expectedBytes) && expectedBytes > MAX_RESOURCE_FILE_BYTES) {
    await cancelBodyQuietly(response);
    return {
      ok: false,
      status: response.status,
      tooLarge: true,
      byteLength: expectedBytes,
      error: '文件较大，将交由浏览器直接保存'
    };
  }

  const bodyRead = await readStreamLimited(response, MAX_RESOURCE_FILE_BYTES);
  if (bodyRead.exceeded) {
    return {
      ok: false,
      status: response.status,
      tooLarge: true,
      byteLength: bodyRead.byteLength,
      error: '文件较大，将交由浏览器直接保存'
    };
  }

  if (!bodyRead.bytes || bodyRead.byteLength === 0) {
    return {
      ok: false,
      status: response.status,
      error: '返回了空文件数据'
    };
  }

  const mimeType = (response.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim();
  const base64 = arrayBufferToBase64(bodyRead.bytes.buffer);
  return {
    ok: true,
    status: response.status,
    mimeType,
    byteLength: bodyRead.byteLength,
    base64
  };
}

function isAuthorizedClassroomSender(sender) {
  const source = parseHttpsUrl(sender && sender.url);
  return Boolean(
    sender &&
    sender.id === chrome.runtime.id &&
    sender.tab &&
    sender.frameId === 0 &&
    source &&
    isClassroomHost(source.hostname)
  );
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;

  if (message.action === 'PING') {
    sendResponse({ ok: true });
    return false;
  }

  if (message.action === 'FETCH_IMAGE') {
    if (!isAuthorizedClassroomSender(sender)) {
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

  if (message.action === 'RESOLVE_RESOURCE_PREVIEW') {
    if (!isAuthorizedClassroomSender(sender)) {
      sendResponse({ ok: false, status: 0, error: '预览解析请求必须来自受支持的教学平台页面' });
      return false;
    }
    const senderUrl = parseHttpsUrl(sender.url);
    resolveResourcePreview(message.url, senderUrl ? senderUrl.origin : '', senderUrl ? senderUrl.hostname : '')
      .then((result) => sendResponse(result))
      .catch(() => {
        sendResponse({ ok: false, status: 0, error: '预览页网络请求异常' });
      });
    return true;
  }

  if (message.action === 'FETCH_RESOURCE_FILE') {
    if (!isAuthorizedClassroomSender(sender)) {
      sendResponse({ ok: false, status: 0, error: '文件下载请求必须来自受支持的教学平台页面' });
      return false;
    }
    const senderUrl = parseHttpsUrl(sender.url);
    fetchResourceFile(message.url, senderUrl ? senderUrl.hostname : '')
      .then((result) => sendResponse(result))
      .catch(() => {
        sendResponse({ ok: false, status: 0, error: '文件网络请求异常' });
      });
    return true;
  }

  return false;
});
