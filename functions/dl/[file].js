const ALLOWED_FILE_RE = /^SlideSaver-v\d+\.\d+\.\d+\.zip$/;
let schemaReady = false;

function getChinaDay(date) {
  return new Date(date.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function shouldCountDownload(request, status, rangeHeader) {
  if (request.method !== 'GET') return false;
  if (status !== 200 && status !== 206) return false;

  const purpose = (
    request.headers.get('sec-purpose') ||
    request.headers.get('purpose') ||
    ''
  ).toLowerCase();
  if (purpose.includes('prefetch') || purpose.includes('prerender')) {
    return false;
  }

  // Avoid double-counting continuation chunks from multi-connection download managers.
  if (rangeHeader && !/^bytes=0-/i.test(rangeHeader.trim())) {
    return false;
  }

  return true;
}

async function ensureSchema(db) {
  await db.batch([
    db.prepare(
      'CREATE TABLE IF NOT EXISTS download_counts (file TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL)'
    ),
    db.prepare(
      'CREATE TABLE IF NOT EXISTS download_daily (day TEXT NOT NULL, file TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, file))'
    ),
  ]);
}

async function recordDownload(db, file) {
  const now = new Date();
  const nowIso = now.toISOString();
  const day = getChinaDay(now);

  try {
    if (!schemaReady) {
      await ensureSchema(db);
      schemaReady = true;
    }

    await db.batch([
      db
        .prepare(
          'INSERT INTO download_counts (file, count, updated_at) VALUES (?1, 1, ?2) ON CONFLICT(file) DO UPDATE SET count = count + 1, updated_at = excluded.updated_at'
        )
        .bind(file, nowIso),
      db
        .prepare(
          'INSERT INTO download_daily (day, file, count) VALUES (?1, ?2, 1) ON CONFLICT(day, file) DO UPDATE SET count = count + 1'
        )
        .bind(day, file),
    ]);
  } catch (err) {
    schemaReady = false;
    console.error('SlideSaver download count error:', err);
  }
}

export async function onRequest(context) {
  const { request, env, params, waitUntil } = context;

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', {
      status: 405,
      headers: {
        Allow: 'GET, HEAD',
        'X-Robots-Tag': 'noindex',
      },
    });
  }

  const file = Array.isArray(params.file) ? '' : String(params.file || '');
  if (!ALLOWED_FILE_RE.test(file)) {
    return new Response('Not Found', {
      status: 404,
      headers: { 'X-Robots-Tag': 'noindex' },
    });
  }

  const assetUrl = new URL(`/downloads/${file}`, request.url);
  const assetHeaders = new Headers();
  const rangeHeader = request.headers.get('range');
  if (rangeHeader) {
    assetHeaders.set('Range', rangeHeader);
  }

  const assetRes = await env.ASSETS.fetch(
    new Request(assetUrl.toString(), {
      method: request.method,
      headers: assetHeaders,
    })
  );

  if (!assetRes.ok) {
    return new Response(assetRes.status === 404 ? 'Not Found' : assetRes.statusText, {
      status: assetRes.status,
      headers: { 'X-Robots-Tag': 'noindex' },
    });
  }

  if (env.DOWNLOAD_STATS && shouldCountDownload(request, assetRes.status, rangeHeader)) {
    const task = recordDownload(env.DOWNLOAD_STATS, file);
    if (typeof waitUntil === 'function') {
      waitUntil(task);
    } else {
      await task;
    }
  }

  const headers = new Headers(assetRes.headers);
  headers.set('Content-Type', headers.get('Content-Type') || 'application/zip');
  headers.set('Content-Disposition', `attachment; filename="${file}"`);
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Robots-Tag', 'noindex');

  return new Response(request.method === 'HEAD' ? null : assetRes.body, {
    status: assetRes.status,
    headers,
  });
}
