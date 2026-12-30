const KEY = 'zuragchin.aiVideoCoupon';

export function rememberCoupon(code: string) {
  const clean = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean) localStorage.setItem(KEY, clean);
  return clean;
}

export function recallCoupon(): string {
  try { return localStorage.getItem(KEY) || ''; } catch { return ''; }
}

export function forgetCoupon() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

const PHOTO_KEY = 'zuragchin.videoAlbumPhoto';

export function rememberAlbumPhoto(dataUrl: string) {
  sessionStorage.setItem(PHOTO_KEY, dataUrl);
}

export function takeAlbumPhoto(): string {
  try {
    const v = sessionStorage.getItem(PHOTO_KEY) || '';
    sessionStorage.removeItem(PHOTO_KEY);
    return v;
  } catch {
    return '';
  }
}
