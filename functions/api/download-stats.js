function jsonResponse(payload, status, cacheControl) {
  return new Response(JSON.stringify(payload, null, 2), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      'X-Robots-Tag': 'noindex',
    },
  });
}

export async function onRequestGet(context) {
  const { env } = context;

  if (!env.DOWNLOAD_STATS) {
    return jsonResponse(
      {
        configured: false,
        total: 0,
        files: [],
        recentDays: [],
        note: '尚未在 Cloudflare Pages 绑定 D1 数据库 DOWNLOAD_STATS',
      },
      200,
      'no-store'
    );
  }

  try {
    const [filesRes, dailyRes] = await env.DOWNLOAD_STATS.batch([
      env.DOWNLOAD_STATS.prepare(
        'SELECT file, count, updated_at FROM download_counts ORDER BY count DESC, file DESC LIMIT 50'
      ),
      env.DOWNLOAD_STATS.prepare(
        'SELECT day, file, count FROM download_daily ORDER BY day DESC, file DESC LIMIT 60'
      ),
    ]);

    const files = (filesRes && Array.isArray(filesRes.results)) ? filesRes.results : [];
    const recentDays = (dailyRes && Array.isArray(dailyRes.results)) ? dailyRes.results : [];
    const total = files.reduce((sum, row) => sum + Number(row.count || 0), 0);

    return jsonResponse(
      {
        configured: true,
        timezone: 'Asia/Shanghai',
        total,
        files,
        recentDays,
      },
      200,
      'public, max-age=60'
    );
  } catch (err) {
    const msg = String((err && err.message) || '');
    if (msg.toLowerCase().includes('no such table')) {
      return jsonResponse(
        {
          configured: true,
          timezone: 'Asia/Shanghai',
          total: 0,
          files: [],
          recentDays: [],
        },
        200,
        'no-store'
      );
    }

    console.error('SlideSaver download stats read error:', err);
    return jsonResponse({ error: 'failed_to_read_stats' }, 500, 'no-store');
  }
}
