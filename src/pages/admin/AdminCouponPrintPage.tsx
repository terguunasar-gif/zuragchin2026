import { useEffect, useMemo, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../lib/supabase';
import BrandMark from '../../components/BrandMark';

interface Theme {
  id: string;
  name: string;
  colors: { bg?: string; accent?: string; accent2?: string; text?: string; muted?: string };
  background_art: string;
  headline: string;
  subtext: string;
  icon: string;
}

interface CouponRow {
  code: string;
  label: string;
  status: string;
  expires_at: string | null;
  theme_id: string | null;
  batch_id: string | null;
}

const PRINT_CSS = `
@page { size: A4 portrait; margin: 0; }
html, body { margin: 0; background: #fff; }
.coupon-print, .coupon-print * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.coupon-toolbar { padding: 12px 16px; font-family: sans-serif; }
.coupon-sheet {
  width: 210mm;
  height: 297mm;
  display: grid;
  grid-template-columns: 105mm 105mm;
  grid-template-rows: repeat(4, 74.25mm);
  page-break-after: always;
  break-after: page;
  overflow: hidden;
}
.coupon-sheet:last-child { page-break-after: auto; break-after: auto; }
.coupon-card {
  box-sizing: border-box;
  width: 105mm;
  height: 74.25mm;
  border: 0.25mm dashed rgba(255,255,255,0.45);
  padding: 5mm 5mm;
  display: grid;
  grid-template-columns: 1fr 36mm;
  gap: 3.5mm;
  align-items: center;
  overflow: hidden;
  position: relative;
  font-family: "Segoe UI", sans-serif;
}
.coupon-card::before {
  content: "";
  position: absolute;
  left: 0; right: 0; top: 0;
  height: 1.6mm;
  background: linear-gradient(90deg, #fb7185, #f59e0b);
}
.coupon-brand { display: flex; align-items: center; gap: 2mm; }
.coupon-brand span { font-weight: 800; font-size: 11px; letter-spacing: -0.02em; }
.coupon-year { position: absolute; right: 44mm; top: 5mm; font-weight: 900; font-size: 18px; letter-spacing: 0.04em; }
.coupon-headline { margin: 3mm 0 1.4mm; font-size: 13px; line-height: 1.25; font-weight: 800; }
.coupon-how { margin: 0; font-size: 9.5px; line-height: 1.3; }
.coupon-code { margin: 3mm 0 0; font-family: ui-monospace, monospace; font-size: 15px; letter-spacing: 0.16em; font-weight: 800; }
.coupon-meta { margin: 0.6mm 0 0; font-size: 8px; }
.coupon-qr {
  align-self: center;
  background: #fff;
  border-radius: 3mm;
  padding: 1.6mm;
  width: 36mm;
  height: 36mm;
  box-sizing: border-box;
}
.coupon-qr img { width: 100%; height: 100%; display: block; }
.coupon-spark { position: absolute; width: 1.4mm; height: 1.4mm; border-radius: 50%; opacity: 0.9; }
@media print {
  .coupon-toolbar { display: none; }
  body { background: #fff; }
}
`;

function chunk<T>(items: T[], size: number): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += size) pages.push(items.slice(i, i + size));
  return pages;
}

function formatExpiry(value: string | null): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `Хүчинтэй: ${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

export default function AdminCouponPrintPage() {
  const { profile, loading } = useAuth();
  const [params] = useSearchParams();
  const batchId = params.get('batch') || '';
  const [rows, setRows] = useState<(CouponRow & { qr: string })[]>([]);
  const [themes, setThemes] = useState<Theme[]>([]);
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
        body: JSON.stringify(batchId ? { batchId } : {}),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setError(body?.error || 'Уншиж чадсангүй'); return; }
      setThemes((body.themes ?? []) as Theme[]);
      const coupons = ((body.coupons ?? []) as CouponRow[]).filter(c => c.status !== 'redeemed');
      const withQr = [];
      for (const c of coupons) {
        const qr = await QRCode.toDataURL(`https://www.zuragchin.mn/ai-video?coupon=${c.code}`, { margin: 0, width: 240 });
        withQr.push({ ...c, qr });
      }
      setRows(withQr);
    })().catch(e => setError(e instanceof Error ? e.message : 'Алдаа'));
  }, [profile, batchId]);

  const pages = useMemo(() => chunk(rows, 8), [rows]);
  const themeById = useMemo(() => new Map(themes.map(t => [t.id, t])), [themes]);

  if (loading) return <p className="p-8">Ачаалж байна…</p>;
  if (!profile?.role?.includes('super_admin')) return <Navigate to="/dashboard" replace />;

  return (
    <div className="coupon-print">
      <style>{PRINT_CSS}</style>
      <div className="coupon-toolbar">
        <button type="button" onClick={() => window.print()}>Хэвлэх</button>
        <span style={{ marginLeft: 12 }}>{rows.length} купон · {pages.length} хуудас</span>
      </div>
      {error && <p style={{ color: '#b91c1c', padding: 16 }}>{error}</p>}
      {pages.map((page, pageIndex) => (
        <section className="coupon-sheet" key={pageIndex}>
          {page.map(row => {
            const theme = themeById.get(row.theme_id || 'ny-2027') || themes[0];
            const bg = theme?.colors?.bg || '#0b0b0b';
            const accent = theme?.colors?.accent || '#f5c451';
            const text = theme?.colors?.text || '#fff7ed';
            const muted = theme?.colors?.muted || '#d6d3d1';
            return (
              <article key={row.code} className="coupon-card" style={{ background: bg, color: text }}>
                {theme?.background_art === 'fireworks' && (
                  <>
                    <i className="coupon-spark" style={{ left: '18mm', top: '8mm', background: accent }} />
                    <i className="coupon-spark" style={{ left: '28mm', top: '5mm', background: '#fb7185' }} />
                    <i className="coupon-spark" style={{ left: '8mm', top: '16mm', background: accent }} />
                  </>
                )}
                {theme?.background_art === 'moon' && (
                  <i className="coupon-spark" style={{ left: '22mm', top: '6mm', width: '6mm', height: '6mm', background: accent }} />
                )}
                <div>
                  <div className="coupon-brand">
                    <BrandMark className="w-6 h-6" />
                    <span>Zuragchin<span style={{ color: accent }}>.mn</span></span>
                  </div>
                  <p className="coupon-headline">{theme?.headline || row.label}</p>
                  <p className="coupon-how" style={{ color: muted }}>{theme?.subtext || 'Камераар QR уншуулаад зурагаа оруулаарай'}</p>
                  <p className="coupon-code" style={{ color: accent }}>{row.code}</p>
                  {formatExpiry(row.expires_at) && <p className="coupon-meta" style={{ color: muted }}>{formatExpiry(row.expires_at)}</p>}
                  <p className="coupon-meta" style={{ color: muted }}>zuragchin.mn</p>
                </div>
                <div>
                  <div className="coupon-year" style={{ color: accent }}>{theme?.icon || '2027'}</div>
                  <div className="coupon-qr"><img src={row.qr} alt="" /></div>
                </div>
              </article>
            );
          })}
        </section>
      ))}
    </div>
  );
}
