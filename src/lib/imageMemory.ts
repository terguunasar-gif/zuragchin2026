/**
 * Зургийн санах ой: бүтэн JPEG-ийг хөтчид задлахгүй, жижигрүүлж уншаад
 * canvas / ImageBitmap-аа шууд чөлөөлнө. Олон файл зэрэг задлагдахгүй.
 */

export const DECODE_CONCURRENCY = 3;
/** Сонголтын жагсаалтын урьдчилан харах — бүтэн зургийн object URL биш. */
export const GRID_PREVIEW_EDGE = 384;

export interface ImageSize {
  width: number;
  height: number;
}

export function fitEdge(width: number, height: number, maxEdge: number): { w: number; h: number } {
  const long = Math.max(width, height, 1);
  const scale = Math.min(1, maxEdge / long);
  return {
    w: Math.max(1, Math.round(width * scale)),
    h: Math.max(1, Math.round(height * scale)),
  };
}

/** Canvas-ийн bitmap-ыг шууд суллана. GC хүлээлгүйгээр Aw Snap-аас сэргийлнэ. */
export function releaseCanvas(canvas: HTMLCanvasElement | OffscreenCanvas): void {
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch { /* аль хэдийн суларсан */ }
}

let decodeActive = 0;
const decodeWaiters: Array<() => void> = [];

function withDecodeSlot<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const start = () => {
      decodeActive += 1;
      fn().then(resolve, reject).finally(() => {
        decodeActive -= 1;
        const next = decodeWaiters.shift();
        if (next) next();
      });
    };
    if (decodeActive < DECODE_CONCURRENCY) start();
    else decodeWaiters.push(start);
  });
}

function readU16(bytes: Uint8Array, offset: number, le: boolean): number {
  if (offset + 1 >= bytes.length) return 0;
  return le ? bytes[offset] | (bytes[offset + 1] << 8) : (bytes[offset] << 8) | bytes[offset + 1];
}

function readU32(bytes: Uint8Array, offset: number, le: boolean): number {
  if (offset + 3 >= bytes.length) return 0;
  return le
    ? (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0
    : ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function ascii(bytes: Uint8Array, offset: number, len: number): string {
  let s = '';
  for (let i = 0; i < len && offset + i < bytes.length; i++) s += String.fromCharCode(bytes[offset + i]);
  return s;
}

/** EXIF orientation 5–8 нь өргөн/өндрийг сольдог (харуулах хэмжээ). */
function swapForOrientation(width: number, height: number, orientation: number): ImageSize {
  if (orientation >= 5 && orientation <= 8) return { width: height, height: width };
  return { width, height };
}

function exifOrientation(payload: Uint8Array): number {
  if (ascii(payload, 0, 4) !== 'Exif') return 0;
  const tiff = 6;
  if (payload.length < tiff + 8) return 0;
  const order = ascii(payload, tiff, 2);
  const le = order === 'II';
  if (!le && order !== 'MM') return 0;
  if (readU16(payload, tiff + 2, le) !== 42) return 0;
  let offset = tiff + readU32(payload, tiff + 4, le);
  for (let guard = 0; guard < 8 && offset + 2 < payload.length; guard++) {
    const count = readU16(payload, offset, le);
    offset += 2;
    for (let i = 0; i < count; i++) {
      const entry = offset + i * 12;
      if (entry + 12 > payload.length) return 0;
      const tag = readU16(payload, entry, le);
      if (tag === 0x0112) return readU16(payload, entry + 8, le);
    }
    offset += count * 12;
    const next = readU32(payload, offset, le);
    if (!next) break;
    offset = tiff + next;
  }
  return 0;
}

function parseJpeg(bytes: Uint8Array): ImageSize | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let orientation = 1;
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1];
    // Standalone markers (no length): SOI, EOI, RST, TEM.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      if (marker === 0xd9) return null;
      i += 2;
      continue;
    }
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (len < 2 || i + 2 + len > bytes.length) return null;
    if (marker === 0xe1) {
      const o = exifOrientation(bytes.subarray(i + 4, i + 2 + len));
      if (o) orientation = o;
    }
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof && len >= 7) {
      const height = (bytes[i + 5] << 8) | bytes[i + 6];
      const width = (bytes[i + 7] << 8) | bytes[i + 8];
      if (!width || !height) return null;
      return swapForOrientation(width, height, orientation);
    }
    if (marker === 0xda) return null;
    i += 2 + len;
  }
  return null;
}

function parsePng(bytes: Uint8Array): ImageSize | null {
  if (bytes.length < 24 || ascii(bytes, 0, 8) !== '\x89PNG\r\n\x1a\n') return null;
  if (ascii(bytes, 12, 4) !== 'IHDR') return null;
  const width = readU32(bytes, 16, false);
  const height = readU32(bytes, 20, false);
  return width && height ? { width, height } : null;
}

function parseWebp(bytes: Uint8Array): ImageSize | null {
  if (bytes.length < 30 || ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WEBP') return null;
  const chunk = ascii(bytes, 12, 4);
  if (chunk === 'VP8X') {
    const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
    const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
    return width && height ? { width, height } : null;
  }
  if (chunk === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
    const width = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
    const height = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
    return width && height ? { width, height } : null;
  }
  if (chunk === 'VP8L' && bytes[20] === 0x2f) {
    const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height };
  }
  return null;
}

/** Пиксел задлахгүйгээр толгойноос хэмжээ (JPEG бол EXIF эргэлтийг тооцно). */
export function parseOrientedSize(bytes: Uint8Array): ImageSize | null {
  if (bytes.length >= 8 && bytes[0] === 0x89) return parsePng(bytes);
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF') return parseWebp(bytes);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) return parseJpeg(bytes);
  return null;
}

export async function readOrientedSize(blob: Blob): Promise<ImageSize | null> {
  try {
    const head = await blob.slice(0, Math.min(blob.size, 2 * 1024 * 1024)).arrayBuffer();
    return parseOrientedSize(new Uint8Array(head));
  } catch {
    return null;
  }
}

export interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

function closedFlag() {
  let done = false;
  return {
    once(fn: () => void) {
      if (done) return;
      done = true;
      try { fn(); } catch { /* */ }
    },
  };
}

async function decodeViaElement(blob: Blob, maxEdge: number | undefined): Promise<DecodedImage> {
  const url = URL.createObjectURL(blob);
  const gate = closedFlag();
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Зургийг уншиж чадсангүй'));
      el.src = url;
    });
    const fitted = maxEdge ? fitEdge(img.naturalWidth, img.naturalHeight, maxEdge) : { w: img.naturalWidth || 1, h: img.naturalHeight || 1 };
    const canvas = document.createElement('canvas');
    canvas.width = fitted.w;
    canvas.height = fitted.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      releaseCanvas(canvas);
      throw new Error('Canvas unsupported');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, fitted.w, fitted.h);
    img.src = '';
    return {
      source: canvas,
      width: fitted.w,
      height: fitted.h,
      close: () => gate.once(() => releaseCanvas(canvas)),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function decodeScaledInner(
  blob: Blob,
  maxEdge: number | undefined,
  quality: 'low' | 'medium' | 'high',
): Promise<DecodedImage> {
  if (typeof createImageBitmap !== 'function') return decodeViaElement(blob, maxEdge);
  const oriented = maxEdge ? await readOrientedSize(blob) : null;
  const target = oriented && maxEdge ? fitEdge(oriented.width, oriented.height, maxEdge) : null;
  const shrink = !!(target && oriented && (target.w < oriented.width || target.h < oriented.height));
  const opts: ImageBitmapOptions = { imageOrientation: 'from-image' };
  if (shrink && target) {
    opts.resizeWidth = target.w;
    opts.resizeHeight = target.h;
    opts.resizeQuality = quality;
  }
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(blob, opts);
  } catch {
    try {
      bmp = await createImageBitmap(blob);
    } catch {
      return decodeViaElement(blob, maxEdge);
    }
  }
  const gate = closedFlag();
  const closeBmp = () => gate.once(() => { try { bmp.close(); } catch { /* */ } });
  if (maxEdge && Math.max(bmp.width, bmp.height) > maxEdge) {
    const fitted = fitEdge(bmp.width, bmp.height, maxEdge);
    const canvas = document.createElement('canvas');
    canvas.width = fitted.w;
    canvas.height = fitted.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      closeBmp();
      releaseCanvas(canvas);
      throw new Error('Canvas unsupported');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = quality === 'low' ? 'low' : 'high';
    ctx.drawImage(bmp, 0, 0, fitted.w, fitted.h);
    closeBmp();
    const canvasGate = closedFlag();
    return {
      source: canvas,
      width: fitted.w,
      height: fitted.h,
      close: () => canvasGate.once(() => releaseCanvas(canvas)),
    };
  }
  return { source: bmp, width: bmp.width, height: bmp.height, close: closeBmp };
}

/** maxEdge-ээс том bitmap үүсгэхгүй. Дуудагч close() заавал дуудна. */
export function decodeScaled(
  blob: Blob,
  maxEdge?: number,
  quality: 'low' | 'medium' | 'high' = 'high',
): Promise<DecodedImage> {
  return withDecodeSlot(() => decodeScaledInner(blob, maxEdge, quality));
}

export function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error('Canvas toBlob failed'))),
      'image/jpeg',
      quality,
    );
  });
}

/** Жагсаалтад харуулах жижиг JPEG-ийн object URL. Бүтэн файл руу заахгүй. */
export async function makeGridPreviewUrl(blob: Blob, edge = GRID_PREVIEW_EDGE): Promise<string> {
  const decoded = await decodeScaled(blob, edge, 'low');
  const canvas = document.createElement('canvas');
  try {
    canvas.width = Math.max(1, decoded.width);
    canvas.height = Math.max(1, decoded.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unsupported');
    ctx.drawImage(decoded.source, 0, 0);
    const jpeg = await canvasToJpeg(canvas, 0.62);
    return URL.createObjectURL(jpeg);
  } finally {
    decoded.close();
    releaseCanvas(canvas);
  }
}
