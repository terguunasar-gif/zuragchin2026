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

async function giftStatus(code) {
  const base = (env('VITE_SUPABASE_URL') || 'https://srmnkrhaqpghukmygymz.supabase.co').replace(/\/+$/, '');
  const anon = env('VITE_SUPABASE_ANON_KEY');
  const res = await fetch(`${base}/functions/v1/album-video/public/gift-status`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${anon}`, apikey: anon, 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  if (!res.ok) return { state: 'invalid' };
  return await res.json();
}

function page(code, status) {
  const url = `${SITE}/gift/${encodeURIComponent(code)}`;
  const image = `${SITE}/api/gift-image`;
  const title = 'Танд үнэгүй шинэ жилийн AI видео мэндчилгээний купон ирлээ 🎁';
  const description = 'Купоноо аваад зургаа оруулаарай. Шинэ жилийн видео мэндчилгээ үнэгүй.';
  const state = status.state || 'invalid';
  const tryUrl = `${SITE}/ai-video/try?template=${encodeURIComponent(status.templateSlug || 'ny-2027')}&coupon=${encodeURIComponent(code)}`;
  let body = '';
  if (state === 'active') {
    body = `
      <video src="${SITE}/assets/template.mp4" poster="${SITE}/assets/template_poster.jpg" muted loop autoplay playsinline preload="metadata"></video>
      <h1>Танд шинэ жилийн видео мэндчилгээ үүсгэх үнэгүй купон ирлээ!</h1>
      <ol>
        <li>Хүлээн авах</li>
        <li>Зургаа оруулах</li>
        <li>Видеогоо авах</li>
      </ol>
      <p class="code">${escapeHtml(code)}</p>
      <p class="meta">Хүчинтэй: 2027.01.05</p>
      <a class="cta" href="${escapeHtml(tryUrl)}">Хүлээн авах</a>`;
  } else if (state === 'used') {
    body = `
      <h1>Энэ купон ашиглагдсан</h1>
      <p class="meta" id="mine"></p>
      <a class="cta" href="${SITE}/ai-video/try">3,000₮-өөр видео үүсгэх</a>
      <script>
        try {
          var raw = localStorage.getItem('zuragchin.publicAiVideoOrders') || localStorage.getItem('zuragchin.publicAiVideo') || '';
          if (raw) document.getElementById('mine').innerHTML = '<a href="${SITE}/my-purchases#my-ai-videos">Миний видеог харах</a>';
        } catch (e) {}
      </script>`;
  } else if (state === 'expired') {
    body = `<h1>Купоны хугацаа дууссан</h1><a class="cta" href="${SITE}/ai-video/try">3,000₮-өөр видео үүсгэх</a>`;
  } else {
    body = `<h1>Купон олдсонгүй</h1><a class="cta" href="${SITE}/ai-video/try">Видео үүсгэх</a>`;
  }
  return `<!doctype html>
<html lang="mn">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <link rel="canonical" href="${escapeHtml(url)}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="Zuragchin.mn" />
  <meta property="og:locale" content="mn_MN" />
  <meta property="og:url" content="${escapeHtml(url)}" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:image" content="${escapeHtml(image)}" />
  <meta property="og:image:secure_url" content="${escapeHtml(image)}" />
  <meta property="og:image:type" content="image/png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(description)}" />
  <meta name="twitter:image" content="${escapeHtml(image)}" />
  <style>
    body { margin: 0; background: #f4ead2; color: #1c1917; font-family: system-ui, sans-serif; }
    main { max-width: 430px; margin: 16px auto; padding: 18px 16px 28px; background: #fbf6e3; border: 3px solid #c6a15b; border-radius: 28px; box-shadow: inset 0 0 0 2px #e4c98a; position: relative; overflow: hidden; }
    .pine { position: absolute; width: 92px; top: 10px; pointer-events: none; }
    .pine.left { left: 8px; }
    .pine.right { right: 8px; }
    .brand { display: flex; align-items: center; justify-content: center; gap: 8px; font-weight: 800; margin-top: 78px; position: relative; z-index: 1; }
    .brand img { width: 36px; height: 36px; border-radius: 10px; }
    video { width: 100%; aspect-ratio: 9/16; object-fit: cover; border-radius: 24px; background: #111; margin-top: 14px; }
    h1 { font-size: 26px; line-height: 1.2; margin: 16px 0 10px; }
    ol { margin: 0; padding-left: 20px; color: #44403c; line-height: 1.6; }
    .code { text-align: center; font: 800 28px ui-monospace, monospace; letter-spacing: .12em; color: #9a3412; margin: 16px 0 4px; }
    .meta { text-align: center; color: #57534e; }
    .cta { display: block; text-align: center; margin-top: 16px; background: #9a3412; color: #fff7ed; text-decoration: none; font-weight: 800; border-radius: 16px; padding: 16px; }
    a { color: #9a3412; }
  </style>
</head>
<body>
  <main>
    <img class="pine left" src="${SITE}/coupon-ny-pine-left.png" alt="" />
    <img class="pine right" src="${SITE}/coupon-ny-pine-right.png" alt="" />
    <div class="brand"><img src="${SITE}/icon-192.png" alt="" /> Zuragchin.mn</div>
    ${body}
  </main>
</body>
</html>`;
}

export default async function handler(req, res) {
  const path = typeof req.url === 'string' ? req.url : '';
  const match = path.match(/\/gift\/([A-Za-z0-9]{6,12})/);
  const code = String(match?.[1] || req.query?.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  const status = code.length >= 6 ? await giftStatus(code) : { state: 'invalid' };
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).send(page(code || 'UNKNOWN', status));
}
