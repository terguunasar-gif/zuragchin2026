/** Google OAuth буцах зам, нэр, алдааны цэвэр логик (Supabase дуудлагагүй). */

export function safeNext(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let path = raw;
  try { path = decodeURIComponent(raw); } catch { return null; }
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\') || path.includes('://')) return null;
  return path;
}

export function googleRedirectTo(origin: string, next: string | null | undefined): string {
  const dest = safeNext(next) ?? '/dashboard';
  const base = origin.replace(/\/$/, '');
  return `${base}/auth/callback?next=${encodeURIComponent(dest)}`;
}

export function googleDisplayName(meta: { full_name?: unknown; name?: unknown } | null | undefined): string {
  const full = typeof meta?.full_name === 'string' ? meta.full_name.trim() : '';
  const name = typeof meta?.name === 'string' ? meta.name.trim() : '';
  return full || name;
}

/** Нэр хоосон, эсвэл триггер имэйлийн эхний хэсгийг нэр болгосон бол Google нэрээр бөглөнө. */
export function shouldFillProfileName(current: string | null | undefined, email?: string | null): boolean {
  const n = (current ?? '').trim();
  if (!n) return true;
  const local = (email ?? '').split('@')[0]?.trim();
  return !!local && n.toLowerCase() === local.toLowerCase();
}

const PROVIDER_OFF = 'Google нэвтрэлт хараахан асаагүй байна. Supabase дээр Google провайдерыг асаагаад дахин оролдоно уу.';

export function oauthErrorMessage(raw: string | null | undefined): string {
  const msg = (raw ?? '').trim();
  const low = msg.toLowerCase();
  if (!msg) return 'Google-ээр нэвтэрч чадсангүй. Дахин оролдоно уу.';
  if (
    low.includes('not enabled')
    || low.includes('unsupported provider')
    || low.includes('provider is not')
    || low.includes('validation_failed')
  ) return PROVIDER_OFF;
  return msg;
}
