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
    const file = await fetch(source);
    if (!file.ok) {
      res.status(502).json({ error: 'media fetch failed' });
      return;
    }
    const buf = Buffer.from(await file.arrayBuffer());
    res.setHeader('Content-Type', kind === 'poster' ? 'image/jpeg' : 'video/mp4');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Accept-Ranges', 'bytes');
    res.status(200).send(buf);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'media failed' });
  }
}
