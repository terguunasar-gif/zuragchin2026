import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import QRCode from 'qrcode';

const SITE = 'https://www.zuragchin.mn';

function asset(name) {
  return path.join(process.cwd(), 'public', name);
}

function escapeXml(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function loadSharp() {
  const fontDir = path.join(process.cwd(), 'api', 'fonts');
  const confPath = '/tmp/zuragchin-fonts.conf';
  await mkdir('/tmp/fontconfig-cache', { recursive: true });
  await writeFile(confPath, `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <dir>${fontDir}</dir>
  <cachedir>/tmp/fontconfig-cache</cachedir>
</fontconfig>
`);
  process.env.FONTCONFIG_FILE = confPath;
  return (await import('sharp')).default;
}

async function pine(sharp, name, width) {
  return sharp(await readFile(asset(name))).resize({ width }).png().toBuffer();
}

export async function renderGiftCard({ code = '', portrait = false }) {
  const sharp = await loadSharp();
  const width = portrait ? 1080 : 1200;
  const height = portrait ? 1350 : 630;
  const qrSize = 240;
  const qr = portrait && code
    ? await QRCode.toBuffer(`${SITE}/gift/${encodeURIComponent(code)}`, { margin: 1, width: qrSize })
    : null;
  const left = await pine(sharp, 'coupon-ny-pine-left.png', portrait ? 240 : 200);
  const right = await pine(sharp, 'coupon-ny-pine-right.png', portrait ? 240 : 200);
  const logo = await sharp(await readFile(asset('icon-192.png'))).resize(portrait ? 72 : 56).png().toBuffer();
  const svg = portrait ? `
    <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#fbf6e3"/>
      <rect x="28" y="28" width="${width - 56}" height="${height - 56}" rx="28" fill="none" stroke="#c6a15b" stroke-width="6"/>
      <rect x="42" y="42" width="${width - 84}" height="${height - 84}" rx="22" fill="none" stroke="#e4c98a" stroke-width="2"/>
      <text x="168" y="250" font-family="DejaVu Sans" font-size="34" font-weight="700" fill="#1c1917">Zuragchin.mn</text>
      <text x="${width / 2}" y="340" text-anchor="middle" font-family="DejaVu Sans" font-size="40" font-weight="700" fill="#9a3412">МЭНДЧИЛГЭЭНИЙ ВИДЕО</text>
      <text x="${width / 2}" y="394" text-anchor="middle" font-family="DejaVu Sans" font-size="40" font-weight="700" fill="#9a3412">ҮҮСГЭХ БЭЛГИЙН КУПОН</text>
      <rect x="170" y="430" width="740" height="64" rx="32" fill="#f3e2b3"/>
      <text x="${width / 2}" y="472" text-anchor="middle" font-family="DejaVu Sans" font-size="28" font-weight="700" fill="#7c2d12">Шинэ жилийн бэлэг — 1 үнэгүй AI видео</text>
      <text x="${width / 2}" y="900" text-anchor="middle" font-family="DejaVu Sans" font-size="64" font-weight="700" fill="#9a3412" letter-spacing="6">${escapeXml(code)}</text>
      <text x="${width / 2}" y="960" text-anchor="middle" font-family="DejaVu Sans" font-size="30" fill="#57534e">Хүчинтэй: 2027.01.05</text>
    </svg>` : `
    <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#fbf6e3"/>
      <rect x="28" y="28" width="${width - 56}" height="${height - 56}" rx="28" fill="none" stroke="#c6a15b" stroke-width="6"/>
      <rect x="42" y="42" width="${width - 84}" height="${height - 84}" rx="22" fill="none" stroke="#e4c98a" stroke-width="2"/>
      <text x="128" y="168" font-family="DejaVu Sans" font-size="28" font-weight="700" fill="#1c1917">Zuragchin.mn</text>
      <text x="${width / 2}" y="250" text-anchor="middle" font-family="DejaVu Sans" font-size="46" font-weight="700" fill="#9a3412">Танд үнэгүй шинэ жилийн</text>
      <text x="${width / 2}" y="314" text-anchor="middle" font-family="DejaVu Sans" font-size="40" font-weight="700" fill="#9a3412">AI видео мэндчилгээний купон ирлээ</text>
      <rect x="240" y="360" width="720" height="64" rx="32" fill="#f3e2b3"/>
      <text x="${width / 2}" y="402" text-anchor="middle" font-family="DejaVu Sans" font-size="28" font-weight="700" fill="#7c2d12">Шинэ жилийн бэлэг — 1 үнэгүй AI видео</text>
      <text x="${width / 2}" y="500" text-anchor="middle" font-family="DejaVu Sans" font-size="28" fill="#57534e">Хүчинтэй: 2027.01.05</text>
    </svg>`;
  const layers = [
    { input: left, top: 48, left: 40 },
    { input: right, top: 48, left: width - (portrait ? 280 : 240) },
    { input: logo, top: portrait ? 200 : 128, left: portrait ? 72 : 56 },
  ];
  if (qr) layers.push({ input: qr, top: 1000, left: Math.round((width - qrSize) / 2) });
  return sharp(Buffer.from(svg)).composite(layers).png().toBuffer();
}
