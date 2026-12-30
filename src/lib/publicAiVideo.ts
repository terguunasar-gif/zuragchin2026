import { supabase } from './supabase';

const FN_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/album-video`;
const ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
const STORE = 'zuragchin.publicAiVideo';
const LIST = 'zuragchin.publicAiVideoOrders';

export interface PublicVideoOffer {
  enabled: boolean;
  price: number;
  title: string;
  slug: string;
  poster: string;
  overlays: boolean;
  couponEnabled?: boolean;
}

export interface PublicVideoState {
  orderId: string;
  key: string;
  status: string;
  amount: number;
  title: string;
  qrImage: string;
  qrText: string;
  urls: { name: string; description?: string; link: string; logo?: string }[];
  videoUrl: string;
  posterUrl?: string;
  videoExpiresAt?: string;
  shareId: string;
  shareUrl: string;
  canRetry: boolean;
  error: string;
  overlays: boolean;
  createdAt?: string;
  keepUntil?: string;
}

export interface SavedVideoOrder {
  orderId: string;
  key: string;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  const bearer = session?.access_token || ANON_KEY;
  const res = await fetch(`${FN_URL}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${bearer}`, apikey: ANON_KEY, 'Content-Type': 'application/json' },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.error) throw new Error(data?.error || `Алдаа (${res.status})`);
  return data as T;
}

export const publicAiVideoApi = {
  offer: (template = 'ny-2027') => call<PublicVideoOffer>(`/public/offer?template=${encodeURIComponent(template)}`),
  invoice: (image: string, templateSlug = 'ny-2027', couponCode = '') => call<PublicVideoState>('/public/invoice', {
    method: 'POST',
    body: JSON.stringify({ image, adultConfirmed: true, templateSlug, couponCode }),
  }),
  checkCoupon: (code: string, templateSlug = 'ny-2027') => call<{ ok: boolean }>('/public/coupon-check', {
    method: 'POST',
    body: JSON.stringify({ code, templateSlug }),
  }),
  status: (orderId: string, key: string) => call<PublicVideoState>('/public/status', {
    method: 'POST',
    body: JSON.stringify({ orderId, key }),
  }),
  retry: (orderId: string, key: string) => call<PublicVideoState>('/public/retry', {
    method: 'POST',
    body: JSON.stringify({ orderId, key }),
  }),
  mine: (orders: SavedVideoOrder[]) => call<{ videos: PublicVideoState[] }>('/public/my-videos', {
    method: 'POST',
    body: JSON.stringify({ orders }),
  }),
  saveContact: (orderId: string, key: string, email: string, phone: string) => call<{ ok: boolean }>('/public/save-contact', {
    method: 'POST',
    body: JSON.stringify({ orderId, key, email, phone }),
  }),
  recoverRequest: (email: string) => call<{ ok: boolean }>('/public/recover-request', {
    method: 'POST',
    body: JSON.stringify({ email }),
  }),
  recoverVideos: async (accessToken: string) => {
    const res = await fetch(`${FN_URL}/public/recover-videos`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, apikey: ANON_KEY, 'Content-Type': 'application/json' },
      body: '{}',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.error) throw new Error(data?.error || `Алдаа (${res.status})`);
    return data as { orders: SavedVideoOrder[] };
  },
};

export function listSavedVideoOrders(): SavedVideoOrder[] {
  try {
    const raw = localStorage.getItem(LIST) || sessionStorage.getItem(STORE);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedVideoOrder | SavedVideoOrder[];
    const list = Array.isArray(parsed) ? parsed : [parsed];
    const seen = new Set<string>();
    return list.filter(v => {
      if (!v?.orderId || !v?.key || seen.has(v.orderId)) return false;
      seen.add(v.orderId);
      return true;
    });
  } catch {
    return [];
  }
}

export function rememberPublicVideo(orderId: string, key: string) {
  try {
    const next = [{ orderId, key }, ...listSavedVideoOrders().filter(v => v.orderId !== orderId)].slice(0, 20);
    localStorage.setItem(LIST, JSON.stringify(next));
    localStorage.setItem(STORE, JSON.stringify({ orderId, key }));
    sessionStorage.setItem(STORE, JSON.stringify({ orderId, key }));
  } catch { /* ignore */ }
}

export function recallPublicVideo(): { orderId: string; key: string } | null {
  try {
    const raw = localStorage.getItem(STORE) || sessionStorage.getItem(STORE);
    if (raw) {
      const v = JSON.parse(raw) as { orderId?: string; key?: string };
      if (v.orderId && v.key) return { orderId: v.orderId, key: v.key };
    }
    return listSavedVideoOrders()[0] ?? null;
  } catch {
    return null;
  }
}

export function forgetPublicVideo() {
  try {
    localStorage.removeItem(STORE);
    sessionStorage.removeItem(STORE);
  } catch { /* ignore */ }
}

/** Зургийг 1280px хүртэл жижигрүүлж JPEG data URL болгоно. */
export function shrinkPhoto(file: File, maxEdge = 1280): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      URL.revokeObjectURL(url);
      if (!ctx) { reject(new Error('Зураг уншиж чадсангүй')); return; }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', 0.88));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Зураг уншиж чадсангүй')); };
    img.src = url;
  });
}
