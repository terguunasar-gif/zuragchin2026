import {
  FeeTotals, QPAY_FEE_LABEL, SITE_FEE_LABEL, formatTugrik, recordedSiteFeeDiffers,
} from '../lib/saleFees';

function MoneyCard({ label, value, tone = 'white' }: { label: string; value: string; tone?: 'white' | 'amber' | 'muted' | 'green' }) {
  const color = tone === 'green' ? 'text-green-400' : tone === 'amber' ? 'text-amber-300' : tone === 'muted' ? 'text-stone-300' : 'text-white';
  return (
    <div className="bg-white/5 border border-white/10 rounded-xl px-3 py-3 min-w-0">
      <p className="text-stone-500 text-[11px] leading-snug">{label}</p>
      <p className={`${color} text-base sm:text-lg font-semibold mt-1 break-words`}>{value}</p>
    </div>
  );
}

export function FeeSummaryCards({
  totals, netLabel, netValue, paidOut, pendingPayout, walletLeft,
}: {
  totals: FeeTotals;
  netLabel: string;
  netValue: number;
  paidOut: number;
  pendingPayout: number;
  /** Админ: бүх түрийвчийн үлдэгдэл. Зурагчинд харуулахгүй. */
  walletLeft?: number;
}) {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
      <MoneyCard label="Нийт борлуулалт" value={formatTugrik(totals.gross)} />
      <MoneyCard label={SITE_FEE_LABEL} value={`−${formatTugrik(totals.siteFee)}`} tone="amber" />
      <MoneyCard label={QPAY_FEE_LABEL} value={`−${formatTugrik(totals.qpayFee)}`} tone="muted" />
      <MoneyCard label={netLabel} value={formatTugrik(netValue)} tone="green" />
      <MoneyCard label="Олгосон" value={formatTugrik(paidOut)} tone="muted" />
      <MoneyCard label="Хүлээгдэж буй таталт" value={formatTugrik(pendingPayout)} tone="amber" />
      {walletLeft !== undefined && (
        <MoneyCard label="Түрийвчинд үлдсэн" value={formatTugrik(walletLeft)} tone="green" />
      )}
    </div>
  );
}

export function FeeLines({
  fees, netLabel, otherLabel, payout,
}: {
  fees: FeeTotals;
  netLabel: string;
  otherLabel?: string;
  /** Тухайн хүнд банкаар олгосон ба үлдэгдэл. Цомогт биш, түрийвчийн дүн. */
  payout?: { paid: number; remaining: number; shared: boolean } | null;
}) {
  if (fees.gross <= 0) {
    return <p className="text-stone-600 text-sm">—</p>;
  }
  const ai = recordedSiteFeeDiffers(fees.gross, fees.siteFee);
  return (
    <dl className="space-y-1 text-[13px] min-w-[10.5rem]">
      <Line label="Нийт борлуулалт" value={formatTugrik(fees.gross)} valueClass="text-white" />
      <Line label={SITE_FEE_LABEL} value={`−${formatTugrik(fees.siteFee)}`} valueClass="text-amber-300" />
      {ai && <p className="text-[10px] text-amber-400/80 leading-snug">AI зураг орсон тул сайтын шимтгэл 3%-аас их</p>}
      <Line label={QPAY_FEE_LABEL} value={`−${formatTugrik(fees.qpayFee)}`} valueClass="text-stone-400" />
      <Line label={netLabel} value={formatTugrik(fees.toPerson)} valueClass="text-green-400 font-semibold" />
      {payout && (
        <>
          <Line
            label={payout.shared ? 'Шилжүүлсэн (хүн)' : 'Шилжүүлсэн'}
            value={`−${formatTugrik(payout.paid)}`}
            valueClass="text-stone-300"
          />
          <Line
            label={payout.shared ? 'Үлдэгдэл (түрийвч)' : 'Үлдэгдэл'}
            value={formatTugrik(payout.remaining)}
            valueClass="text-white font-semibold"
          />
          {payout.shared && (
            <p className="text-[10px] text-stone-500 leading-snug">Таталт цомогт хуваагдаагүй. Энэ хүний түрийвч.</p>
          )}
        </>
      )}
      {otherLabel && fees.other >= 1 && (
        <Line label={otherLabel} value={formatTugrik(fees.other)} valueClass="text-stone-400" />
      )}
    </dl>
  );
}

function Line({ label, value, valueClass }: { label: string; value: string; valueClass: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-stone-500 leading-snug">{label}</dt>
      <dd className={`whitespace-nowrap ${valueClass}`}>{value}</dd>
    </div>
  );
}
