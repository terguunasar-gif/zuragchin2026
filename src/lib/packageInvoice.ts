import type { BankLink } from '../components/BankLinks';
import { supabase } from './supabase';

const QPAY_FN_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/qpay`;
const ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

export interface PackageInvoice {
  invoiceId: string;
  qrImage: string;
  urls: BankLink[];
  amount: number;
}

/** «Үнэгүй хуваалцах» багцын QPay нэхэмжлэх — идэвхжүүлэх хуудастай ижил `/package-invoice`. */
export async function createPackageInvoice(albumId: string, packageCode: string): Promise<PackageInvoice> {
  const { data: { session } } = await supabase.auth.getSession();
  const res = await fetch(`${QPAY_FN_URL}/package-invoice`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session?.access_token ?? ''}`,
      apikey: ANON_KEY,
    },
    body: JSON.stringify({ albumId, packageCode }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.invoiceId) throw new Error(data?.error || 'QPay');
  return {
    invoiceId: String(data.invoiceId),
    qrImage: String(data.qrImage ?? ''),
    urls: (data.urls ?? []) as BankLink[],
    amount: Number(data.amount),
  };
}

export async function packageInvoicePaid(invoiceId: string): Promise<boolean> {
  const r = await fetch(`${QPAY_FN_URL}/check-package/${invoiceId}`, {
    headers: { Authorization: `Bearer ${ANON_KEY}`, apikey: ANON_KEY },
  });
  const data = await r.json().catch(() => ({}));
  return !!data?.isPaid;
}

export async function activateFreeTrial(albumId: string): Promise<void> {
  const { error } = await supabase.rpc('activate_free_trial', { p_album_id: albumId });
  if (error) throw new Error(error.message);
}
