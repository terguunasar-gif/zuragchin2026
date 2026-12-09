import assert from 'node:assert/strict';
import {
  PREVIEW_LONG_SIDE,
  WATERMARK_BRAND,
  WATERMARK_SAMPLE,
  missingGlyphs,
  stampPreview,
} from '../supabase/functions/ai-booth/stamp.ts';

assert.equal(PREVIEW_LONG_SIDE <= 640, true);
assert.deepEqual(missingGlyphs(WATERMARK_BRAND), []);
assert.deepEqual(missingGlyphs(WATERMARK_SAMPLE), []);
assert.deepEqual(missingGlyphs('Ө'), ['Ө']);

const w = 180;
const h = 140;
const px = new Uint8Array(w * h * 4);
for (let i = 0; i < px.length; i += 4) {
  px[i] = 40;
  px[i + 1] = 90;
  px[i + 2] = 160;
  px[i + 3] = 255;
}
const before = px.slice();
stampPreview(px, w, h);

let changed = 0;
for (let i = 0; i < px.length; i += 4) {
  if (px[i] !== before[i] || px[i + 1] !== before[i + 1] || px[i + 2] !== before[i + 2]) changed++;
}
assert.ok(changed > 400, `watermark should cover the preview, changed ${changed}`);

// Доод зурвас бараан, дээр нь цайвар «ЖИШЭЭ» байх ёстой.
let dark = 0;
let light = 0;
let bandPx = 0;
for (let y = Math.round(h * 0.7); y < h; y++) {
  for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const lum = px[i] + px[i + 1] + px[i + 2];
    bandPx++;
    if (lum < 180) dark++;
    if (lum > 500) light++;
  }
}
assert.ok(dark > bandPx * 0.35, 'sample band should be visibly dark');
assert.ok(light > 20, `sample label should stay readable, light=${light}`);

console.log('catalog stamp ok');
