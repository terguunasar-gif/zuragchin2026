import assert from 'node:assert/strict';
import { fitEdge, parseOrientedSize } from '../src/lib/imageMemory.ts';
import { matchResume, parseResume, rememberResume, runPool } from '../src/lib/uploadSession.ts';

function u16be(n: number): number[] {
  return [(n >> 8) & 255, n & 255];
}

function jpegSof(width: number, height: number): Uint8Array {
  const sof = [
    0x08,
    ...u16be(height),
    ...u16be(width),
    0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00,
  ];
  return new Uint8Array([
    0xff, 0xd8,
    0xff, 0xc0, ...u16be(sof.length + 2), ...sof,
    0xff, 0xd9,
  ]);
}

function jpegWithOrientation(width: number, height: number, orientation: number): Uint8Array {
  const tiff = [
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00,
    0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00,
    orientation & 255, (orientation >> 8) & 255, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00,
  ];
  const payload = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, ...tiff];
  const sof = [
    0x08, ...u16be(height), ...u16be(width),
    0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00,
  ];
  return new Uint8Array([
    0xff, 0xd8,
    0xff, 0xe1, ...u16be(payload.length + 2), ...payload,
    0xff, 0xc0, ...u16be(sof.length + 2), ...sof,
    0xff, 0xd9,
  ]);
}

const plain = parseOrientedSize(jpegSof(200, 100));
assert.equal(plain?.width, 200);
assert.equal(plain?.height, 100);

const turned = parseOrientedSize(jpegWithOrientation(200, 100, 6));
assert.equal(turned?.width, 100);
assert.equal(turned?.height, 200);

const upright = parseOrientedSize(jpegWithOrientation(200, 100, 1));
assert.equal(upright?.width, 200);
assert.equal(upright?.height, 100);

const png = new Uint8Array(24);
png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52], 0);
png[16] = 0x00; png[17] = 0x00; png[18] = 0x02; png[19] = 0x80;
png[20] = 0x00; png[21] = 0x00; png[22] = 0x01; png[23] = 0xe0;
const pngSize = parseOrientedSize(png);
assert.equal(pngSize?.width, 640);
assert.equal(pngSize?.height, 480);

assert.equal(parseOrientedSize(new Uint8Array([1, 2, 3])), null);
assert.deepEqual(fitEdge(4000, 3000, 3600), { w: 3600, h: 2700 });
assert.deepEqual(fitEdge(800, 600, 1600), { w: 800, h: 600 });

const file = { name: 'IMG_0001.JPG', size: 12, lastModified: 99 };
assert.equal(matchResume([], file), false);
const once = rememberResume([], file);
assert.equal(matchResume(once, file), true);
assert.equal(rememberResume(once, file).length, 1);
assert.equal(matchResume(once, { ...file, size: 13 }), false);
const raw = JSON.stringify(once);
assert.deepEqual(parseResume(raw), once);
assert.deepEqual(parseResume('nope'), []);
assert.deepEqual(parseResume(null), []);

const big = rememberResume(Array.from({ length: 20000 }, (_, i) => ({ n: `a${i}`, s: i, m: 1 })), file);
assert.equal(big.length, 20000);
assert.equal(big[big.length - 1]?.n, 'img_0001.jpg');
assert.equal(big.some(r => r.n === 'a0'), false);

let active = 0;
let maxActive = 0;
const order: number[] = [];
await runPool(Array.from({ length: 20 }, (_, i) => i), 3, async (n) => {
  active += 1;
  maxActive = Math.max(maxActive, active);
  await new Promise(r => setTimeout(r, 5));
  active -= 1;
  order.push(n);
});
assert.equal(maxActive, 3);
assert.equal(order.length, 20);
assert.deepEqual(order.slice().sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i));

console.log('upload-memory tests ok');
