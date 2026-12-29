import { useState } from 'react';
import { CheckCircle2, Copy } from 'lucide-react';
import { copyText } from '../lib/browserEnv';

export default function InvoiceNumberLine({
  value, compact = false,
}: {
  value?: string | null;
  compact?: boolean;
}) {
  const invoice = (value ?? '').trim();
  const [copied, setCopied] = useState(false);
  if (!invoice) return null;

  async function copy() {
    const ok = await copyText(invoice);
    if (!ok) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  return (
    <div className={`flex items-center gap-2 ${compact ? '' : 'flex-wrap'}`}>
      <p className="text-stone-400 text-xs min-w-0">
        Нэхэмжлэлийн дугаар:{' '}
        <span className="font-mono text-stone-100 select-all">{invoice}</span>
      </p>
      <button
        type="button"
        onClick={() => { void copy(); }}
        aria-label="Нэхэмжлэлийн дугаар хуулах"
        className={`flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${
          copied
            ? 'border-green-500/30 bg-green-500/10 text-green-300'
            : 'border-white/10 bg-white/5 text-stone-200 hover:bg-white/10'
        }`}
      >
        {copied ? <CheckCircle2 className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
        {copied ? 'Хуулагдлаа' : 'Хуулах'}
      </button>
    </div>
  );
}
