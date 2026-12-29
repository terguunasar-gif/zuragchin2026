// Хаан банкны аппыг нээх холбоос. Банкны API байхгүй — зөвхөн клиент тал.
//
// Одоогийн албан апп (Play Store, 2026-12-11 шинэчлэл, khanbank.com assetlinks):
//   package com.khanbank.retail
// Хуучин mn.slide.khaanbank / mn.slide.khanbank багц 2021 оны апп бөгөөд одоогийнх биш.
// iOS: App Store id 1555908766. QPay болон бусад төлбөрийн систем `khanbank://` схемыг ашигладаг.
// Гүйлгээний дүнг урьдчилан бөглөх нийтийн deep link байхгүй тул аппыг нээж, дансыг түр санах ойгоос буулгана.
//
// Android: Chrome зөвхөн BROWSABLE filter-тэй activity нээнэ. QPay-ийн баталгаажсан хаяг нь
// `khanbank://q` (хост `q`). `qPay_QRcode` параметр өгөхгүй — QR төлбөр эхлүүлэхгүй, аппыг нээнэ.
// Апп байхгүй бол S.browser_fallback_url Play Store руу явуулна.
// Компьютер дээр custom scheme ашиглахгүй. https://www.khanbank.com шинэ цонхонд нээгдэнэ.

export const KHAN_ANDROID_PACKAGE = 'com.khanbank.retail';
export const KHAN_PLAY_STORE = `https://play.google.com/store/apps/details?id=${KHAN_ANDROID_PACKAGE}`;
export const KHAN_APP_STORE = 'https://apps.apple.com/mn/app/khan-bank/id1555908766';
export const KHAN_WEB = 'https://www.khanbank.com';
export const KHAN_IOS_URL = 'khanbank://';

export type KhanOpenKind = 'android' | 'ios' | 'web';

export interface KhanOpenPlan {
  kind: KhanOpenKind;
  /** Товч дарахад нээгдэх хаяг. Android дээр intent, iOS дээр схем, компьютер дээр сайт. */
  href: string;
  /** Апп нээгдэхгүй үед. Компьютер дээр сайт өөрөө. */
  fallbackHref: string;
  /** Компьютер дээр шинэ цонх. Утас дээр тухайн цонхноос апп нээгдэнэ (Chrome intent жишээ). */
  newTab: boolean;
}

export function khanBankAndroidIntent(fallback = KHAN_PLAY_STORE): string {
  return `intent://q#Intent;scheme=khanbank;package=${KHAN_ANDROID_PACKAGE};S.browser_fallback_url=${encodeURIComponent(fallback)};end`;
}

export function khanBankOpenPlan(input: { android: boolean; ios: boolean }): KhanOpenPlan {
  if (input.android) {
    return { kind: 'android', href: khanBankAndroidIntent(), fallbackHref: KHAN_PLAY_STORE, newTab: false };
  }
  if (input.ios) {
    return { kind: 'ios', href: KHAN_IOS_URL, fallbackHref: KHAN_APP_STORE, newTab: false };
  }
  return { kind: 'web', href: KHAN_WEB, fallbackHref: KHAN_WEB, newTab: true };
}

/** Гүйлгээнд буулгах дүн: ₮, таслалгүй бүхэл тоо. 97920.00 → "97920". */
export function payoutAmountPlain(amount: number | string): string {
  const raw = typeof amount === 'number' ? String(amount) : String(amount ?? '');
  const n = Number(raw.replace(/[^\d.-]/g, ''));
  if (!Number.isFinite(n)) return '0';
  return String(Math.round(n));
}

/** Дансны дугаар: зөвхөн цифр. */
export function accountDigits(account: string | null | undefined): string {
  return String(account ?? '').replace(/\D/g, '');
}

export function shortPayoutId(id: string): string {
  const compact = String(id ?? '').replace(/-/g, '').trim();
  return (compact.slice(0, 8) || 'payout').toLowerCase();
}

/** Гүйлгээний утга. Нэхэмжлэлийн дугаар байвал Zuragchin ZRG-YYYYMMDD-NNNN. */
export function payoutTransferNote(payoutId: string, invoiceNumber?: string | null): string {
  const invoice = String(invoiceNumber ?? '').trim();
  if (invoice) return `Zuragchin ${invoice}`;
  return `Zuragchin таталт #${shortPayoutId(payoutId)}`;
}

/** request_payout RPC-ийн хариунаас нэхэмжлэлийн дугаар. Хуучин uuid хариуг хоосон гэж үзнэ. */
export function invoiceNumberFromPayoutRpc(data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  const value = (data as { invoice_number?: unknown }).invoice_number;
  return typeof value === 'string' ? value.trim() : '';
}

export function payoutIdFromRpc(data: unknown): string {
  if (typeof data === 'string') return data.trim();
  if (!data || typeof data !== 'object') return '';
  const value = (data as { id?: unknown }).id;
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * iOS: `khanbank://` апп байхгүй бол хуудсыг орхихгүй, алдааны цонх гаргаад үлдэнэ.
 * Хэсэг хугацааны дараа хуудас хэвээр харагдаж байвал апп нээгдээгүй гэж үзнэ.
 * Android дээр бүү дууд — intent шинэ цонхонд нээгдэх тул энэ хуудас харагдах хэвээр байна.
 */
export function watchKhanAppOpen(onStillHere: () => void, delayMs = 1500): () => void {
  const doc = typeof document === 'undefined' ? null : document;
  const win = typeof window === 'undefined' ? null : window;
  if (!doc || !win) return () => {};
  let settled = false;
  const onVis = () => { if (doc.visibilityState === 'hidden') settle(true); };
  const onPageHide = () => settle(true);
  const timer = win.setTimeout(() => settle(doc.visibilityState === 'hidden'), delayMs);
  function settle(appOpened: boolean) {
    if (settled) return;
    settled = true;
    win!.clearTimeout(timer);
    doc!.removeEventListener('visibilitychange', onVis);
    win!.removeEventListener('pagehide', onPageHide);
    if (!appOpened) onStillHere();
  }
  doc.addEventListener('visibilitychange', onVis);
  win.addEventListener('pagehide', onPageHide);
  return () => settle(true);
}
