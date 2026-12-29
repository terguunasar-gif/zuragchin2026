import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Copy, Smartphone } from 'lucide-react';
import { copyText, isAndroid, isIOS } from '../lib/browserEnv';
import {
  accountDigits, khanBankOpenPlan, payoutAmountPlain, payoutTransferNote, watchKhanAppOpen,
} from '../lib/khanBank';

interface Props {
  amount: number | string;
  payoutId: string;
  invoiceNumber?: string | null;
  userName: string;
  bankName?: string;
  accountNumber?: string;
  accountHolder?: string;
}

export default function PayoutTransferHelper({
  amount, payoutId, invoiceNumber, userName, bankName, accountNumber, accountHolder,
}: Props) {
  const plan = khanBankOpenPlan({ android: isAndroid, ios: isIOS });
  const digits = accountDigits(accountNumber);
  const plainAmount = payoutAmountPlain(amount);
  const invoice = (invoiceNumber ?? '').trim();
  const note = payoutTransferNote(payoutId, invoice);
  const holder = (accountHolder || '').trim();
  const shownAmount = `₮${Number(amount).toLocaleString()}`;

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const [appMissing, setAppMissing] = useState(false);
  const token = useRef(0);
  const stopWatch = useRef<(() => void) | null>(null);

  useEffect(() => () => { stopWatch.current?.(); }, []);

  async function copy(key: string, value: string) {
    const mine = ++token.current;
    const ok = value.length > 0 && await copyText(value);
    if (mine !== token.current) return;
    if (!ok) {
      setCopiedKey(null);
      setToast(value.length ? 'Хуулж чадсангүй' : 'Хуулах утга алга');
      window.setTimeout(() => { if (token.current === mine) setToast(''); }, 1600);
      return;
    }
    setCopiedKey(key);
    setToast('Хуулагдлаа');
    window.setTimeout(() => {
      if (token.current !== mine) return;
      setCopiedKey(null);
      setToast('');
    }, 1600);
  }

  function openApp() {
    void copy('account', digits);
    if (plan.kind !== 'ios') return;
    setAppMissing(false);
    stopWatch.current?.();
    stopWatch.current = watchKhanAppOpen(() => setAppMissing(true));
  }

  return (
    <div className="space-y-3">
      <div className="bg-white/5 rounded-xl px-3.5 py-3 space-y-2.5">
        <p className="text-stone-300 text-sm">{userName}</p>
        <CopyRow
          label="Дүн"
          display={shownAmount}
          hint={plainAmount}
          copied={copiedKey === 'amount'}
          onCopy={() => { void copy('amount', plainAmount); }}
        />
        <CopyRow
          label={bankName || 'Данс'}
          display={digits || accountNumber || '—'}
          mono
          copied={copiedKey === 'account'}
          onCopy={() => { void copy('account', digits); }}
        />
        <CopyRow
          label="Дансны эзэн"
          display={holder || '—'}
          copied={copiedKey === 'holder'}
          onCopy={() => { void copy('holder', holder); }}
        />
        {invoice && (
          <CopyRow
            label="Нэхэмжлэлийн дугаар"
            display={invoice}
            mono
            copied={copiedKey === 'invoice'}
            onCopy={() => { void copy('invoice', invoice); }}
          />
        )}
        <CopyRow
          label="Гүйлгээний утга"
          display={note}
          copied={copiedKey === 'note'}
          onCopy={() => { void copy('note', note); }}
        />
      </div>

      <a
        href={plan.href}
        target={plan.newTab ? '_blank' : undefined}
        rel="noopener noreferrer"
        onClick={openApp}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 py-3 text-sm font-semibold text-stone-950 hover:bg-amber-400 active:bg-amber-300 transition-colors"
      >
        <Smartphone className="w-4 h-4" />
        Хаан банк апп нээх
      </a>
      <p className="text-stone-500 text-xs leading-relaxed text-center">
        {plan.kind === 'web'
          ? 'Компьютер дээр сайт шинэ цонхонд нээгдэнэ. Дансны дугаар хуулагдана.'
          : 'Данс хуулагдана. Шилжүүлсний дараа «Баталгаажуулах» дарна уу.'}
      </p>
      {plan.kind !== 'web' && (
        <a
          href={plan.fallbackHref}
          target="_blank"
          rel="noopener noreferrer"
          className={`block text-center text-xs underline underline-offset-2 ${
            appMissing ? 'text-amber-300 font-semibold' : 'text-stone-400 hover:text-stone-200'
          }`}
        >
          {appMissing
            ? 'Апп нээгдсэнгүй. App Store-оос суулгана уу'
            : plan.kind === 'android'
              ? 'Апп нээгдэхгүй бол Play Store'
              : 'Апп нээгдэхгүй бол App Store'}
        </a>
      )}

      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 left-1/2 z-[70] -translate-x-1/2 flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium shadow-xl ${
            toast === 'Хуулагдлаа'
              ? 'border-green-500/30 bg-stone-900/95 text-green-300'
              : 'border-red-500/30 bg-stone-900/95 text-red-300'
          }`}
        >
          {toast === 'Хуулагдлаа' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          {toast}
        </div>
      )}
    </div>
  );
}

function CopyRow({ label, display, hint, mono, copied, onCopy }: {
  label: string;
  display: string;
  hint?: string;
  mono?: boolean;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <p className="text-[11px] text-stone-500 leading-none mb-1">{label}</p>
        <p className={`text-white text-sm break-all ${mono ? 'font-mono' : ''}`}>{display}</p>
        {hint && hint !== display && <p className="text-stone-500 text-[11px] font-mono mt-0.5">{hint}</p>}
      </div>
      <button
        type="button"
        onClick={onCopy}
        aria-label={`${label} хуулах`}
        className={`flex shrink-0 items-center gap-1 min-h-11 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
          copied
            ? 'border-green-500/30 bg-green-500/10 text-green-300'
            : 'border-white/10 bg-white/5 text-stone-200 hover:bg-white/10 active:bg-white/15'
        }`}
      >
        {copied ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
        {copied ? 'Хуулагдлаа' : 'Хуулах'}
      </button>
    </div>
  );
}
