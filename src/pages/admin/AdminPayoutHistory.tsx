import { formatTugrik } from '../../lib/saleFees';
import InvoiceNumberLine from '../../components/InvoiceNumberLine';

export interface PayoutHistoryRow {
  id: string;
  userId: string;
  name: string;
  amount: number;
  status: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  adminNote: string;
  at: string;
  invoiceNumber: string;
}

const STATUS: Record<string, { label: string; color: string }> = {
  pending:  { label: 'Хүлээгдэж буй', color: 'text-amber-400 bg-amber-500/10 border-amber-500/20' },
  approved: { label: 'Зөвшөөрсөн', color: 'text-blue-400 bg-blue-500/10 border-blue-500/20' },
  paid:     { label: 'Олгосон', color: 'text-green-400 bg-green-500/10 border-green-500/20' },
  rejected: { label: 'Татгалзсан', color: 'text-red-400 bg-red-500/10 border-red-500/20' },
};

function when(iso: string) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('mn-MN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export default function AdminPayoutHistory({
  rows, people, focusUserId, onFocus,
}: {
  rows: PayoutHistoryRow[];
  people: { id: string; name: string }[];
  focusUserId: string | null;
  onFocus: (userId: string | null) => void;
}) {
  const shown = focusUserId ? rows.filter(r => r.userId === focusUserId) : rows;
  const focusName = people.find(p => p.id === focusUserId)?.name;

  return (
    <section id="payout-history" className="scroll-mt-20 space-y-3">
      <div>
        <h2 className="text-white font-semibold">Шилжүүлсэн түүх</h2>
        <p className="text-stone-500 text-xs mt-1 leading-relaxed">
          Мөнгө татах хүсэлт хэрэглэгчээр бүртгэгдэнэ. Цомог бүрээр биш.
        </p>
      </div>

      <label className="block max-w-xs">
        <span className="text-stone-500 text-xs">Хүн</span>
        <select
          value={focusUserId ?? ''}
          onChange={e => onFocus(e.target.value || null)}
          className="mt-1 w-full bg-white/5 border border-white/10 text-white rounded-xl px-3 py-2.5 text-sm outline-none focus:border-amber-500/50"
        >
          <option value="">Бүгд</option>
          {people.map(p => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </label>

      {shown.length === 0 ? (
        <p className="text-stone-500 text-sm bg-white/5 border border-white/10 rounded-2xl px-4 py-8 text-center">
          {focusName ? `${focusName} — шилжүүлэг алга.` : 'Шилжүүлэг алга.'}
        </p>
      ) : (
        <div className="space-y-2">
          {shown.map(r => {
            const st = STATUS[r.status] ?? { label: r.status, color: 'text-stone-300 bg-white/5 border-white/10' };
            return (
              <article key={r.id} className="bg-white/5 border border-white/10 rounded-2xl px-4 py-3 space-y-1.5">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-white font-semibold">{formatTugrik(r.amount)}</p>
                  <span className={`text-xs font-semibold border px-2.5 py-0.5 rounded-full ${st.color}`}>{st.label}</span>
                </div>
                <p className="text-stone-200 text-sm">{r.name}</p>
                <p className="text-stone-400 text-xs break-all">
                  {r.bankName || 'Банк'} · <span className="font-mono text-stone-200">{r.accountNumber || '—'}</span>
                </p>
                {r.accountHolder && <p className="text-stone-500 text-xs">Дансны эзэн: {r.accountHolder}</p>}
                {r.invoiceNumber && <InvoiceNumberLine value={r.invoiceNumber} compact />}
                <p className="text-stone-500 text-xs">{when(r.at)}</p>
                {r.adminNote && (
                  <p className="text-stone-400 text-xs italic bg-stone-950/30 rounded-lg px-3 py-1.5">Тэмдэглэл: {r.adminNote}</p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
