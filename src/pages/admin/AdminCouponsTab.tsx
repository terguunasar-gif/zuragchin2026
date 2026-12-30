import { useEffect, useState } from 'react';
import { zipSync } from 'fflate';
import { supabase } from '../../lib/supabase';

interface CouponRow {
  code: string;
  label: string;
  status: string;
  expires_at: string | null;
  redeemed_at: string | null;
  template_id: string | null;
  theme_id: string | null;
  batch_id: string | null;
  created_at?: string;
  sent_at?: string | null;
  recipient_note?: string | null;
}

function giftLink(code: string) {
  return `https://www.zuragchin.mn/gift/${code}`;
}

function giftMessage(code: string) {
  return `Танд шинэ жилийн видео мэндчилгээ үүсгэх үнэгүй купон илгээж байна. Холбоосоор ороод купоноо хүлээн аваарай: ${giftLink(code)}`;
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

export default function AdminCouponsTab() {
  const [templates, setTemplates] = useState<{ id: string; name: string }[]>([]);
  const [count, setCount] = useState('20');
  const [label, setLabel] = useState('Шинэ жилийн бэлэг');
  const [expires, setExpires] = useState('2027-01-05');
  const [templateId, setTemplateId] = useState('');
  const [themeId, setThemeId] = useState('ny-2027');
  const [themes, setThemes] = useState<{ id: string; name: string }[]>([]);
  const [rows, setRows] = useState<CouponRow[]>([]);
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
    const lines = ['code,link,status,sent,note,expires_at,redeemed_at', ...rows.map(r => [r.code, giftLink(r.code), r.status, r.sent_at ? 'sent' : '', JSON.stringify(r.recipient_note || ''), r.expires_at || '', r.redeemed_at || ''].join(','))];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'ai-video-coupons.csv';
    a.click();
  }

  async function copyLink(code: string) {
    await navigator.clipboard.writeText(giftMessage(code));
  }

  async function shareLink(code: string) {
    const text = giftMessage(code);
    if (navigator.share) {
      await navigator.share({ title: 'Zuragchin.mn купон', text, url: giftLink(code) });
      return;
    }
    await navigator.clipboard.writeText(text);
  }

  function downloadCard(code: string) {
    const a = document.createElement('a');
    a.href = `/api/gift-card?code=${encodeURIComponent(code)}`;
    a.download = `zuragchin-gift-${code}.png`;
    a.click();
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

  async function markSent(row: CouponRow, note: string) {
    await adminCall('/public/admin-coupons/sent', { code: row.code, sent: !row.sent_at, note });
    await load();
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
        <input className="bg-stone-900 border border-white/10 rounded-xl px-3 py-2 text-sm text-white" type="date" value={expires} onChange={e => setExpires(e.target.value)} />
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
      <div className="overflow-x-auto border border-white/10 rounded-2xl">
        <table className="w-full text-sm">
          <thead className="text-stone-400 text-left">
            <tr><th className="p-2">Код</th><th className="p-2">Нэр</th><th className="p-2">Төлөв</th><th className="p-2">Илгээх</th></tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.code} className="border-t border-white/10 text-stone-200 align-top">
                <td className="p-2 font-mono">{r.code}</td>
                <td className="p-2">{r.label}</td>
                <td className="p-2">{r.status === 'redeemed' ? 'Ашигласан' : r.sent_at ? 'Илгээсэн' : 'Идэвхтэй'}</td>
                <td className="p-2">
                  <div className="flex flex-wrap gap-1">
                    <button type="button" className="bg-white/10 rounded-lg px-2 py-1 text-xs" onClick={() => copyLink(r.code).catch(() => setError('Хуулж чадсангүй'))}>Холбоос хуулах</button>
                    <button type="button" className="bg-white/10 rounded-lg px-2 py-1 text-xs" onClick={() => shareLink(r.code).catch(() => setError('Шэйрлэж чадсангүй'))}>Шэйрлэх</button>
                    <button type="button" className="bg-white/10 rounded-lg px-2 py-1 text-xs" onClick={() => downloadCard(r.code)}>Зураг татах</button>
                    <button type="button" className="bg-amber-500/20 text-amber-100 rounded-lg px-2 py-1 text-xs" onClick={() => markSent(r, r.recipient_note || '').catch(e => setError(e instanceof Error ? e.message : 'Хадгалж чадсангүй'))}>{r.sent_at ? 'Илгээгээгүй болгох' : 'Илгээсэн'}</button>
                  </div>
                  <input className="mt-1 w-full bg-stone-900 border border-white/10 rounded-lg px-2 py-1 text-xs" defaultValue={r.recipient_note || ''} placeholder="Хүлээн авагчийн тэмдэглэл" onBlur={e => {
                    const note = e.target.value.trim();
                    if (note !== (r.recipient_note || '')) adminCall('/public/admin-coupons/sent', { code: r.code, sent: !!r.sent_at, note }).then(() => load()).catch(err => setError(err instanceof Error ? err.message : 'Хадгалж чадсангүй'));
                  }} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
