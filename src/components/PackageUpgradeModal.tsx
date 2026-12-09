import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Lock, Sparkles, X } from 'lucide-react';
import BankLinks from './BankLinks';
import { FreePackage, fmtMNT } from '../lib/freePackages';
import { activateFreeTrial, createPackageInvoice, packageInvoicePaid, type PackageInvoice } from '../lib/packageInvoice';

/**
 * «Үнэгүй хуваалцах» багцыг томруулах цонх.
 * Төлбөр нь идэвхжүүлэх хуудсын QPay урсгал (`/package-invoice`, `/check-package`).
 * Хуудсыг орхихгүй — хавтасны дараалал төлсний дараа үргэлжилнэ.
 */
export default function PackageUpgradeModal({
  albumId, plans, suggestedCode, minPhotos, folderCount, currentCode, activated, onClose, onPaid,
}: {
  albumId: string;
  plans: FreePackage[];
  suggestedCode: string | null;
  minPhotos: number;
  folderCount: number;
  currentCode?: string | null;
  activated?: boolean;
  onClose: () => void;
  onPaid: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [invoice, setInvoice] = useState<PackageInvoice | null>(null);
  const [selected, setSelected] = useState<FreePackage | null>(null);
  const [paid, setPaid] = useState(false);
  const onPaidRef = useRef(onPaid);
  onPaidRef.current = onPaid;

  const ordered = [...plans].sort((a, b) => a.photos - b.photos || a.price - b.price);
  const anyFits = ordered.some(p => p.photos >= minPhotos && p.price > 0);

  useEffect(() => {
    if (!invoice) return;
    let n = 0;
    const timer = window.setInterval(async () => {
      if (++n > 100) { window.clearInterval(timer); return; }
      try {
        if (await packageInvoicePaid(invoice.invoiceId)) {
          window.clearInterval(timer);
          setPaid(true);
          window.setTimeout(() => onPaidRef.current(), 900);
        }
      } catch { /* дахин оролдоно */ }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [invoice]);

  async function choose(p: FreePackage) {
    setBusy(p.code);
    setError('');
    setSelected(p);
    try {
      if (p.price <= 0) {
        await activateFreeTrial(albumId);
        setPaid(true);
        window.setTimeout(() => onPaidRef.current(), 900);
        return;
      }
      setInvoice(await createPackageInvoice(albumId, p.code));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Алдаа гарлаа');
      setSelected(null);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="pkg-upgrade-title">
      <div className="absolute inset-0 bg-stone-950/80 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-stone-900 border border-white/10 rounded-t-2xl sm:rounded-2xl w-full max-w-lg shadow-2xl max-h-[92vh] overflow-y-auto">
        <div className="sticky top-0 bg-stone-900/95 backdrop-blur-sm border-b border-white/10 px-5 py-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="pkg-upgrade-title" className="text-white font-semibold text-lg">Багц томруулах</h3>
            <p className="text-stone-400 text-sm mt-0.5">
              Хавтаст {folderCount.toLocaleString('en-US')} зураг
              {minPhotos > folderCount ? ` · цомогт нийт ${minPhotos.toLocaleString('en-US')} болно` : ''}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Хаах" className="text-stone-400 hover:text-white flex-shrink-0"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-5">
          {paid ? (
            <div className="py-8 text-center">
              <CheckCircle2 className="w-12 h-12 text-green-400 mx-auto mb-3" />
              <p className="text-white font-semibold">Төлбөр амжилттай. Хязгаар нэмэгдлээ.</p>
              <p className="text-stone-400 text-sm mt-1">Үлдсэн зургууд дарааллаас үргэлжлэн орно.</p>
            </div>
          ) : invoice && selected ? (
            <div className="text-center">
              <p className="text-white font-semibold mb-1">«{selected.name}» багц · {fmtMNT(invoice.amount || selected.price)}</p>
              <p className="text-stone-400 text-sm mb-4">QPay-ээр төлөхөд үлдсэн зураг автоматаар үргэлжилнэ.</p>
              <div className="inline-flex items-center gap-2 bg-amber-500/10 text-amber-400 border border-amber-500/20 rounded-full px-4 py-1.5 text-sm mb-4">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Төлбөр хүлээж байна…
              </div>
              {invoice.qrImage && (
                <img src={`data:image/png;base64,${invoice.qrImage}`} alt="QPay QR" className="w-52 h-52 mx-auto bg-white rounded-xl p-2 mb-4" />
              )}
              <BankLinks urls={invoice.urls} />
              <button type="button" onClick={() => { setInvoice(null); setSelected(null); }} className="mt-4 text-sm text-stone-400 hover:text-white">Өөр багц сонгох</button>
            </div>
          ) : (
            <>
              <p className="text-stone-400 text-sm mb-4 leading-relaxed">
                {anyFits
                  ? 'Төлсний дараа хавтасны үлдсэн зураг үргэлжлэн орно. Цомогт байгаа зургийг дахин оруулахгүй.'
                  : `Одоогийн багцуудаас ${minPhotos.toLocaleString('en-US')} зурагт хүрэх багц алга.`}
              </p>
              {error && <p className="text-red-300 text-sm bg-red-500/10 border border-red-500/20 rounded-xl p-3 mb-3">{error}</p>}
              <div className="grid gap-3">
                {ordered.map(p => {
                  const tooSmall = p.photos < minPhotos;
                  const isTrial = p.price <= 0;
                  const trialUsed = isTrial && !!currentCode;
                  const current = !!currentCode && currentCode === p.code;
                  const suggested = p.code === suggestedCode && !tooSmall && !current;
                  const disabled = tooSmall || trialUsed || current || !!busy;
                  return (
                    <div key={p.code} className={`rounded-2xl border p-4 ${suggested ? 'border-amber-500/60 bg-amber-500/10' : current ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-white/10 bg-white/5'}`}>
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-white font-bold flex items-center gap-2 min-w-0">
                          {suggested && <Sparkles className="w-4 h-4 text-amber-400 flex-shrink-0" />}
                          <span className="truncate">{p.name}</span>
                          {suggested && <span className="text-[11px] font-semibold text-amber-300 whitespace-nowrap">Санал</span>}
                        </p>
                        <p className="text-amber-400 font-bold whitespace-nowrap">{isTrial ? 'Үнэгүй' : fmtMNT(p.price)}</p>
                      </div>
                      <p className="text-stone-400 text-sm mt-1">{p.photos.toLocaleString('en-US')} хүртэл зураг · {p.days} хоног</p>
                      {tooSmall && <p className="text-stone-500 text-xs mt-2 flex items-center gap-1"><Lock className="w-3 h-3" /> {minPhotos.toLocaleString('en-US')} зурагт хүрэлцэхгүй</p>}
                      {trialUsed && <p className="text-stone-500 text-xs mt-2">Туршилтыг ашигласан</p>}
                      <button type="button" disabled={disabled} onClick={() => choose(p)}
                        className="w-full mt-3 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:hover:bg-amber-500 text-stone-950 font-bold py-2.5 rounded-xl flex items-center justify-center gap-2">
                        {busy === p.code && <Loader2 className="w-4 h-4 animate-spin" />}
                        {current ? 'Одоогийн багц' : isTrial ? 'Туршилт эхлүүлэх' : activated ? 'Энэ багц руу шилжих' : 'QPay-ээр төлөх'}
                      </button>
                    </div>
                  );
                })}
              </div>
              {!ordered.length && (
                <p className="text-stone-400 text-sm flex items-start gap-2"><AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" /> Багцын үнэ ачаалагдсангүй.</p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
