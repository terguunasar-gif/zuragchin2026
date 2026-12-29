const SITE = 'https://www.zuragchin.mn';

function env(name, fallback = '') {
  return process.env[name] || fallback;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function loadShare(id) {
  const base = (env('VITE_SUPABASE_URL') || 'https://srmnkrhaqpghukmygymz.supabase.co').replace(/\/+$/, '');
  const anon = env('VITE_SUPABASE_ANON_KEY');
  if (!anon) throw new Error('share lookup is not configured');
  const res = await fetch(`${base}/functions/v1/album-video/public/share?id=${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${anon}`, apikey: anon },
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (!data?.videoUrl) return null;
  return data;
}

function pageHtml(id, share, fresh) {
  const shareUrl = fresh ? `${SITE}/v2/${id}` : `${SITE}/v/${id}`;
  const poster = `${SITE}/api/video-share-media/${encodeURIComponent(id)}/poster.jpg?v=3`;
  const video = `${SITE}/api/video-share-media/${encodeURIComponent(id)}/video.mp4?v=3`;
  const title = 'Шинэ жилийн мэнд хүргэе!';
  const description = 'Миний шинэ жилийн AI видео. Та ч өөрийн зургаасаа ийм видео бүтээгээрэй.';
  const posterSrc = share?.posterUrl ? poster : `${SITE}/assets/template_poster.jpg`;
  return `<!doctype html>
<html lang="mn">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} — Zuragchin.mn</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <link rel="canonical" href="${escapeHtml(shareUrl)}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="Zuragchin.mn" />
  <meta property="og:locale" content="mn_MN" />
  <meta property="og:url" content="${escapeHtml(shareUrl)}" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:image" content="${escapeHtml(posterSrc)}" />
  <meta property="og:image:secure_url" content="${escapeHtml(posterSrc)}" />
  <meta property="og:image:type" content="image/jpeg" />
  <meta property="og:image:width" content="720" />
  <meta property="og:image:height" content="1280" />
  <meta property="og:video" content="${escapeHtml(video)}" />
  <meta property="og:video:secure_url" content="${escapeHtml(video)}" />
  <meta property="og:video:type" content="video/mp4" />
  <meta property="og:video:width" content="720" />
  <meta property="og:video:height" content="1280" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(description)}" />
  <meta name="twitter:image" content="${escapeHtml(posterSrc)}" />
  <style>
    :root { color-scheme: dark; }
    body { margin: 0; background: #0c0a09; color: #fafaf9; font-family: system-ui, sans-serif; }
    main { max-width: 720px; margin: 0 auto; padding: 20px 16px 48px; }
    h1 { font-size: 28px; line-height: 1.15; margin: 8px 0 12px; }
    p { color: #a8a29e; }
    video, img.poster { width: 100%; max-width: 360px; display: block; margin: 0 auto; border-radius: 24px; background: #000; }
    .cta { display: block; text-align: center; margin: 16px auto 0; max-width: 360px; background: linear-gradient(90deg, #d946ef, #f59e0b); color: #0c0a09; font-weight: 800; text-decoration: none; border-radius: 16px; padding: 14px 16px; }
    .section { margin-top: 36px; border-top: 1px solid rgba(255,255,255,.08); padding-top: 28px; }
    .phones { display: flex; flex-wrap: wrap; gap: 16px; justify-content: center; margin-top: 16px; }
    .phone { width: 180px; }
    .phone video, .thumb img { width: 100%; aspect-ratio: 9/16; object-fit: cover; border-radius: 22px; background: #000; border: 6px solid #292524; }
    .thumb { width: 140px; text-decoration: none; color: inherit; }
    .thumb span { display: block; margin-top: 8px; font-weight: 700; }
    .thumb small { color: #fcd34d; }
    .brand { color: #fafaf9; text-decoration: none; font-weight: 800; }
  </style>
</head>
<body>
  <main>
    <a class="brand" href="/">Zuragchin.mn</a>
    <h1>Шинэ жилийн мэнд хүргэе!</h1>
    <p>Энэ бол Zuragchin.mn дээр бүтээсэн шинэ жилийн видео.</p>
    <video src="${escapeHtml(video)}" poster="${escapeHtml(posterSrc)}" controls autoplay loop playsinline></video>
    <a class="cta" href="/ai-video/try">Өөрийн видеог бүтээх</a>
    <section class="section">
      <h2>Зургаа хөдөлгөөнт видео болгоорой</h2>
      <p>Нэг зураг оруулаад 8 секундын босоо видео бүтээнэ.</p>
      <div class="phones">
        <div class="phone">
          <video src="/assets/template.mp4" poster="/assets/template_poster.jpg" muted loop autoplay playsinline></video>
        </div>
        <a class="thumb" href="/ai-video/try">
          <img src="/assets/template_poster.jpg" alt="Шинэ он 2027" />
          <span>Шинэ он 2027</span>
          <small>3,000₮</small>
        </a>
      </div>
      <a class="cta" href="/ai-video/try">Турших</a>
    </section>
  </main>
</body>
</html>`;
}

export default async function handler(req, res) {
  const id = typeof req.query?.id === 'string' ? req.query.id : '';
  if (!/^[A-Za-z0-9]{12,24}$/.test(id)) {
    res.status(404).send('Видео олдсонгүй');
    return;
  }
  try {
    const share = await loadShare(id);
    if (!share) {
      res.status(404).send('Видео олдсонгүй');
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.status(200).send(pageHtml(id, share, req.query?.fresh === '2'));
  } catch (err) {
    res.status(500).send(err instanceof Error ? err.message : 'share failed');
  }
}
