function env(name, fallback = '') {
  return process.env[name] || fallback;
}

async function loadShare(id) {
  const base = (env('VITE_SUPABASE_URL') || 'https://srmnkrhaqpghukmygymz.supabase.co').replace(/\/+$/, '');
  const anon = env('VITE_SUPABASE_ANON_KEY');
  if (!anon) throw new Error('share lookup is not configured');
  const res = await fetch(`${base}/functions/v1/album-video/public/share?id=${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${anon}`, apikey: anon },
  });
  if (!res.ok) return null;
  return await res.json();
}

function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header || '');
  if (!match) return null;
  let start = match[1] ? Number(match[1]) : 0;
  let end = match[2] ? Number(match[2]) : size - 1;
  if (!match[1] && match[2]) {
    const suffix = Number(match[2]);
    start = Math.max(0, size - suffix);
    end = size - 1;
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || start >= size) return null;
  return { start, end: Math.min(end, size - 1) };
}

export default async function handler(req, res) {
  const path = typeof req.url === 'string' ? req.url : '';
  const pathMatch = path.match(/\/api\/video-share-media\/([A-Za-z0-9]{12,24})\/(poster\.jpg|video\.mp4)/);
  const id = pathMatch?.[1] || (typeof req.query?.id === 'string' ? req.query.id : '');
  const kind = pathMatch?.[2] === 'poster.jpg' || req.query?.kind === 'poster' ? 'poster' : 'video';
  if (!/^[A-Za-z0-9]{12,24}$/.test(id)) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  try {
    const share = await loadShare(id);
    const source = kind === 'poster' ? share?.posterUrl : share?.videoUrl;
    if (!source) {
      if (kind === 'poster') {
        res.writeHead(302, { Location: 'https://www.zuragchin.mn/assets/template_poster.jpg' });
        res.end();
        return;
      }
      res.status(404).json({ error: 'not found' });
      return;
    }
    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : '';
    const upstream = await fetch(source, { headers: rangeHeader ? { Range: rangeHeader } : {} });
    if (!upstream.ok && upstream.status !== 206) {
      res.status(502).json({ error: 'media fetch failed' });
      return;
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    const type = kind === 'poster' ? 'image/jpeg' : 'video/mp4';
    res.setHeader('Content-Type', type);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    const contentRange = upstream.headers.get('content-range');
    if (upstream.status === 206 && contentRange) {
      res.statusCode = 206;
      res.setHeader('Content-Range', contentRange);
      res.setHeader('Content-Length', String(buf.length));
      res.end(buf);
      return;
    }
    const range = kind === 'video' ? parseRange(rangeHeader, buf.length) : null;
    if (range) {
      const slice = buf.subarray(range.start, range.end + 1);
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${buf.length}`);
      res.setHeader('Content-Length', String(slice.length));
      res.end(slice);
      return;
    }
    res.statusCode = 200;
    res.setHeader('Content-Length', String(buf.length));
    res.end(buf);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'media failed' });
  }
}
