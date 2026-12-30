import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import QRCode from 'qrcode';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../lib/supabase';
import BrandMark from '../../components/BrandMark';

interface CouponRow { code: string; label: string; status: string }

export default function AdminCouponPrintPage() {
  const { profile, loading } = useAuth();
  const [rows, setRows] = useState<(CouponRow & { qr: string })[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!profile?.role?.includes('super_admin')) return;
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/album-video/public/admin-coupons/list`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setError(body?.error || 'Уншиж чадсангүй'); return; }
      const coupons = ((body.coupons ?? []) as CouponRow[]).filter(c => c.status !== 'redeemed').slice(0, 20);
      const withQr = [];
      for (const c of coupons) {
        const qr = await QRCode.toDataURL(`https://www.zuragchin.mn/ai-video?coupon=${c.code}`, { margin: 1, width: 180 });
        withQr.push({ ...c, qr });
      }
      setRows(withQr);
    })().catch(e => setError(e instanceof Error ? e.message : 'Алдаа'));
  }, [profile]);

  if (loading) return <p className="p-8">Ачаалж байна…</p>;
  if (!profile?.role?.includes('super_admin')) return <Navigate to="/dashboard" replace />;

  return (
    <div className="bg-white text-stone-950 min-h-screen p-6 print:p-0">
      <style>{`@page { size: A4; margin: 10mm; } @media print { button { display: none; } }`}</style>
      <button type="button" onClick={() => window.print()} className="mb-4 bg-stone-950 text-white rounded-xl px-4 py-2">Хэвлэх</button>
      {error && <p className="text-red-600">{error}</p>}
      <div className="grid grid-cols-2 gap-4">
        {rows.map(r => (
          <div key={r.code} className="border border-stone-300 rounded-2xl p-4 flex flex-col items-center text-center break-inside-avoid">
            <BrandMark className="w-10 h-10" />
            <p className="font-bold mt-2">Шинэ жилийн бэлэг — 1 үнэгүй AI видео</p>
            <img src={r.qr} alt="" className="w-32 h-32 mt-2" />
            <p className="font-mono text-lg tracking-widest mt-2">{r.code}</p>
            <p className="text-sm text-stone-500">zuragchin.mn</p>
          </div>
        ))}
      </div>
    </div>
  );
}
