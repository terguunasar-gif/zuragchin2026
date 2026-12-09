// Бага нягтралтай жишээ зураг дээрх тамга. Deno болон Node тест хоёуланд ажиллана.
// Зургийн пиксел дээр шууд зурна — клиент рүү HD файл гаргахгүй.

export const PREVIEW_LONG_SIDE = 480;
export const PREVIEW_JPEG_QUALITY = 38;
export const PREVIEW_MAX_BYTES = 350_000;

/** 5×7 пиксел. 1 = будаг. Зөвхөн тамганд хэрэгтэй тэмдэгтүүд. */
const GLYPHS: Record<string, string[]> = {
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  u: ["00000", "10001", "10001", "10001", "10001", "10001", "01110"],
  r: ["00000", "11110", "10001", "10000", "10000", "10000", "10000"],
  a: ["00000", "01110", "00001", "01111", "10001", "10001", "01111"],
  g: ["00000", "01111", "10000", "10111", "10001", "10001", "01111"],
  c: ["00000", "01110", "10001", "10000", "10000", "10001", "01110"],
  h: ["00000", "10001", "10001", "11111", "10001", "10001", "10001"],
  i: ["00000", "00100", "00000", "00100", "00100", "00100", "00100"],
  n: ["00000", "10001", "11001", "10101", "10011", "10001", "10001"],
  m: ["00000", "10001", "11011", "10101", "10101", "10001", "10001"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  Ж: ["10101", "10101", "10101", "11111", "10101", "10101", "10101"],
  И: ["10001", "10001", "10011", "10101", "11001", "10001", "10001"],
  Ш: ["10101", "10101", "10101", "10101", "10101", "10101", "11111"],
  Э: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
};

export const WATERMARK_BRAND = "Zuragchin.mn";
export const WATERMARK_SAMPLE = "ЖИШЭЭ";

export function missingGlyphs(text: string): string[] {
  const missing: string[] = [];
  for (const ch of text) {
    if (!GLYPHS[ch] && !missing.includes(ch)) missing.push(ch);
  }
  return missing;
}

type Pixels = Uint8Array | Uint8ClampedArray;

function blend(px: Pixels, w: number, h: number, x: number, y: number, r: number, g: number, b: number, a: number) {
  if (x < 0 || y < 0 || x >= w || y >= h || a <= 0) return;
  const i = (y * w + x) * 4;
  const k = Math.min(1, a);
  px[i] = Math.round(px[i] * (1 - k) + r * k);
  px[i + 1] = Math.round(px[i + 1] * (1 - k) + g * k);
  px[i + 2] = Math.round(px[i + 2] * (1 - k) + b * k);
  px[i + 3] = 255;
}

function fillRect(
  px: Pixels, w: number, h: number,
  x: number, y: number, rw: number, rh: number,
  r: number, g: number, b: number, a: number,
) {
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  const x1 = Math.min(w, x + rw);
  const y1 = Math.min(h, y + rh);
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) blend(px, w, h, xx, yy, r, g, b, a);
  }
}

function textWidth(text: string, scale: number): number {
  return text.length * 6 * scale;
}

function drawText(
  px: Pixels, w: number, h: number,
  text: string, x: number, y: number, scale: number,
  r: number, g: number, b: number, a: number,
) {
  let cx = x;
  for (const ch of text) {
    const rows = GLYPHS[ch];
    if (rows) {
      for (let ry = 0; ry < rows.length; ry++) {
        const row = rows[ry];
        for (let rx = 0; rx < row.length; rx++) {
          if (row[rx] !== "1") continue;
          fillRect(px, w, h, cx + rx * scale, y + ry * scale, scale, scale, r, g, b, a);
        }
      }
    }
    cx += 6 * scale;
  }
}

/** Сүүдэр + өнгө. Тамга цайвар, бараан дэвсгэр дээр аль алинд нь харагдана. */
function drawLabel(
  px: Pixels, w: number, h: number,
  text: string, x: number, y: number, scale: number,
  r: number, g: number, b: number, a: number,
) {
  const shadow = Math.max(1, Math.round(scale * 0.6));
  drawText(px, w, h, text, x + shadow, y + shadow, scale, 0, 0, 0, Math.min(0.55, a));
  drawText(px, w, h, text, x, y, scale, r, g, b, a);
}

/**
 * RGBA буфер дээр давтагдах «Zuragchin.mn» болон доод зурвас дээр «ЖИШЭЭ» дарна.
 * Урт тал нь аль хэдийн бага (PREVIEW_LONG_SIDE) байх ёстой.
 */
export function stampPreview(rgba: Pixels, width: number, height: number): void {
  if (width < 8 || height < 8) return;
  if (rgba.length < width * height * 4) return;

  const scale = Math.max(2, Math.round(Math.min(width, height) / 150));
  const brandW = textWidth(WATERMARK_BRAND, scale);
  const stepX = brandW + scale * 10;
  const stepY = 7 * scale + scale * 14;
  for (let y = scale * 2; y < height * 0.62; y += stepY) {
    const shift = (Math.round(y / stepY) % 2) * Math.round(stepX / 2);
    for (let x = -brandW + shift; x < width; x += stepX) {
      drawLabel(rgba, width, height, WATERMARK_BRAND, x, y, scale, 255, 255, 255, 0.42);
    }
  }

  const bandH = Math.max(28, Math.round(height * 0.16));
  const by = Math.round(height * 0.70);
  fillRect(rgba, width, height, 0, by, width, Math.min(bandH, height - by), 0, 0, 0, 0.62);

  const bandScale = Math.max(2, Math.round(bandH / 18));
  const brand = WATERMARK_BRAND;
  const sample = WATERMARK_SAMPLE;
  const bw = textWidth(brand, bandScale);
  const sw = textWidth(sample, bandScale);
  drawLabel(rgba, width, height, brand, Math.round((width - bw) / 2), by + Math.round(bandH * 0.12), bandScale, 245, 158, 11, 0.95);
  drawLabel(rgba, width, height, sample, Math.round((width - sw) / 2), by + Math.round(bandH * 0.55), bandScale, 255, 255, 255, 0.95);
}
