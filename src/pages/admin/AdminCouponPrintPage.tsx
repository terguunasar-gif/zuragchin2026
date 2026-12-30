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
    colors: { bg: '#fbf6e3', text: '#1c1917', muted: '#57534e', accent: '#b42318', accent2: '#1f4d32', gold: '#c4a15a', orange: '#ea580c' },
    background_art: 'christmas',
    headline: 'МЭНДЧИЛГЭЭНИЙ ВИДЕО',
    subtext: 'Камераар QR уншуулаад зургаа оруулаарай',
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
  overflow: hidden;
  position: relative;
}
.coupon-card.tsagaan {
  border: 0.25mm dashed #a8a29e;
  padding: 4.6mm 4.8mm 4.2mm;
  display: grid;
  grid-template-columns: 1fr 34mm;
  gap: 2.5mm;
  align-items: center;
  font-family: "Segoe UI", sans-serif;
  background-color: #f7fbff;
}
.coupon-art { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 0; }
.coupon-body, .coupon-side { position: relative; z-index: 1; }
.coupon-brand { display: flex; align-items: center; gap: 1.8mm; }
.coupon-brand span { font-weight: 800; font-size: 11px; color: #1c1917; }
.coupon-headline { margin: 2.4mm 0 1.1mm; font-size: 12.5px; line-height: 1.22; font-weight: 800; }
.coupon-how { margin: 0; font-size: 9px; line-height: 1.28; }
.coupon-code { margin: 2.4mm 0 0; font-family: ui-monospace, monospace; font-size: 15px; letter-spacing: 0.14em; font-weight: 800; }
.coupon-meta { margin: 0.5mm 0 0; font-size: 8px; }
.coupon-qr {
  background: #fff;
  border-radius: 2.4mm;
  padding: 2mm;
  width: 34mm;
  height: 34mm;
  box-sizing: border-box;
}
.coupon-qr img { width: 100%; height: 100%; display: block; }

.coupon-card.ny {
  border: 0.25mm dashed #cbbfae;
  background: #fbf6e3;
  font-family: "Segoe UI", "Noto Sans", sans-serif;
  color: #1c1917;
}
.ny-frame {
  position: absolute;
  inset: 2.1mm;
  border: 0.32mm solid #c4a15a;
  pointer-events: none;
  z-index: 1;
}
.ny-frame::after {
  content: "";
  position: absolute;
  inset: 0.65mm;
  border: 0.16mm solid #d7bc78;
}
.ny-year {
  position: absolute;
  top: 4.4mm;
  right: 5.2mm;
  font-family: "Playfair Display", "Noto Serif", "Times New Roman", serif;
  font-weight: 700;
  font-size: 16px;
  letter-spacing: 0.04em;
  color: #c4a15a;
  z-index: 3;
  line-height: 1;
  text-shadow: 0 0.2mm 0 #f6e7c1;
}
.ny-brand-top {
  position: absolute;
  top: 4.2mm;
  left: 5mm;
  display: flex;
  align-items: center;
  gap: 1.4mm;
  z-index: 3;
}
.ny-brand-top span { font-weight: 800; font-size: 10px; color: #1c1917; }
.ny-main {
  position: absolute;
  left: 4.6mm;
  right: 4.4mm;
  top: 12.6mm;
  bottom: 5.2mm;
  display: grid;
  grid-template-columns: 24mm 1fr;
  gap: 2.4mm;
  z-index: 2;
}
.ny-poster {
  width: 24mm;
  height: 42mm;
  object-fit: cover;
  border-radius: 1.4mm;
  display: block;
  background: #111;
}
.ny-poster-cap { margin: 0.6mm 0 0; text-align: center; font-size: 6.4px; color: #6b6258; }
.ny-kicker {
  margin: 0;
  font-size: 10.4px;
  line-height: 1.12;
  font-weight: 800;
  color: #1f4d32;
}
.ny-title {
  margin: 0.2mm 0 0;
  font-size: 11px;
  line-height: 1.12;
  font-weight: 800;
  color: #b42318;
}
.ny-ribbon {
  position: relative;
  display: inline-block;
  margin-top: 1.4mm;
  padding: 0.7mm 3.2mm 0.7mm 0;
  border-top: 0.28mm solid #c4a15a;
  border-bottom: 0.28mm solid #c4a15a;
  color: #3f3a32;
  font-size: 7.6px;
  line-height: 1.2;
  font-weight: 700;
  white-space: nowrap;
}
.ny-ribbon::after {
  content: "";
  position: absolute;
  right: -1.5mm;
  top: 50%;
  width: 2.2mm;
  height: 2.2mm;
  margin-top: -1.1mm;
  border-top: 0.28mm solid #c4a15a;
  border-right: 0.28mm solid #c4a15a;
  transform: rotate(45deg);
  background: #fbf6e3;
}
.ny-how { margin: 1.1mm 0 0; font-size: 7.2px; line-height: 1.25; color: #57534e; }
.ny-code-row { display: flex; align-items: center; gap: 2mm; margin-top: 1.4mm; }
.ny-code-col { min-width: 0; }
.ny-ticket {
  min-width: 30mm;
  padding: 1.2mm 2.6mm 1.1mm;
  border: 0.35mm solid #c4a15a;
  border-radius: 1.6mm;
  background:
    radial-gradient(circle at 0 50%, #fbf6e3 1.1mm, transparent 1.2mm),
    radial-gradient(circle at 100% 50%, #fbf6e3 1.1mm, transparent 1.2mm),
    #fbf6e3;
  box-shadow: inset 0 0 0 0.15mm #e4d3a4;
}
.ny-ticket b {
  display: block;
  color: #b42318;
  font-family: ui-monospace, "DejaVu Sans Mono", monospace;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-align: center;
}
.ny-expiry { margin: 0.6mm 0 0; font-size: 7px; color: #44403c; text-align: center; }
.ny-pine { position: absolute; z-index: 1; pointer-events: none; }
.ny-pine.left { left: 2.2mm; top: 2.2mm; width: 28mm; height: auto; }
.ny-pine.right { right: 2.2mm; top: 2.2mm; width: 26mm; height: auto; }
.ny-tree { width: 9mm; height: auto; display: block; }
.ny-qr-wrap::before, .ny-qr-wrap::after,
.ny-qr::before, .ny-qr::after {
  content: "";
  position: absolute;
  width: 3.2mm;
  height: 3.2mm;
  border: 0.28mm solid #c4a15a;
}
.ny-qr-wrap::before { left: -1.1mm; top: -1.1mm; border-right: 0; border-bottom: 0; }
.ny-qr-wrap::after { right: -1.1mm; top: -1.1mm; border-left: 0; border-bottom: 0; }
.ny-qr { position: relative; }
.ny-qr::before { left: -1.1mm; bottom: -1.1mm; border-right: 0; border-top: 0; }
.ny-qr::after { right: -1.1mm; bottom: -1.1mm; border-left: 0; border-top: 0; }
.ny-site {
  background: #fbf6e3;
  padding: 0 2mm;
  width: max-content;
  margin: 0 auto;
  left: 0;
  right: 0;
}
.ny-site {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 2.7mm;
  text-align: center;
  font-size: 7.4px;
  color: #6b6258;
  z-index: 2;
}
.ny-qr-wrap { position: relative; align-self: center; justify-self: end; }
.ny-qr {
  width: 26mm;
  height: 26mm;
  background: #fff;
  padding: 1mm;
  box-sizing: border-box;
  border-radius: 1.2mm;
}
.ny-qr img { width: 100%; height: 100%; display: block; }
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
  return { ...theme, colors: light.colors, background_art: light.background_art, subtext: light.subtext };
}

function Pine({ x, y, flip = false }: { x: number; y: number; flip?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -1 : 1} 1)`} fill="none" strokeLinecap="round">
      <path d="M0 2 C6 1, 12 4, 18 2" stroke="#2f6b45" strokeWidth="1.1" />
      <path d="M2 3.2 L0.2 7 M5 2.6 L4 7.4 M8.2 3 L7.4 8 M11.4 3.2 L11 8.2 M14.4 2.8 L15.2 7.2" stroke="#2f6b45" strokeWidth="0.7" />
      <path d="M3.2 4.2 L1.6 5.6 M6.4 4 L5.2 6.2 M9.6 4.2 L8.6 6.4 M12.8 3.8 L13.6 5.8" stroke="#3f7d52" strokeWidth="0.55" />
      <circle cx="7.2" cy="6.6" r="0.7" fill="#b42318" stroke="none" />
      <circle cx="9.1" cy="7.3" r="0.55" fill="#b42318" stroke="none" />
      <path d="M15.6 2.2 v3.2" stroke="#c4a15a" strokeWidth="0.35" />
      <circle cx="15.6" cy="7.1" r="1.7" fill="#d4b15e" stroke="#b0893e" strokeWidth="0.25" />
      <path d="M14.7 5.6 h1.8" stroke="#f6f0e4" strokeWidth="0.35" />
    </g>
  );
}

function Spark({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} stroke="#c4a15a" strokeWidth="0.45" strokeLinecap="round">
      <path d="M0 -2.2 V2.2 M-2.2 0 H2.2 M-1.5 -1.5 L1.5 1.5 M-1.5 1.5 L1.5 -1.5" />
    </g>
  );
}

function Corner({ x, y, rot = 0 }: { x: number; y: number; rot?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot})`} fill="none" stroke="#c4a15a" strokeWidth="0.35">
      <path d="M0 3.2 V0.6 H3.2" />
      <path d="M0.7 2.4 V1.2 H2.4" />
    </g>
  );
}

function NewYearArt() {
  return (
    <>
      <img className="ny-pine left" src="/coupon-ny-pine-left.png" alt="" />
      <img className="ny-pine right" src="/coupon-ny-pine-right.png" alt="" />
      <svg className="coupon-art" viewBox="0 0 105 74.25" aria-hidden="true">
        <Spark x={34} y={7.2} s={0.7} />
        <Spark x={71} y={7.1} s={0.7} />
        <Corner x={3.3} y={70.9} rot={270} />
        <Corner x={101.7} y={70.9} rot={180} />
      </svg>
    </>
  );
}

function TsagaanArt() {
  return (
    <svg className="coupon-art" viewBox="0 0 105 74" aria-hidden="true">
      <circle cx="90" cy="12" r="5.2" fill="none" stroke="#b45309" strokeWidth="0.8" />
      <circle cx="92.2" cy="11" r="4.2" fill="#f7fbff" />
      <path d="M4 66 h16" stroke="#1d4ed8" strokeWidth="0.7" />
      <path d="M6 66 v-6 h4 v6 M12 66 v-8 h4 v8" fill="none" stroke="#0f766e" strokeWidth="0.7" />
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
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700&display=swap" />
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
            if (theme.background_art !== 'tsagaan') {
              return (
                <article key={row.code} className="coupon-card ny">
                  <NewYearArt />
                  <div className="ny-frame" />
                  <div className="ny-brand-top">
                    <BrandMark className="w-5 h-5" />
                    <span>Zuragchin.mn</span>
                  </div>
                  <div className="ny-year">2027</div>
                  <div className="ny-main">
                    <div>
                      <img className="ny-poster" src="/assets/template_poster.jpg" alt="" />
                      <p className="ny-poster-cap">Видео жишээ</p>
                    </div>
                    <div>
                      <p className="ny-kicker">МЭНДЧИЛГЭЭНИЙ ВИДЕО ҮҮСГЭХ</p>
                      <p className="ny-title">БЭЛГИЙН КУПОН</p>
                      <div className="ny-ribbon">Шинэ жилийн бэлэг — 1 үнэгүй AI видео</div>
                      <p className="ny-how">Камераар QR уншуулаад зургаа оруулаарай</p>
                      <div className="ny-code-row">
                        <div className="ny-code-col">
                          <div className="ny-ticket"><b>{row.code}</b></div>
                          {formatExpiry(row.expires_at) && <p className="ny-expiry">{formatExpiry(row.expires_at)}</p>}
                          <p className="ny-expiry">zuragchin.mn</p>
                        </div>
                        <div className="ny-qr-wrap">
                          <div className="ny-qr"><img src={row.qr} alt="" /></div>
                        </div>
                      </div>
                    </div>
                  </div>
                </article>
              );
            }
            const colors = theme.colors;
            return (
              <article key={row.code} className="coupon-card tsagaan" style={{ backgroundColor: colors.bg, color: colors.text }}>
                <TsagaanArt />
                <div className="coupon-body">
                  <div className="coupon-brand">
                    <BrandMark className="w-6 h-6" />
                    <span>Zuragchin.mn</span>
                  </div>
                  <p className="coupon-headline">{theme.headline}</p>
                  <p className="coupon-how" style={{ color: colors.muted }}>{theme.subtext}</p>
                  <p className="coupon-code" style={{ color: colors.accent }}>{row.code}</p>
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
