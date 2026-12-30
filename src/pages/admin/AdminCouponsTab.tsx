import { useEffect, useMemo, useState } from 'react';
import { zipSync } from 'fflate';
import { supabase } from '../../lib/supabase';

interface CouponRow {
  code: string;
  label: string;
  status: string;
  expires_at: string | null;
  redeemed_at: string | null;
  redeemed_order_id?: string | null;
  share_id?: string | null;
  template_id: string | null;
  theme_id: string | null;
  batch_id: string | null;
  created_at?: string;
  sent_at?: string | null;
  recipient_note?: string | null;
}

type CouponView = 'used' | 'sent' | 'unsent' | 'expired';
type FilterId = 'all' | CouponView;

const FILTERS: { id: FilterId; label: string }[] = [
  { id: 'all', label: 'Бүгд' },
  { id: 'unsent', label: 'Илгээгээгүй' },
  { id: 'sent', label: 'Илгээсэн' },
  { id: 'used', label: 'Ашигласан' },
  { id: 'expired', label: 'Хугацаа дууссан' },
];

function giftLink(code: string) {
  return `https://www.zuragchin.mn/gift/${code}`;
}

function giftMessage(code: string) {
  return `Танд шинэ жилийн видео мэндчилгээ үүсгэх үнэгүй купон илгээж байна. Холбоосоор ороод купоноо хүлээн аваарай: ${giftLink(code)}`;
}

function couponView(row: CouponRow): CouponView {
  if (row.redeemed_at || row.status === 'redeemed') return 'used';
  if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) return 'expired';
  if (row.sent_at) return 'sent';
  return 'unsent';
}

function activityTime(row: CouponRow) {
  return Math.max(
    row.created_at ? new Date(row.created_at).getTime() : 0,
    row.sent_at ? new Date(row.sent_at).getTime() : 0,
    row.redeemed_at ? new Date(row.redeemed_at).getTime() : 0,
  );
}

function formatUb(iso: string | null | undefined) {
  if (!iso) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ulaanbaatar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find(p => p.type === type)?.value || '';
  return `${get('year')}.${get('month')}.${get('day')} ${get('hour')}:${get('minute')}`;
}

function formatDay(value: string) {
  return value ? value.replace(/-/g, '.') : '';
}

function videoHref(row: CouponRow) {
  if (row.share_id) return `https://www.zuragchin.mn/v/${row.share_id}`;
  if (row.redeemed_order_id) return `https://www.zuragchin.mn/ai-video/try?order=${encodeURIComponent(row.redeemed_order_id)}`;
  return '';
}

const FN = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/album-video`;

async function adminCall<T>(path: string, body: unknown): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Нэвтэрнэ үү');
  const res = await fetch(`${FN}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.error) throw new Error(data?.error || 'Алдаа');
  return data as T;
}

function StatusBadge({ row }: { row: CouponRow }) {
  const view = couponView(row);
  const styles = {
    used: 'bg-emerald-500/20 text-emerald-200',
    sent: 'bg-sky-500/20 text-sky-200',
    unsent: 'bg-orange-500/20 text-orange-100',
    expired: 'bg-red-500/20 text-red-200',
  }[view];
  const label = { used: 'Ашигласан', sent: 'Илгээсэн', unsent: 'Илгээгээгүй', expired: 'Хугацаа дууссан' }[view];
  const href = videoHref(row);
  return (
    <div className="space-y-1">
      <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${styles}`}>{label}</span>
      {view === 'used' && row.redeemed_at && <p className="text-xs text-stone-400">{formatUb(row.redeemed_at)}</p>}
      {view === 'used' && href && <a className="text-xs text-emerald-300 underline" href={href} target="_blank" rel="noreferrer">Видео харах</a>}
      {view === 'sent' && row.recipient_note && <p className="text-xs text-stone-400">{row.recipient_note}</p>}
    </div>
  );
}

export default function AdminCouponsTab() {
  const [templates, setTemplates] = useState<{ id: string; name: string }[]>([]);
  const [count, setCount] = useState('20');
  const [label, setLabel] = useState('Шинэ жилийн бэлэг');
  const [expires, setExpires] = useState('2027-01-05');
  const [templateId, setTemplateId] = useState('');
  const [themeId, setThemeId] = useState('ny-2027');
  const [themes, setThemes] = useState<{ id: string; name: string }[]>([]);
  const [rows, setRows] = useState<CouponRow[]>([]);
  const [filter, setFilter] = useState<FilterId>('all');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const data = await adminCall<{ coupons: CouponRow[]; themes: { id: string; name: string }[] }>('/public/admin-coupons/list', {});
    setRows(data.coupons);
    setThemes(data.themes || []);
  }

  useEffect(() => {
    supabase.from('ai_video_templates').select('id, name').eq('is_active', true).order('sort_order')
      .then(({ data }) => {
        const list = (data ?? []) as { id: string; name: string }[];
        setTemplates(list);
        const ny = list.find(t => t.name.includes('2027'));
        if (ny) setTemplateId(ny.id);
      });
    load().catch(e => setError(e instanceof Error ? e.message : 'Уншиж чадсангүй'));
  }, []);

  const sorted = useMemo(() => [...rows].sort((a, b) => activityTime(b) - activityTime(a)), [rows]);
  const counts = useMemo(() => {
    const next = { all: rows.length, unsent: 0, sent: 0, used: 0, expired: 0 };
    for (const row of rows) next[couponView(row)] += 1;
    return next;
  }, [rows]);
  const visible = filter === 'all' ? sorted : sorted.filter(row => couponView(row) === filter);

  async function create() {
    setBusy(true); setError('');
    try {
      const created = await adminCall<{ batchId: string }>('/public/admin-coupons/create', {
        count: Number(count),
        label,
        templateId: templateId || null,
        expiresAt: expires ? `${expires}T15:59:59.000Z` : (themeId === 'ny-2027' ? '2027-01-05T15:59:59.000Z' : null),
        themeId,
      });
      await load();
      window.open(`/admin/coupons/print?batch=${encodeURIComponent(created.batchId)}`, '_blank', 'noopener');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Үүсгэж чадсангүй');
    } finally {
      setBusy(false);
    }
  }

  function exportCsv() {
    const lines = ['code,link,status,redeemed_at,sent_at,note,expires_at', ...sorted.map(r => [
      r.code,
      giftLink(r.code),
      couponView(r),
      r.redeemed_at || '',
      r.sent_at || '',
      JSON.stringify(r.recipient_note || ''),
      r.expires_at || '',
    ].join(','))];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'ai-video-coupons.csv';
    a.click();
  }

  async function markSent(row: CouponRow, sent = true) {
    if (couponView(row) === 'used') return;
    await adminCall('/public/admin-coupons/sent', { code: row.code, sent, note: row.recipient_note || '' });
    await load();
  }

  async function copyLink(row: CouponRow) {
    await navigator.clipboard.writeText(giftMessage(row.code));
    await markSent(row, true);
  }

  async function shareLink(row: CouponRow) {
    const text = giftMessage(row.code);
    if (navigator.share) await navigator.share({ title: 'Zuragchin.mn купон', text, url: giftLink(row.code) });
    else await navigator.clipboard.writeText(text);
    await markSent(row, true);
  }

  async function downloadCard(row: CouponRow) {
    const a = document.createElement('a');
    a.href = `/api/gift-card?code=${encodeURIComponent(row.code)}`;
    a.download = `zuragchin-gift-${row.code}.png`;
    a.click();
    await markSent(row, true);
  }

  async function downloadZip() {
    setBusy(true); setError('');
    try {
      const files: Record<string, Uint8Array> = {};
      for (const row of rows) {
        const res = await fetch(`/api/gift-card?code=${encodeURIComponent(row.code)}`);
        if (!res.ok) throw new Error('Зураг татаж чадсангүй');
        files[`${row.code}.png`] = new Uint8Array(await res.arrayBuffer());
      }
      const zipped = zipSync(files);
      const blob = new Blob([zipped], { type: 'application/zip' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'zuragchin-gift-coupons.zip';
      a.click();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ZIP үүсгэж чадсангүй');
    } finally {
      setBusy(false);
    }
  }

  function actions(row: CouponRow) {
    if (couponView(row) === 'used') {
      return <p className="text-sm font-semibold text-emerald-300">Ашигласан</p>;
    }
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap gap-1">
          <button type="button" className="bg-white/10 rounded-lg px-2 py-1 text-xs" onClick={() => copyLink(row).catch(() => setError('Хуулж чадсангүй'))}>Холбоос хуулах</button>
          <button type="button" className="bg-white/10 rounded-lg px-2 py-1 text-xs" onClick={() => shareLink(row).catch(() => setError('Шэйрлэж чадсангүй'))}>Шэйрлэх</button>
          <button type="button" className="bg-white/10 rounded-lg px-2 py-1 text-xs" onClick={() => downloadCard(row).catch(() => setError('Зураг татаж чадсангүй'))}>Зураг татах</button>
          <button type="button" className="bg-amber-500/20 text-amber-100 rounded-lg px-2 py-1 text-xs" onClick={() => markSent(row, !row.sent_at).catch(e => setError(e instanceof Error ? e.message : 'Хадгалж чадсангүй'))}>{row.sent_at ? 'Илгээгээгүй болгох' : 'Илгээсэн'}</button>
        </div>
        <input className="w-full bg-stone-900 border border-white/10 rounded-lg px-2 py-1 text-xs" defaultValue={row.recipient_note || ''} placeholder="Хүлээн авагчийн тэмдэглэл" onBlur={e => {
          const note = e.target.value.trim();
          if (note !== (row.recipient_note || '')) adminCall('/public/admin-coupons/sent', { code: row.code, sent: !!row.sent_at, note }).then(() => load()).catch(err => setError(err instanceof Error ? err.message : 'Хадгалж чадсангүй'));
        }} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-white font-semibold text-lg">Бэлгийн купон</h2>
        <p className="text-stone-500 text-xs mt-1">Зөвхөн супер админ купон үүсгэж, жагсааж, хэвлэнэ.</p>
      </div>
      <div className="grid sm:grid-cols-2 gap-2">
        <input className="bg-stone-900 border border-white/10 rounded-xl px-3 py-2 text-sm text-white" value={count} onChange={e => setCount(e.target.value)} placeholder="Тоо" />
        <input className="bg-stone-900 border border-white/10 rounded-xl px-3 py-2 text-sm text-white" value={label} onChange={e => setLabel(e.target.value)} placeholder="Нэр" />
        <label className="block">
          <input className="w-full bg-stone-900 border border-white/10 rounded-xl px-3 py-2 text-sm text-white" type="date" value={expires} onChange={e => setExpires(e.target.value)} />
          <span className="mt-1 block text-xs text-amber-200">Хугацаа: {formatDay(expires) || '—'} (жил.сар.өдөр)</span>
        </label>
        <select className="bg-stone-900 border border-white/10 rounded-xl px-3 py-2 text-sm text-white" value={templateId} onChange={e => setTemplateId(e.target.value)}>
          <option value="">Бүх загвар</option>
          {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <select className="bg-stone-900 border border-white/10 rounded-xl px-3 py-2 text-sm text-white" value={themeId} onChange={e => {
          const next = e.target.value;
          setThemeId(next);
          if (next === 'ny-2027' && !expires) setExpires('2027-01-05');
        }}>
          {themes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={create} disabled={busy} className="bg-amber-500 text-stone-950 font-semibold rounded-xl px-4 py-2 text-sm disabled:opacity-50">Багц үүсгэх</button>
        <button type="button" onClick={exportCsv} className="bg-white/10 text-white rounded-xl px-4 py-2 text-sm">CSV татах</button>
        <button type="button" onClick={downloadZip} disabled={busy || rows.length === 0} className="bg-white/10 text-white rounded-xl px-4 py-2 text-sm disabled:opacity-50">Бүх зургийг ZIP-ээр татах</button>
        <a href="/admin/coupons/print" className="bg-white/10 text-white rounded-xl px-4 py-2 text-sm">Бүгдийг хэвлэх</a>
      </div>
      {error && <p className="text-red-400 text-sm">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {[...new Set(rows.map(r => r.batch_id).filter(Boolean))].map(batch => (
          <a key={batch} href={`/admin/coupons/print?batch=${encodeURIComponent(batch || '')}`} className="text-xs bg-white/10 text-amber-200 rounded-lg px-3 py-1.5">
            Багц дахин хэвлэх · {rows.filter(r => r.batch_id === batch).length}
          </a>
        ))}
      </div>
      <p className="text-sm text-stone-300">{counts.all} нийт · {counts.used} ашигласан · {counts.sent} илгээсэн · {counts.unsent} илгээгээгүй · {counts.expired} хугацаа дууссан</p>
      <div className="flex flex-wrap gap-2">
        {FILTERS.map(item => (
          <button key={item.id} type="button" onClick={() => setFilter(item.id)} className={`rounded-full px-3 py-1 text-xs ${filter === item.id ? 'bg-amber-500 text-stone-950' : 'bg-white/10 text-white'}`}>
            {item.label} · {counts[item.id]}
          </button>
        ))}
      </div>
      <div className="hidden md:block overflow-x-auto border border-white/10 rounded-2xl">
        <table className="w-full text-sm">
          <thead className="text-stone-400 text-left">
            <tr><th className="p-2">Код</th><th className="p-2">Нэр</th><th className="p-2">Төлөв</th><th className="p-2">Илгээх</th></tr>
          </thead>
          <tbody>
            {visible.map(r => (
              <tr key={r.code} className="border-t border-white/10 text-stone-200 align-top">
                <td className="p-2 font-mono">{r.code}</td>
                <td className="p-2">{r.label}</td>
                <td className="p-2"><StatusBadge row={r} /></td>
                <td className="p-2">{actions(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="md:hidden space-y-2">
        {visible.map(r => (
          <article key={r.code} className="border border-white/10 rounded-2xl p-3 text-stone-200 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-mono">{r.code}</p>
                <p className="text-xs text-stone-400">{r.label}</p>
              </div>
              <StatusBadge row={r} />
            </div>
            {actions(r)}
          </article>
        ))}
      </div>
    </div>
  );
}
