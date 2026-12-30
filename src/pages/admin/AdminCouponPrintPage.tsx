import { useEffect, useMemo, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../lib/supabase';
import BrandMark from '../../components/BrandMark';

interface ThemeColors {
  bg?: string;
  accent?: string;
  accent2?: string;
  text?: string;
  muted?: string;
  gold?: string;
  orange?: string;
}

interface Theme {
  id: string;
  name: string;
  colors: ThemeColors;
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

const LIGHT_THEMES: Record<string, Theme> = {
  'ny-2027': {
    id: 'ny-2027',
    name: 'Шинэ жил 2027',
    colors: { bg: '#fffdf8', text: '#1c1917', muted: '#57534e', accent: '#b91c1c', accent2: '#166534', gold: '#b8860b', orange: '#ea580c' },
    background_art: 'christmas',
    headline: 'Шинэ жилийн бэлэг — 1 үнэгүй AI видео',
    subtext: 'Камераар QR уншуулаад зурагаа оруулаарай',
    icon: '2027',
  },
  'tsagaan-sar': {
    id: 'tsagaan-sar',
    name: 'Цагаан сар',
    colors: { bg: '#f7fbff', text: '#1e293b', muted: '#475569', accent: '#1d4ed8', accent2: '#0f766e', gold: '#b45309', orange: '#ea580c' },
    background_art: 'tsagaan',
    headline: 'Цагаан сарын бэлэг — 1 үнэгүй AI видео',
    subtext: 'Камераар QR уншуулаад зурагаа оруулаарай',
    icon: 'сар',
  },
};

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
  background: #fff;
}
.coupon-sheet:last-child { page-break-after: auto; break-after: auto; }
.coupon-card {
  box-sizing: border-box;
  width: 105mm;
  height: 74.25mm;
  border: 0.25mm dashed #a8a29e;
  padding: 4.6mm 4.8mm 4.2mm;
  display: grid;
  grid-template-columns: 1fr 34mm;
  gap: 2.5mm;
  align-items: center;
  overflow: hidden;
  position: relative;
  font-family: "Segoe UI", sans-serif;
  background-color: #fffdf8;
  background-image:
    radial-gradient(rgba(148, 163, 184, 0.28) 0.35px, transparent 0.55px),
    radial-gradient(rgba(203, 213, 225, 0.45) 0.45px, transparent 0.7px);
  background-size: 6.5mm 6.5mm, 10mm 10mm;
  background-position: 0 0, 3mm 4mm;
}
.coupon-card::before {
  content: "";
  position: absolute;
  left: 0; right: 0; top: 0;
  height: 1.1mm;
  background: linear-gradient(90deg, #b91c1c, #b8860b 55%, #ea580c);
}
.coupon-art { position: absolute; inset: 0; pointer-events: none; z-index: 0; }
.coupon-body, .coupon-side { position: relative; z-index: 1; }
.coupon-body { padding-bottom: 7mm; }
.coupon-brand { display: flex; align-items: center; gap: 1.8mm; }
.coupon-brand span { font-weight: 800; font-size: 11px; letter-spacing: -0.02em; color: #1c1917; }
.coupon-year {
  position: absolute;
  right: 38.5mm;
  top: 3.6mm;
  font-weight: 900;
  font-size: 16px;
  letter-spacing: 0.06em;
  color: #b8860b;
  z-index: 1;
}
.coupon-headline { margin: 2.4mm 0 1.1mm; font-size: 12.5px; line-height: 1.22; font-weight: 800; color: #1c1917; }
.coupon-how { margin: 0; font-size: 9px; line-height: 1.28; }
.coupon-code { margin: 2.4mm 0 0; font-family: ui-monospace, monospace; font-size: 15px; letter-spacing: 0.14em; font-weight: 800; }
.coupon-meta { margin: 0.5mm 0 0; font-size: 8px; }
.coupon-qr {
  align-self: center;
  background: #fff;
  border: 0.2mm solid #e7e5e4;
  border-radius: 2.4mm;
  padding: 2mm;
  width: 34mm;
  height: 34mm;
  box-sizing: border-box;
}
.coupon-qr img { width: 100%; height: 100%; display: block; }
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
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ulaanbaatar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
  return `Хүчинтэй: ${parts.replaceAll('-', '.')}`;
}

function resolveTheme(theme: Theme | undefined, themeId: string | null): Theme {
  const fallback = LIGHT_THEMES[themeId || 'ny-2027'] || LIGHT_THEMES['ny-2027'];
  if (!theme) return fallback;
  const light = LIGHT_THEMES[theme.id];
  if (!light) return theme;
  return {
    ...theme,
    colors: light.colors,
    background_art: light.background_art,
  };
}

function Snowflake({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} stroke="#94a3b8" strokeWidth="0.7" strokeLinecap="round" fill="none">
      <path d="M0 -4.2 V4.2 M-3.6 -2.1 L3.6 2.1 M-3.6 2.1 L3.6 -2.1" />
      <path d="M0 -4.2 L-1.1 -2.8 M0 -4.2 L1.1 -2.8 M0 4.2 L-1.1 2.8 M0 4.2 L1.1 2.8" />
    </g>
  );
}

function ChristmasArt() {
  return (
    <svg className="coupon-art" viewBox="0 0 105 74" aria-hidden="true">
      <path d="M2 8 C10 4, 16 11, 24 7 C30 4, 34 9, 40 6" fill="none" stroke="#166534" strokeWidth="1.1" strokeLinecap="round" />
      <path d="M8 8 l-2 3 M14 7 l1.4 3.2 M21 8 l-1.6 3 M28 6.5 l1.2 3" stroke="#166534" strokeWidth="0.8" strokeLinecap="round" />
      <path d="M44 3 v5.5" stroke="#b8860b" strokeWidth="0.5" />
      <circle cx="44" cy="10.4" r="2" fill="#b91c1c" />
      <path d="M42.8 8.9 h2.4" stroke="#b8860b" strokeWidth="0.6" />
      <path d="M50.5 3 v4.6" stroke="#b8860b" strokeWidth="0.5" />
      <circle cx="50.5" cy="9.2" r="1.6" fill="#166534" />
      <path d="M6 66 l5 -8 5 8 z" fill="#166534" />
      <path d="M7.2 60.5 l3.8 -6.2 3.8 6.2 z" fill="#15803d" />
      <path d="M8.4 55.4 l2.6 -4.4 2.6 4.4 z" fill="#166534" />
      <rect x="10.2" y="66" width="1.6" height="2.4" fill="#92400e" />
      <circle cx="11" cy="58.2" r="0.7" fill="#b91c1c" />
      <circle cx="12.4" cy="62.4" r="0.7" fill="#b8860b" />
      <path d="M4.2 5.2 C2.2 3.4, 1.2 6.4, 4.2 6.6 C7.2 6.4, 6.2 3.4, 4.2 5.2 Z" fill="#b91c1c" />
      <path d="M4.2 6.6 L2.6 9.2 M4.2 6.6 L5.8 9.2" stroke="#b91c1c" strokeWidth="0.7" strokeLinecap="round" />
      <circle cx="4.2" cy="6.2" r="0.55" fill="#b8860b" />
      <Snowflake x={48} y={8} s={0.7} />
      <Snowflake x={68} y={16} s={0.55} />
      <Snowflake x={18} y={18} s={0.5} />
      <circle cx="42" cy="14" r="0.45" fill="#b8860b" />
      <circle cx="54" cy="6.5" r="0.35" fill="#ea580c" />
      <circle cx="61" cy="12" r="0.4" fill="#b91c1c" />
    </svg>
  );
}

function TsagaanArt() {
  return (
    <svg className="coupon-art" viewBox="0 0 105 74" aria-hidden="true">
      <circle cx="90" cy="12" r="5.2" fill="none" stroke="#b45309" strokeWidth="0.8" />
      <circle cx="92.2" cy="11" r="4.2" fill="#f7fbff" />
      <path d="M4 66 h16" stroke="#1d4ed8" strokeWidth="0.7" />
      <path d="M6 66 v-6 h4 v6 M12 66 v-8 h4 v8" fill="none" stroke="#0f766e" strokeWidth="0.7" />
      <Snowflake x={22} y={10} s={0.6} />
      <Snowflake x={40} y={7} s={0.45} />
      <circle cx="30" cy="16" r="0.4" fill="#b45309" />
      <circle cx="48" cy="12" r="0.35" fill="#1d4ed8" />
    </svg>
  );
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
        const qr = await QRCode.toDataURL(`https://www.zuragchin.mn/ai-video?coupon=${c.code}`, { margin: 2, width: 280 });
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
            const theme = resolveTheme(themeById.get(row.theme_id || 'ny-2027'), row.theme_id);
            const colors = theme.colors;
            const codeColor = colors.accent || '#b91c1c';
            const gold = colors.gold || '#b8860b';
            const orange = colors.orange || '#ea580c';
            return (
              <article
                key={row.code}
                className="coupon-card"
                style={{ backgroundColor: colors.bg || '#fffdf8', color: colors.text || '#1c1917' }}
              >
                {theme.background_art === 'tsagaan' ? <TsagaanArt /> : <ChristmasArt />}
                <div className="coupon-year" style={{ color: gold }}>{theme.icon || '2027'}</div>
                <div className="coupon-body">
                  <div className="coupon-brand">
                    <BrandMark className="w-6 h-6" />
                    <span>Zuragchin<span style={{ color: orange }}>.mn</span></span>
                  </div>
                  <p className="coupon-headline">{theme.headline || row.label}</p>
                  <p className="coupon-how" style={{ color: colors.muted }}>{theme.subtext}</p>
                  <p className="coupon-code" style={{ color: codeColor }}>{row.code}</p>
                  {formatExpiry(row.expires_at) && <p className="coupon-meta" style={{ color: colors.muted }}>{formatExpiry(row.expires_at)}</p>}
                  <p className="coupon-meta" style={{ color: colors.muted }}>zuragchin.mn</p>
                </div>
                <div className="coupon-side">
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
