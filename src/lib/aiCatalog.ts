// AI каталогийн селфи: эхлээд QPay, дараа нь HD. Үнэгүй жишээ байхгүй.
import { supabase } from './supabase';
import type { BankLink } from '../components/BankLinks';
import { addPurchaseHistory } from './purchaseHistory';

const FN_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ai-booth`;
const ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

const KEYS = 'aibooth.catalog.keys';
const LAST = 'aibooth.catalog.last';

export interface CatalogPreview {
  orderId: string;
  key: string;
  status: string;
  amount: number;
  templateId: string;
  templateName: string;
  hasHd?: boolean;
  attemptsLeft?: number;
  expiresAt?: string;
  qrImage?: string;
  qrText?: string;
  urls?: BankLink[];
  invoiceId?: string;
  error?: string;
  found?: boolean;
  alreadyDone?: boolean;
}

export interface CatalogInvoice {
  status: string;
  amount: number;
  invoiceId: string;
  orderId?: string;
  key?: string;
  hasHd?: boolean;
  qrImage: string;
  qrText: string;
  urls: BankLink[];
}

function readMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(KEYS);
    const parsed = raw ? JSON.parse(raw) as Record<string, string> : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function rememberCatalogKey(orderId: string, key: string) {
  if (!orderId || !key) return;
  const map = readMap();
  map[orderId] = key;
  try { localStorage.setItem(KEYS, JSON.stringify(map)); } catch { /* хувийн цонх */ }
}

export function recallCatalogKey(orderId: string): string {
  return readMap()[orderId] ?? '';
}

export function rememberCatalogLast(templateId: string, orderId: string) {
  try { sessionStorage.setItem(LAST, JSON.stringify({ templateId, orderId })); } catch { /* */ }
}

export function recallCatalogLast(templateId: string): string {
  try {
    const raw = sessionStorage.getItem(LAST);
    if (!raw) return '';
    const parsed = JSON.parse(raw) as { templateId?: string; orderId?: string };
    return parsed.templateId === templateId ? (parsed.orderId ?? '') : '';
  } catch {
    return '';
  }
}

export function catalogLoginPath(templateId: string): string {
  const next = `/ai-booth?t=${encodeURIComponent(templateId)}`;
  return `/auth/login?next=${encodeURIComponent(next)}`;
}

export function isCatalogAlbum(albumId: string): boolean {
  return albumId.startsWith('ai-catalog:');
}

export function catalogOrderIdFromAlbum(albumId: string): string {
  return albumId.startsWith('ai-catalog:') ? albumId.slice('ai-catalog:'.length) : '';
}

async function authHeader(): Promise<Record<string, string>> {
  const { data: { session } } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
  const token = session?.access_token;
  return {
    Authorization: `Bearer ${token || ANON_KEY}`,
    apikey: ANON_KEY,
    'Content-Type': 'application/json',
  };
}

async function call<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${FN_URL}${path}`, {
    method: 'POST',
    headers: await authHeader(),
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || (data && typeof data === 'object' && 'error' in data && (data as { error?: string }).error)) {
    const err = (data as { error?: string }).error || '';
    // Хуучин ai-booth функц шинэ замыг «Not found» гэж буцаана. Захиалга олдохгүй бол монгол текст ирнэ.
    if (res.status === 404 && (!err || err === 'Not found')) {
      throw new Error('AI үйлчилгээ шинэчлэгдээгүй байна. Дараа дахин оролдоно уу.');
    }
    throw new Error(err || `Алдаа (${res.status})`);
  }
  return data as T;
}

export function openCatalogOrder(templateId: string): Promise<CatalogPreview> {
  return call<CatalogPreview>('/catalog/open', { templateId });
}

export function fetchCatalogStatus(orderId: string, key: string): Promise<CatalogPreview> {
  return call<CatalogPreview>('/catalog/status', { orderId, key });
}

export function createCatalogInvoice(templateId: string, another = false): Promise<CatalogInvoice & CatalogPreview> {
  return call<CatalogInvoice & CatalogPreview>('/catalog/invoice', { templateId, licenseAccepted: true, another });
}

export function generateCatalogImage(orderId: string, templateId: string, image: string): Promise<CatalogPreview> {
  return call<CatalogPreview>('/catalog/generate', { orderId, templateId, image });
}

export async function downloadCatalogHd(orderId: string, key: string): Promise<{ blob: Blob; filename: string }> {
  const data = await call<{ downloadUrl: string; filename: string }>('/catalog/download', { orderId, key });
  if (!data.downloadUrl) throw new Error('Зураг олдсонгүй');
  const res = await fetch(data.downloadUrl);
  if (!res.ok) throw new Error('Зураг татаж чадсангүй');
  const blob = await res.blob();
  return { blob, filename: data.filename || 'zuragchin-ai.jpg' };
}

export function rememberCatalogPurchase(p: { invoiceId: string; orderId: string; templateName: string; amount: number }) {
  if (!p.invoiceId || !p.orderId) return;
  addPurchaseHistory({
    invoiceId: p.invoiceId,
    albumId: `ai-catalog:${p.orderId}`,
    albumName: p.templateName || 'AI зураг',
    albumLink: `/ai-booth?order=${p.orderId}`,
    total: p.amount,
    downloads: 1,
    prints: 0,
    buyerName: '',
    paidAt: new Date().toISOString(),
  });
}
