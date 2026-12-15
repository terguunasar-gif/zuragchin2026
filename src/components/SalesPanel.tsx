import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, Loader2, MessageSquare, Phone, Printer, Receipt, RefreshCw, Search, SlidersHorizontal, X } from 'lucide-react';
import PrintEditor from './PrintEditor';
import type { PhotoAdjust } from '../lib/photoAdjust';
import { supabase } from '../lib/supabase';
import { printPurchase, PrintJobResult } from '../lib/printPhoto';
import { reloadIfOutdated } from '../lib/appVersion';
import { QPAY_FEE_RATE } from '../lib/saleFees';

// Зурагчин (өөрийн зураг) болон зохион байгуулагч (өөрийн цомог)-ийн борлуулалт,
// угаалгах захиалгын жагсаалт. Мэдээллийг my_sales() RPC-ээс авна.

export interface SaleRow {
  id: string;
  created_at: string;
  qpay_invoice_id: string;
  album_id: string;
  album_name: string;
  photo_id: string;
  preview_url: string | null;
  filename: string | null;
  type: 'download' | 'print';
  print_size: string;
  gross_amount: number;
  photographer_amount: number;
  owner_amount: number;
  is_my_photo: boolean;
  is_my_album: boolean;
  buyer_name: string;
  buyer_phone: string;
  print_status: 'pending' | 'printed' | 'delivered';
  photographer_id: string;
  photographer_name: string;
}

export interface SalesSummary {
  soldCount: number;
  myEarnings: number;
  openPrints: number;
}

const STATUS_LABEL: Record<SaleRow['print_status'], string> = {
  pending: 'Хүлээгдэж буй',
  printed: 'Угаасан',
  delivered: 'Хүлээлгэж өгсөн',
};

const STATUS_STYLE: Record<SaleRow['print_status'], string> = {
  pending: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  printed: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
  delivered: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
};

/** Хэрэглэгчийн хувь: өөрийн зураг бол зурагчны хувь, өөрийн цомог бол эзний хувь (хоёулаа байж болно). */
export function myShare(r: SaleRow): number {
  return (r.is_my_photo ? Number(r.photographer_amount) : 0) + (r.is_my_album ? Number(r.owner_amount) : 0);
}

export function summarize(rows: SaleRow[]): SalesSummary {
  return {
    soldCount: rows.length,
    myEarnings: Math.round(rows.reduce((s, r) => s + myShare(r), 0)),
    openPrints: rows.filter(r => r.type === 'print' && r.print_status !== 'delivered').length,
  };
}

export function useMySales() {
  const [rows, setRows] = useState<SaleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function reload() {
    setLoading(true);
    const { data, error: err } = await supabase.rpc('my_sales');
    if (err) setError(err.message);
    else { setError(''); setRows((data ?? []) as SaleRow[]); }
    setLoading(false);
  }

  useEffect(() => { reload(); }, []);
  return { rows, setRows, loading, error, reload };
}

function fmt(n: number) {
  return '₮' + Math.round(n).toLocaleString('en-US');
}

function fmtDate(iso: string) {
  const d = new Date(iso);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export default function SalesPanel({
  mode, sales, initialFilter = 'all', initialAlbumId = null, bigThumbs = false, hideSummary = false,
}: {
  mode: 'photographer' | 'organizer';
  sales: ReturnType<typeof useMySales>;
  initialFilter?: 'all' | 'print' | 'download';
  initialAlbumId?: string | null;
  /** Угаалгах захиалгын хуудас: зургийг томоор */
  bigThumbs?: boolean;
  hideSummary?: boolean;
}) {
  const { rows, setRows, loading, error, reload } = sales;
  const [filter, setFilter] = useState<'all' | 'print' | 'download'>(initialFilter);
  const [albumFilter, setAlbumFilter] = useState<string | null>(initialAlbumId);
  // Цомгийн карт / статистикийн картаас «угаалгах захиалга» руу шилжих
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ type?: 'print'; albumId?: string }>).detail ?? {};
      setFilter(d.type ?? 'all');
      setAlbumFilter(d.albumId ?? null);
    };
    window.addEventListener('sales-filter', on);
    return () => window.removeEventListener('sales-filter', on);
  }, []);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [printing, setPrinting] = useState<string | null>(null);
  const [smsInfo, setSmsInfo] = useState<Record<string, PrintJobResult>>({});

  const [editing, setEditing] = useState<SaleRow | null>(null);

  async function doPrint(r: SaleRow, adjust?: PhotoAdjust) {
    if (reloadIfOutdated('Принт')) return;
    setPrinting(r.id);
    try {
      const res = await printPurchase(r.id, adjust);
      setSmsInfo(prev => ({ ...prev, [r.id]: res }));
      if (r.print_status === 'pending') setRows(prev => prev.map(x => (x.id === r.id ? { ...x, print_status: 'printed' } : x)));
    } catch (e) {
      window.alert(e instanceof Error ? e.message : 'Хэвлэхэд алдаа гарлаа');
    } finally {
      setPrinting(null);
    }
  }

  // Зурагчин: зөвхөн өөрийн зураг. Зохион байгуулагч: өөрийн цомгийн бүх борлуулалт.
  const scoped = useMemo(
    () => rows.filter(r => (mode === 'photographer' ? r.is_my_photo : r.is_my_album)),
    [rows, mode],
  );
  const [phoneQ, setPhoneQ] = useState('');
  const phoneDigits = phoneQ.replace(/\D/g, '');
  const visible = scoped
    .filter(r => (filter === 'all' || r.type === filter) && (!albumFilter || r.album_id === albumFilter))
    .filter(r => !phoneDigits || String(r.buyer_phone ?? '').replace(/\D/g, '').includes(phoneDigits))
    // Хэвлээгүй угаалгах захиалгыг дээр нь
    .sort((a, b) => Number(b.type === 'print' && b.print_status === 'pending') - Number(a.type === 'print' && a.print_status === 'pending'));
  const sum = summarize(scoped);

  async function changeStatus(r: SaleRow, status: SaleRow['print_status']) {
    if (status === r.print_status) return;
    setBusyId(r.id);
    const { error: err } = await supabase.rpc('set_print_status', { p_purchase_id: r.id, p_status: status });
    setBusyId(null);
    if (err) { window.alert('Төлөв солиход алдаа гарлаа: ' + err.message); return; }
    setRows(prev => prev.map(x => (x.id === r.id ? { ...x, print_status: status } : x)));
  }

  return (
    <section id="sales-panel" className="mt-8 scroll-mt-20">
      <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
        <h2 className="text-white font-semibold text-lg">
          {mode === 'photographer' ? 'Борлуулалт ба угаалгах захиалга' : 'Цомгуудын борлуулалт'}
        </h2>
        <div className="flex items-center gap-2">
          {(['all', 'print', 'download'] as const).map(f => (
            <button key={f} onClick={() => { setFilter(f); setAlbumFilter(null); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                filter === f ? 'bg-amber-500 text-stone-950 border-amber-500' : 'text-stone-400 border-white/10 hover:text-white'}`}>
              {f === 'all' ? 'Бүгд' : f === 'print' ? 'Угаалгах' : 'Татах'}
            </button>
          ))}
          <button onClick={reload} title="Шинэчлэх"
            className="p-2 rounded-lg border border-white/10 text-stone-400 hover:text-white">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {!hideSummary && <>
      <div className="bg-white/5 border border-white/10 rounded-xl p-3 mb-4 text-xs text-stone-400 leading-relaxed">
        <p><span className="text-white">Төлбөрийн хуваарилалт:</span> QPay шимтгэл 1% · Платформ 3% · Зохион байгуулагч 10% · үлдсэн нь зурагчинд.
          AI бүүтийн зураг: QPay 1% · Зохион байгуулагч 10% · үлдсэн нь платформд.</p>
        <p className="mt-1"><span className="text-amber-300">«Татах боломжтой»</span> = танд хараахан шилжүүлэгдээгүй үлдэгдэл. Дээрх картыг дарж <a href="/dashboard/wallet" className="text-amber-300 underline">банкны данс руугаа татах хүсэлт</a> гаргана. Зураг тус бүрийн задаргааг доор харна уу.</p>
      </div>

      <div className="grid grid-cols-3 gap-3 mb-4">
        <div className="bg-white/5 border border-white/10 rounded-xl p-4">
          <p className="text-stone-500 text-xs">Зарагдсан</p>
          <p className="text-white text-xl font-bold mt-1">{sum.soldCount}</p>
        </div>
        <div className="bg-white/5 border border-white/10 rounded-xl p-4">
          <p className="text-stone-500 text-xs">{mode === 'photographer' ? 'Миний орлого' : 'Миний хувь'}</p>
          <p className="text-emerald-400 text-xl font-bold mt-1">{fmt(sum.myEarnings)}</p>
        </div>
        <div className="bg-white/5 border border-white/10 rounded-xl p-4">
          <p className="text-stone-500 text-xs">Хүлээлгэж өгөөгүй угаалгах</p>
          <p className="text-amber-400 text-xl font-bold mt-1">{sum.openPrints}</p>
        </div>
      </div>
      </>}

      <div className="relative mb-3 max-w-xs">
        <Search className="w-4 h-4 text-stone-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input type="tel" inputMode="numeric" value={phoneQ} onChange={e => setPhoneQ(e.target.value)}
          placeholder="Утасны дугаараар хайх"
          className="w-full bg-white/5 border border-white/10 focus:border-amber-500/60 rounded-lg pl-9 pr-8 py-2 text-sm text-white placeholder-stone-500 outline-none" />
        {phoneQ && (
          <button onClick={() => setPhoneQ('')} title="Цэвэрлэх"
            className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
      {phoneDigits && (
        <p className="text-xs text-stone-400 mb-3">«{phoneQ}» — {visible.length} борлуулалт олдлоо</p>
      )}

      {albumFilter && (
        <div className="flex items-center gap-2 mb-3 text-xs">
          <span className="text-stone-400">Цомог:</span>
          <span className="text-white font-medium">{scoped.find(r => r.album_id === albumFilter)?.album_name ?? '—'}</span>
          <button onClick={() => setAlbumFilter(null)} className="text-amber-400 hover:underline">Бүх цомог</button>
        </div>
      )}
      {error && <p className="text-red-400 text-sm mb-3">Ачааллахад алдаа гарлаа: {error}</p>}

      {loading && rows.length === 0 ? (
        <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-amber-400" /></div>
      ) : visible.length === 0 ? (
        <div className="bg-white/5 border border-white/10 rounded-2xl py-12 text-center">
          <Receipt className="w-8 h-8 text-stone-600 mx-auto mb-2" />
          <p className="text-stone-400 text-sm">{phoneDigits ? 'Энэ дугаартай борлуулалт олдсонгүй.' : 'Одоогоор борлуулалт алга.'}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {visible.map(r => (
            <div key={r.id} className={`border rounded-xl p-3 flex flex-col sm:flex-row sm:items-center gap-3 ${r.type === 'print' && r.print_status === 'pending' ? 'bg-amber-500/10 border-amber-500/40' : 'bg-white/5 border-white/10'}`}>
              <div className="flex items-center gap-3 min-w-0 flex-1">
                {r.preview_url
                  ? <a href={r.preview_url} target="_blank" rel="noreferrer" className="flex-shrink-0" onClick={e => e.stopPropagation()}>
                      <img src={r.preview_url} alt="" className={`${bigThumbs ? 'w-28 h-28 sm:w-32 sm:h-32' : 'w-14 h-14'} object-cover rounded-lg`} />
                    </a>
                  : <div className={`${bigThumbs ? 'w-28 h-28 sm:w-32 sm:h-32' : 'w-14 h-14'} rounded-lg bg-stone-800 flex-shrink-0`} />}
                <div className="min-w-0">
                  <p className="text-white text-sm font-medium flex items-center gap-1.5">
                    {r.type === 'print'
                      ? <><Printer className="w-3.5 h-3.5 text-amber-400" /> Угаалгах {r.print_size.replace('x', '×')}</>
                      : <><Download className="w-3.5 h-3.5 text-purple-400" /> Татах</>}
                    <span className="text-stone-500 font-normal">· {fmt(Number(r.gross_amount))}</span>
                  </p>
                  <p className="text-stone-500 text-xs truncate">
                    {r.album_name} · {fmtDate(r.created_at)} · №{(r.qpay_invoice_id || '').slice(0, 8).toUpperCase()}
                  </p>
                  <SplitLine r={r} />
                  {mode === 'organizer' && r.photographer_name && (
                    <p className="text-stone-500 text-xs truncate">Зурагчин: {r.photographer_name}</p>
                  )}
                  {r.type === 'print' && (
                    <p className="text-stone-300 text-xs flex items-center gap-1 mt-0.5">
                      {r.buyer_name || 'Худалдан авагч'}
                      {r.buyer_phone && (
                        <a href={`tel:${r.buyer_phone}`} className="inline-flex items-center gap-1 text-sky-400 hover:underline ml-1">
                          <Phone className="w-3 h-3" />{r.buyer_phone}
                        </a>
                      )}
                    </p>
                  )}
                  {smsInfo[r.id] && <SmsNote info={smsInfo[r.id]} />}
                </div>
              </div>

              <div className="flex items-center gap-3 sm:justify-end flex-shrink-0">
                <div className="text-right">
                  <p className="text-stone-500 text-[11px]">{mode === 'photographer' ? 'Миний орлого' : 'Миний хувь'}</p>
                  <p className="text-emerald-400 text-sm font-semibold">{fmt(myShare(r))}</p>
                </div>
                {r.type === 'print' && (
                  <div className="flex items-center gap-2">
                    <button onClick={() => { if (!reloadIfOutdated('Засвар')) setEditing(r); }}
                      title="Хэвлэхийн өмнө гэрэл, сүүдэр, өнгийг тохируулах"
                      className="flex items-center gap-1.5 border border-white/15 hover:border-amber-500/50 text-stone-200 text-xs font-medium px-3 py-1.5 rounded-lg">
                      <SlidersHorizontal className="w-3.5 h-3.5" /> Засах
                    </button>
                    <button onClick={() => doPrint(r)} disabled={printing === r.id}
                      title={r.print_status === 'pending' ? 'Принтерээр хэвлэх — төлөв «Угаасан» болж, худалдан авагчид SMS очно' : 'Принтер гацсан, муу гарсан үед дахин хэвлэх. SMS дахин явахгүй.'}
                      className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-stone-950 text-xs font-bold px-3 py-1.5 rounded-lg">
                      {printing === r.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
                      {r.print_status === 'pending' ? 'Принт' : 'Дахин принт'}
                    </button>
                    <select
                      value={r.print_status}
                      disabled={busyId === r.id}
                      onChange={e => changeStatus(r, e.target.value as SaleRow['print_status'])}
                      className={`text-xs font-medium rounded-lg border px-2 py-1.5 bg-stone-900 outline-none ${STATUS_STYLE[r.print_status]}`}
                    >
                      {r.print_status === 'pending' && <option value="pending" className="bg-stone-900 text-white">{STATUS_LABEL.pending}</option>}
                      {r.print_status === 'printed' && <option value="printed" className="bg-stone-900 text-white">✓ {STATUS_LABEL.printed}</option>}
                      <option value="delivered" className="bg-stone-900 text-white">{STATUS_LABEL.delivered}</option>
                    </select>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {editing && (
        <PrintEditor
          purchaseId={editing.id}
          title={`${editing.print_size.replace('x', '×')} · ${editing.buyer_name || ''}`}
          onClose={() => setEditing(null)}
          onPrint={adjust => { const r = editing; setEditing(null); void doPrint(r, adjust); }}
        />
      )}
    </section>
  );
}

/** Нэг борлуулалтын мөнгө хэнд хэд очсон */
function SplitLine({ r }: { r: SaleRow }) {
  const gross = Number(r.gross_amount) || 0;
  const qpay = Math.round(gross * QPAY_FEE_RATE);
  const photographer = Number(r.photographer_amount) || 0;
  const owner = Number(r.owner_amount) || 0;
  const platform = Math.max(0, gross - qpay - photographer - owner);
  const f = (n: number) => `₮${Math.round(n).toLocaleString()}`;
  return (
    <p className="text-[11px] text-stone-500 mt-0.5 flex flex-wrap gap-x-2">
      <span>QPay {f(qpay)}</span>
      <span>· Платформ {f(platform)}</span>
      <span className={r.is_my_album ? 'text-emerald-400' : ''}>· Зохион байгуулагч {f(owner)}</span>
      <span className={r.is_my_photo ? 'text-emerald-400' : ''}>· Зурагчин {f(photographer)}</span>
    </p>
  );
}

/** Хэвлэсний дараах SMS-ийн төлөв. SMS үйлчилгээ тохируулаагүй бол утаснаас гараар илгээх товч */
function SmsNote({ info }: { info: PrintJobResult }) {
  if (info.sms === 'sent') return <p className="text-emerald-400 text-[11px] mt-1 flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Худалдан авагчид SMS илгээгдлээ</p>;
  if (info.sms === 'already') return <p className="text-stone-500 text-[11px] mt-1">SMS өмнө нь илгээгдсэн</p>;
  if (info.sms === 'no_phone') return null;
  const href = `sms:${info.buyerPhone}?body=${encodeURIComponent(info.smsText)}`;
  return (
    <p className="text-[11px] mt-1 flex flex-wrap items-center gap-2">
      <span className="text-amber-300">{info.sms === 'failed' ? 'SMS илгээж чадсангүй.' : 'Автомат SMS тохируулаагүй.'}</span>
      <a href={href} className="inline-flex items-center gap-1 text-sky-400 underline"><MessageSquare className="w-3 h-3" />Утаснаасаа SMS илгээх</a>
    </p>
  );
}
