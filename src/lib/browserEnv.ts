// Мессенжер, Facebook, Instagram гэх мэт апп доторх хөтчийг таних,
// бодит хөтөч (Chrome/Safari) рүү шилжүүлэх, зургийг утсанд хадгалах туслахууд.

const UA = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';

export const isAndroid = /Android/i.test(UA);
export const isIOS = /iPhone|iPad|iPod/i.test(UA) || (/Macintosh/.test(UA) && typeof document !== 'undefined' && 'ontouchend' in document);

/** Апп доторх хөтөч (Messenger, Facebook, Instagram, Line, KakaoTalk, TikTok, Telegram, Android WebView) */
export function inAppBrowserName(): string | null {
  if (/FB_IAB|FBAN|FBAV|FB4A|FBIOS/i.test(UA)) return /Messenger|Orca/i.test(UA) ? 'Messenger' : 'Facebook';
  if (/Messenger/i.test(UA)) return 'Messenger';
  if (/Instagram/i.test(UA)) return 'Instagram';
  if (/Line\//i.test(UA)) return 'Line';
  if (/KAKAOTALK/i.test(UA)) return 'KakaoTalk';
  if (/musical_ly|BytedanceWebview|TikTok/i.test(UA)) return 'TikTok';
  if (/Telegram/i.test(UA)) return 'Telegram';
  // Google апп (Lens-ээр QR уншуулахад нээгддэг)
  if (/GSA\//.test(UA)) return 'Google';
  if (isAndroid && /; wv\)/.test(UA)) return 'App';
  // iPhone: банкны апп, QR уншигч зэрэг аппын доторх хөтөч (WKWebView) — «Safari/» тэмдэггүй.
  // Нүүр дэлгэцэд суулгасан сайт (standalone) болон Chrome/Firefox/Edge iOS-ийг хасна.
  if (isIOS && !/Safari\//.test(UA) && !/CriOS|FxiOS|EdgiOS/.test(UA)
      && !(typeof navigator !== 'undefined' && (navigator as Navigator & { standalone?: boolean }).standalone)
      && !(typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches)) return 'App';
  return null;
}

/** Facebook / Messenger / Instagram, мөн Line, KakaoTalk. Банкны WebView энд орохгүй. */
export function socialInAppName(ua: string): string | null {
  if (/FB_IAB|FBAN|FBAV|FB4A|FBIOS/i.test(ua)) return /Messenger|Orca/i.test(ua) ? 'Messenger' : 'Facebook';
  if (/Messenger/i.test(ua)) return 'Messenger';
  if (/Instagram/i.test(ua)) return 'Instagram';
  if (/Line\//i.test(ua)) return 'Line';
  if (/KAKAOTALK/i.test(ua)) return 'KakaoTalk';
  return null;
}

/**
 * Android Chrome руу гаргах intent.
 * intent://хост+зам+query#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=<анхны хаяг>;end
 */
export function chromeIntentUrl(href: string): string {
  const u = new URL(href);
  return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(href)};end`;
}

/**
 * Үндсэн хөтөч рүү автоматаар гаргах апп доторх хөтчүүд:
 * сошиал (Messenger, Facebook, Instagram, Line, KakaoTalk) + Google апп/Lens (QR), Telegram, TikTok.
 * Банкны апп зэрэг ерөнхий WebView энд орохгүй (QPay-ийн урсгалыг эвдэхгүйн тулд).
 */
export function autoOpenAppName(ua: string): string | null {
  const social = socialInAppName(ua);
  if (social) return social;
  if (/GSA\//.test(ua)) return 'Google';
  if (/Telegram/i.test(ua)) return 'Telegram';
  if (/musical_ly|BytedanceWebview|TikTok/i.test(ua)) return 'TikTok';
  return null;
}

/** iPhone/iPad-ийн iOS үндсэн хувилбар (ж: 17). Олдохгүй бол 0. */
export function iosMajorVersion(ua: string): number {
  const m = ua.match(/(?:iPhone|iPad|iPod)[^)]*?OS (\d+)[_.]/);
  return m ? Number(m[1]) : 0;
}

/** QPay-ийн буцах хуудас, киоск, дэлгэцийн горимыг автоматаар бүү соль. */
export function shouldAutoOpenChrome(opts: { ua: string; pathname: string; search: string; alreadyTried: boolean }): boolean {
  if (opts.alreadyTried) return false;
  if (new URLSearchParams(opts.search).get('stay') === '1') return false;
  const android = /Android/i.test(opts.ua);
  // iPhone: iOS 17+ → Safari (x-safari-https), iOS 16- → Chrome (googlechromes://, суулгасан бол)
  const ios = /iPhone|iPad|iPod/i.test(opts.ua);
  if (!android && !ios) return false;
  if (!autoOpenAppName(opts.ua)) return false;
  // Баримт, санал, бүүт, «Миний худалдан авалт» дээр QPay-ээс буцаж ирсэн төлбөрийг энэ хөтөч дээр нь шалгана.
  if (/^\/(?:receipt|offer|booth|my-purchases)(?:\/|$)/.test(opts.pathname)) return false;
  if (/^\/album\/[^/]+\/(?:kiosk|screen)\/?$/.test(opts.pathname)) return false;
  return true;
}

/** Android: одоогийн хуудсыг Chrome-д нээх intent холбоос */
export function openInBrowserUrl(href = typeof location !== 'undefined' ? location.href : ''): string {
  return chromeIntentUrl(href);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* зөвшөөрөлгүй, эсвэл http */ }
  try {
    if (typeof document === 'undefined') return false;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '0';
    ta.style.width = '1px';
    ta.style.height = '1px';
    ta.style.padding = '0';
    ta.style.border = 'none';
    ta.style.outline = 'none';
    ta.style.boxShadow = 'none';
    ta.style.background = 'transparent';
    ta.style.fontSize = '16px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, ta.value.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}

export type SaveResult = 'shared' | 'downloaded' | 'manual' | 'cancelled';

/**
 * Компьютер: мэдрэгчгүй, эсвэл iOS/Android биш.
 * Утас (мэдрэгчтэй iPhone/Android) хуваалцах цонх / дараалсан таталт хэвээр.
 */
export function wantsDirectDownload(input: { ios: boolean; android: boolean; touch: boolean }): boolean {
  return !input.touch || (!input.ios && !input.android);
}

export function isDesktopDownload(): boolean {
  const touch = typeof navigator !== 'undefined' && (
    (navigator.maxTouchPoints || 0) > 0
    || (typeof window !== 'undefined' && 'ontouchstart' in window)
  );
  return wantsDirectDownload({ ios: isIOS, android: isAndroid, touch });
}

/** «Zuragchin-<цомог>.zip» — Windows-ийн хориотой тэмдэггүй. */
export function desktopZipName(albumName: string): string {
  const clean = (albumName || 'album').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim() || 'album';
  return `Zuragchin-${clean}.zip`;
}

function uniqueZipEntry(name: string, used: Set<string>): string {
  const clean = name.replace(/[\\/]/g, '_').trim() || 'zurag.jpg';
  if (!used.has(clean)) {
    used.add(clean);
    return clean;
  }
  const dot = clean.lastIndexOf('.');
  const stem = dot > 0 ? clean.slice(0, dot) : clean;
  const ext = dot > 0 ? clean.slice(dot) : '';
  let i = 2;
  let next = `${stem}-${i}${ext}`;
  while (used.has(next)) {
    i += 1;
    next = `${stem}-${i}${ext}`;
  }
  used.add(next);
  return next;
}

/** JPEG аль хэдийн шахагдсан тул ZIP дотор дахин шахахгүй. */
export async function zipFiles(files: File[]): Promise<Blob> {
  const { zipSync } = await import('fflate');
  const entries: Record<string, Uint8Array> = {};
  const used = new Set<string>();
  for (const file of files) {
    entries[uniqueZipEntry(file.name, used)] = new Uint8Array(await file.arrayBuffer());
  }
  const zipped = zipSync(entries, { level: 0 });
  return new Blob([zipped], { type: 'application/zip' });
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 120000);
}

/**
 * Компьютер: нэг файл бол өөрөө нь, хэд хэд бол нэг ZIP. navigator.share дуудахгүй.
 * Буцаах утга нь татсан файлын нэр.
 */
export async function saveDesktopFiles(files: File[], albumName: string): Promise<string> {
  if (files.length === 1) {
    triggerBlobDownload(files[0], files[0].name);
    return files[0].name;
  }
  const name = desktopZipName(albumName);
  triggerBlobDownload(await zipFiles(files), name);
  return name;
}

/** Хөтөч галерей рүү чимээгүй бичиж чадахгүй. Файлаар хуваалцах боломжтой бол нэг цонхоор хадгална. */
export function canShareFiles(files: File[]): boolean {
  if (!files.length || typeof navigator === 'undefined' || !('share' in navigator)) return false;
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  try { return !!nav.canShare?.({ files }); } catch { return false; }
}

/** Нэг товч дарахад хадгалах зургийн тоо (iPhone-ы хуваалцах цонх, Android-ын олон таталтын хязгаар) */
export const SAVE_CHUNK = 10;

export function chunkList<T>(list: T[], size = SAVE_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/**
 * Товч дарсны «идэвх» хэвээр байна уу. Олон зураг бэлдэхэд хэдэн секунд болдог тул идэвх алдагдаж,
 * хөтөч хуваалцах цонх / олон таталтыг хаадаг. API дэмжихгүй хуучин хөтөч дээр false (товчоор хадгална).
 */
export function activationAlive(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
  return !!ua?.isActive;
}

/**
 * Утасны «Save Image / Хадгалах» цонх. Олон зургийг нэг хуваалцалтаар.
 * Дэмжихгүй бол файл таталт руу буцна. Цуцалсан бол татсан гэж тэмдэглэхгүй.
 * 'blocked' — товч дарсны идэвх алдагдсан (дахин товч дарж хадгална).
 */
export async function saveFilesToGallery(files: File[]): Promise<'shared' | 'downloaded' | 'cancelled' | 'blocked'> {
  if (!files.length) return 'downloaded';
  // Хуваалцах цонх зөвхөн iPhone. Android дараалан татна. Компьютер (Windows Share гэх мэт) энд орохгүй.
  if (isIOS && canShareFiles(files)) {
    try {
      await navigator.share({ files });
      return 'shared';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
      if (e instanceof DOMException && e.name === 'NotAllowedError') return 'blocked';
    }
  }
  for (const file of files) {
    const href = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = href;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 120000);
    // Хэт ойр дараалсан таталтыг хөтөч алгасдаг
    await new Promise(r => setTimeout(r, 700));
  }
  return 'downloaded';
}

/**
 * Зургийг утсанд хадгална:
 *  - iPhone/Android-ийн хөтөч хуваалцах цонхыг дэмжвэл → «Зураг хадгалах / Галерейд хадгалах»
 *  - эс бөгөөс файлаар татна (Android: Downloads → Галерейд харагдана)
 *  - апп доторх хөтөч бол 'manual' — зургийг томоор харуулж «удаан дарж хадгалах» заавар өгнө
 */
export async function saveImageToDevice(
  url: string, filename: string, transform?: (blob: Blob) => Promise<Blob>,
): Promise<{ result: SaveResult; blobUrl?: string }> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Зураг татаж чадсангүй');
  let blob = await res.blob();
  if (transform) blob = await transform(blob);
  const name = /\.(jpe?g|png|webp)$/i.test(filename) ? filename : `${filename}.jpg`;
  const blobUrl = URL.createObjectURL(blob);

  if (inAppBrowserName()) return { result: 'manual', blobUrl };

  try {
    const file = new File([blob], name, { type: blob.type || 'image/jpeg' });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (isIOS && nav.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] });
      return { result: 'shared', blobUrl };
    }
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return { result: 'cancelled', blobUrl };
  }

  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  return { result: 'downloaded', blobUrl };
}

/**
 * Видеог (MP4) утас / компьютерт хадгална.
 *  - iPhone: хуваалцах цонх → «Save Video / Видео хадгалах» → Photos
 *  - Android, компьютер: .mp4 файлаар татна
 *  - Messenger/Facebook доторх хөтөч эсвэл татаж чадаагүй үед: видеог шинэ табд нээнэ (⋮ → Татах / удаан дарж хадгалах)
 * Анхаар: saveImageToDevice-ийг видеонд бүү ашигла — файлын нэрийг .jpg болгож эвдэрдэг байсан.
 */
export async function saveVideoToDevice(url: string, filename: string): Promise<SaveResult> {
  const name = /\.mp4$/i.test(filename) ? filename : `${filename}.mp4`;
  if (inAppBrowserName()) {
    window.open(url, '_blank');
    return 'manual';
  }
  let blob: Blob;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    blob = await res.blob();
  } catch {
    // CORS / сүлжээний алдаа — видеог шууд нээж хэрэглэгч өөрөө хадгална
    window.open(url, '_blank');
    return 'manual';
  }
  const file = new File([blob], name, { type: 'video/mp4' });

  if (isIOS) {
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    try {
      if (nav.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
        return 'shared';
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'shared';
    }
  }

  const blobUrl = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  return 'downloaded';
}

/** iPhone: Chrome апп суулгасан бол түүгээр нээх холбоос (iOS 16 ба доош Safari-г шууд нээх арга байхгүй) */
export function openInChromeIosUrl(href = typeof location !== 'undefined' ? location.href : ''): string {
  return href.replace(/^https:\/\//, 'googlechromes://').replace(/^http:\/\//, 'googlechrome://');
}

/** iPhone (iOS 17+): апп доторх хөтчөөс Safari-г нээх холбоос */
export function openInSafariUrl(href = typeof location !== 'undefined' ? location.href : ''): string {
  return href.replace(/^https:\/\//, 'x-safari-https://').replace(/^http:\/\//, 'x-safari-http://');
}

const AUTO_KEY = 'zuragchin_iab_auto';

/**
 * Апп доторх хөтчөөр орсон бол нэг удаа автоматаар Chrome (Android) / Safari (iOS 17+) руу шилжүүлэхийг оролдоно.
 * Шилжиж чадвал true буцаана (оролдлого хийсэн). ?stay=1 параметртэй бол оролдохгүй.
 */
export function tryAutoOpenInBrowser(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  let already = false;
  try { already = !!sessionStorage.getItem(AUTO_KEY); } catch { /* хувийн горим */ }
  if (!shouldAutoOpenChrome({ ua, pathname: location.pathname, search: location.search, alreadyTried: already })) return false;
  try { sessionStorage.setItem(AUTO_KEY, '1'); } catch { /* хувийн горим */ }
  location.href = /Android/i.test(ua) ? openInBrowserUrl()
    : iosMajorVersion(ua) >= 17 ? openInSafariUrl() : openInChromeIosUrl();
  return true;
}
