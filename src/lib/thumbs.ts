import { supabase } from './supabase';
import { isMissingColumnError } from './albumLink';
import { canvasToJpeg, decodeScaled, releaseCanvas } from './imageMemory';

/**
 * Цомгийн сүлжээнд харуулах жижиг хувилбар.
 * Preview (1000–1600px, тамгатай) зургийг 640px болгож шахна — тамга нь хэвээр үлдэнэ.
 */
export const THUMB_EDGE = 640;
const THUMB_QUALITY = 0.72;
/** Файлын нэр UUID тул агуулга хэзээ ч өөрчлөгдөхгүй → хөтөч 1 жил cache хийнэ */
export const IMMUTABLE_CACHE = '31536000';

/** Зургийг THUMB_EDGE хүртэл жижигрүүлж JPEG болгоно. Bitmap болон canvas-ыг шууд суллана. */
export async function makeThumb(blob: Blob): Promise<Blob> {
  const img = await decodeScaled(blob, THUMB_EDGE, 'high');
  const canvas = document.createElement('canvas');
  try {
    canvas.width = Math.max(1, img.width);
    canvas.height = Math.max(1, img.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unsupported');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img.source, 0, 0, canvas.width, canvas.height);
    return await canvasToJpeg(canvas, THUMB_QUALITY);
  } finally {
    img.close();
    releaseCanvas(canvas);
  }
}

/** photos-preview доторх замыг нийтийн холбоосоос гаргана */
export function previewPathFromUrl(url: string | null | undefined): string {
  const s = String(url ?? '');
  return s.includes('/photos-preview/') ? (s.split('/photos-preview/')[1]?.split('?')[0] ?? '') : '';
}

/** Жижиг хувилбарыг өөрийн хавтаст байршуулж нийтийн холбоосыг буцаана */
export async function uploadThumb(thumb: Blob, uid: string, albumId: string): Promise<{ path: string; url: string }> {
  const path = `${uid}/${albumId}/thumb_${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from('photos-preview')
    .upload(path, thumb, { contentType: 'image/jpeg', upsert: false, cacheControl: IMMUTABLE_CACHE });
  if (error) throw new Error(error.message);
  const { data: { publicUrl } } = supabase.storage.from('photos-preview').getPublicUrl(path);
  return { path, url: publicUrl };
}

/**
 * Байгаа зурагт (preview_url-аас) жижиг хувилбар үүсгэж бүртгэнэ.
 * Амжилттай бол шинэ thumb_url-ыг буцаана.
 */
export async function backfillThumb(photo: { id: string; preview_url: string }, uid: string, albumId: string): Promise<string> {
  const res = await fetch(photo.preview_url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`preview ${res.status}`);
  const thumb = await makeThumb(await res.blob());
  const up = await uploadThumb(thumb, uid, albumId);
  const { error } = await supabase.rpc('set_photo_thumb', { p_photo_id: photo.id, p_url: up.url });
  if (error) {
    await supabase.storage.from('photos-preview').remove([up.path]).catch(() => null);
    throw new Error(error.message);
  }
  return up.url;
}

/** thumb_url багана / set_photo_thumb функц нэмэгдээгүй (SQL ажиллуулаагүй) эсэх */
export function isThumbSqlMissing(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return isMissingColumnError(error) || /set_photo_thumb|thumb_url/i.test(error.message ?? '');
}
