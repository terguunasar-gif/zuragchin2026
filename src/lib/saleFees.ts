/**
 * Борлуулалтын шимтгэлийн хувь — supabase/functions/qpay/index.ts
 * дахь QPAY_FEE_RATE (0.01) ба PLATFORM_FEE_RATE (0.03)-тай ижил.
 *
 * Энд зөвхөн харуулахад ашиглана. Төлбөр, түрийвч, мөнгө татах логикийг
 * өөрчлөхгүй. Бодит хассан дүн purchases.qpay_fee_amount /
 * platform_fee_amount баганад байгаа. Татах боломжтой үлдэгдэл нь
 * request_payout-той адил: wallets.pending_balance + settled_balance.
 */

export const QPAY_FEE_RATE = 0.01;
export const PLATFORM_FEE_RATE = 0.03;

export function feePercentLabel(rate: number): string {
  const pct = Math.round(rate * 1000) / 10;
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1)}%`;
}

export const SITE_FEE_LABEL = `Сайтын шимтгэл ${feePercentLabel(PLATFORM_FEE_RATE)}`;
export const QPAY_FEE_LABEL = `QPay шимтгэл ${feePercentLabel(QPAY_FEE_RATE)}`;

export function formatTugrik(amount: number): string {
  return `₮${Math.round(amount).toLocaleString('en-US')}`;
}

function num(v: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** QPay webhook-той ижил: мөр бүрт 2 орон хүртэл тоймлоно. */
export function lineFee(gross: number, rate: number): number {
  return Math.round(num(gross) * rate * 100) / 100;
}

/**
 * Энгийн (AI биш) нэг борлуулалтын задаргаа.
 * Цомгийн эзэн өөрөө зурагчин бол түүнд очих дүн = pool + owner = gross − QPay − сайт.
 */
export function splitStandardSale(price: number, ownerCommission = 0.1) {
  const gross = num(price);
  const qpay = lineFee(gross, QPAY_FEE_RATE);
  const platform = lineFee(gross, PLATFORM_FEE_RATE);
  const owner = lineFee(gross, ownerCommission);
  const pool = gross - qpay - platform - owner;
  return { qpay, platform, owner, pool, toOwnerPhotographer: pool + owner };
}

export interface FeeTotals {
  sales: number;
  gross: number;
  siteFee: number;
  qpayFee: number;
  /** Энэ харагдацад хамаарах хүнд очих дүн. */
  toPerson: number;
  /** Нөгөө талын хувь (өөр зурагчин эсвэл цомгийн эзэн). */
  other: number;
}

export function emptyFees(): FeeTotals {
  return { sales: 0, gross: 0, siteFee: 0, qpayFee: 0, toPerson: 0, other: 0 };
}

export interface StoredSale {
  gross: number;
  qpay: number;
  platform: number;
  owner: number;
  photographerPool: number;
  photographerIsOwner: boolean;
}

/** 'photographer' = зурагчинд (эзэн нь өөрөө бол эзний хувийг нэмнэ). 'album-owner' = цомог үүсгэсэн хүнд. */
export type FeeAudience = 'photographer' | 'album-owner';

export function addSale(totals: FeeTotals, sale: StoredSale, who: FeeAudience): FeeTotals {
  const gross = num(sale.gross);
  const qpay = num(sale.qpay);
  const platform = num(sale.platform);
  const owner = num(sale.owner);
  const pool = num(sale.photographerPool);
  const samePerson = sale.photographerIsOwner;
  const toPerson = who === 'photographer'
    ? (samePerson ? pool + owner : pool)
    : (samePerson ? pool + owner : owner);
  const other = who === 'photographer'
    ? (samePerson ? 0 : owner)
    : (samePerson ? 0 : pool);
  return {
    sales: totals.sales + 1,
    gross: totals.gross + gross,
    siteFee: totals.siteFee + platform,
    qpayFee: totals.qpayFee + qpay,
    toPerson: totals.toPerson + toPerson,
    other: totals.other + other,
  };
}

export function addFees(a: FeeTotals, b: FeeTotals): FeeTotals {
  return {
    sales: a.sales + b.sales,
    gross: a.gross + b.gross,
    siteFee: a.siteFee + b.siteFee,
    qpayFee: a.qpayFee + b.qpayFee,
    toPerson: a.toPerson + b.toPerson,
    other: a.other + b.other,
  };
}

/** Олон мөрийн нийлбэр 3%-аас мэдэгдэхүйц зөрвөл (жишээ нь AI бүүт) тэмдэглэнэ. */
export function recordedSiteFeeDiffers(gross: number, siteFee: number): boolean {
  const g = num(gross);
  if (g <= 0) return false;
  return Math.abs(num(siteFee) / g - PLATFORM_FEE_RATE) > 0.005;
}

/** request_payout-той ижил: татах боломжтой = pending_balance + settled_balance. */
export function withdrawableBalance(wallet: { pending_balance?: number | null; settled_balance?: number | null } | null | undefined): number {
  return num(wallet?.pending_balance ?? 0) + num(wallet?.settled_balance ?? 0);
}

export function sumWithdrawable(rows: { pending_balance?: number | null; settled_balance?: number | null }[]): number {
  return rows.reduce((s, r) => s + withdrawableBalance(r), 0);
}

/**
 * Цомгийн мөрөнд харуулах шилжүүлэлт.
 * payout_requests нь цомогт биш, хэрэглэгчийн түрийвчинд холбогдоно.
 * Зурагчны pool болон эзний хувь хоёул тухайн хүний wallets мөрөнд ордог.
 *
 * Нэг цомог: Үлдэгдэл = энэ мөрийн «шилжүүлэх» − шилжүүлсэн.
 *   Түрийвчийн pending+settled-тэй таарвал тэрийг нь авна (жишээ нь 132480−97920=34560).
 * Олон цомог, шилжүүлэггүй: үлдэгдэл нь тухайн цомгийн дүн (нийлбэр нь түрийвч).
 * Олон цомог, шилжүүлэгтэй: таталтыг цомогт хуваахгүй. Шилжүүлсэн болон
 *   үлдэгдэл нь хүний нийт paid ба түрийвчийн үлдэгдэл (shared).
 */
export function rowPayout(input: {
  albumNet: number;
  paid: number;
  walletLeft: number;
  albumsForPerson: number;
}): { paid: number; remaining: number; shared: boolean } {
  const paid = num(input.paid);
  const albumNet = num(input.albumNet);
  const walletLeft = num(input.walletLeft);
  if (input.albumsForPerson <= 1) {
    const formula = albumNet - paid;
    const remaining = Math.abs(formula - walletLeft) < 1 ? walletLeft : formula;
    return { paid, remaining, shared: false };
  }
  if (paid <= 0) return { paid: 0, remaining: albumNet, shared: false };
  return { paid, remaining: walletLeft, shared: true };
}

/** paid = банкаар олгосон. pending = хүсэлт гаргасан, хараахан шилжүүлээгүй (approved орно). */
export function payoutBuckets(rows: { amount: number; status: string }[]): { paid: number; pending: number } {
  let paid = 0;
  let pending = 0;
  for (const r of rows) {
    const amount = num(r.amount);
    if (r.status === 'paid') paid += amount;
    else if (r.status === 'pending' || r.status === 'approved') pending += amount;
  }
  return { paid, pending };
}
