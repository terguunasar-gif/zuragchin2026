/** Зургийн багц. `photos` нь үнэгүй цомогт нийт хязгаар, зурагчны нэмэлт багцад нэмэгдэх тоо. */
export interface PhotoPlan {
  code: string;
  name: string;
  photos: number;
  price: number;
  days?: number;
}

export type PlanFitMode = 'absolute' | 'additive';

/**
 * `needed` зураг багтах хамгийн жижиг багц.
 * absolute — багц солигдоход `photos` нь шинэ нийт хязгаар («үнэгүй хуваалцах»).
 * additive — `photos` нь одоогийн хязгаар (`base`) дээр нэмэгдэнэ (зурагчны квот).
 * Хүрэлцэх багц байхгүй, эсвэл нэмэлт хэрэггүй бол null.
 */
export function smallestFittingPlan<T extends { photos: number; price: number }>(
  plans: readonly T[],
  needed: number,
  mode: PlanFitMode = 'absolute',
  base = 0,
): T | null {
  const safeNeeded = Number.isFinite(needed) ? Math.max(0, Math.floor(needed)) : 0;
  const safeBase = Number.isFinite(base) ? Math.max(0, Math.floor(base)) : 0;
  const target = mode === 'additive' ? Math.max(0, safeNeeded - safeBase) : safeNeeded;
  if (target <= 0) return null;
  const fitting = plans.filter(p =>
    Number.isFinite(p.photos) && p.photos > 0 && Number.isFinite(p.price) && p.price >= 0 && p.photos >= target);
  fitting.sort((a, b) => a.photos - b.photos || a.price - b.price);
  return fitting[0] ?? null;
}

/**
 * Хавтас бүрэн орсны дараа багцад тооцогдох зургийн тоо.
 * Цомогт аль хэдийн байгаа хавтасны зургийг дахин нэмэхгүй.
 */
export function projectedAlbumPhotos(albumCount: number, folderCount: number, alreadyInAlbum: number): number {
  const album = Number.isFinite(albumCount) ? Math.max(0, albumCount) : 0;
  const folder = Number.isFinite(folderCount) ? Math.max(0, folderCount) : 0;
  const already = Number.isFinite(alreadyInAlbum) ? Math.min(folder, Math.max(0, alreadyInAlbum)) : 0;
  return album + (folder - already);
}

/** Өгөгдлийн сангийн багц/квотын алдаа — дарааллыг зогсоож, багц томруулсны дараа үргэлжлүүлнэ. */
export function isPhotoLimitError(message: string): boolean {
  return /хязгаар|quota/i.test(message);
}

/** Хавтасны файлыг оруулах уу, цомогт/өмнө нь орсон тул алгасах уу. */
export function folderFileDecision(
  name: string,
  doneKey: string,
  done: { has(key: string): boolean },
  knownNames: { has(name: string): boolean } | null | undefined,
): 'done' | 'album' | 'upload' {
  if (done.has(doneKey)) return 'done';
  if (knownNames?.has(name.toLowerCase())) return 'album';
  return 'upload';
}
