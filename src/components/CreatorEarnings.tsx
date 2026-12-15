import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { fetchAllPages } from '../lib/fetchAll';
import {
  FeeTotals, QPAY_FEE_RATE, PLATFORM_FEE_RATE, addFees, addSale, emptyFees, feePercentLabel,
  payoutBuckets, withdrawableBalance,
} from '../lib/saleFees';
import { FeeLines, FeeSummaryCards } from './FeeBreakdown';

interface AlbumFees {
  id: string;
  name: string;
  fees: FeeTotals;
}

const SALE_COLS = 'album_id,gross_amount,qpay_fee_amount,platform_fee_amount,owner_amount,photographer_pool_amount,photographer_id';

/**
 * Цомог үүсгэсэн хүний борлуулалт, шимтгэл, татах боломжтой үлдэгдэл.
 * Үлдэгдэл нь мөнгө татах (request_payout) функцтэй ижил эх үүсвэр.
 */
export default function CreatorEarnings({ hideWhenEmpty = false, reloadToken = 0, showPayoutLink = true }: {
  hideWhenEmpty?: boolean;
  reloadToken?: number;
  showPayoutLink?: boolean;
}) {
  const { profile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [totals, setTotals] = useState<FeeTotals>(emptyFees());
  const [albums, setAlbums] = useState<AlbumFees[]>([]);
  const [withdrawable, setWithdrawable] = useState(0);
  const [paidOut, setPaidOut] = useState(0);
  const [pendingPayout, setPendingPayout] = useState(0);

  useEffect(() => {
    if (!profile) return;
    let cancel = false;
    (async () => {
      setLoading(true);
      setError('');
      const uid = profile.id;
      const [albumRes, walletRes, payoutRes] = await Promise.all([
        supabase.from('albums').select('id,name,title').eq('owner_id', uid),
        supabase.from('wallets').select('pending_balance,settled_balance').eq('user_id', uid).maybeSingle(),
        supabase.from('payout_requests').select('amount,status').eq('user_id', uid),
      ]);
      if (cancel) return;
      if (albumRes.error) { setError(albumRes.error.message); setLoading(false); return; }

      const owned = (albumRes.data ?? []) as { id: string; name: string; title: string | null }[];
      const names = new Map(owned.map(a => [a.id, (a.title || a.name || 'Цомог').trim()]));
      const ids = owned.map(a => a.id);
      const byAlbum = new Map<string, FeeTotals>();
      for (const id of ids) byAlbum.set(id, emptyFees());

      if (ids.length > 0) {
        const sales = await fetchAllPages((from, to) =>
          supabase.from('purchases').select(SALE_COLS).eq('payment_status', 'paid').in('album_id', ids).order('id').range(from, to),
        );
        if (cancel) return;
        if (sales.error) { setError(sales.error.message); setLoading(false); return; }
        for (const p of sales.data ?? []) {
          const albumId = p.album_id as string;
          const cur = byAlbum.get(albumId) ?? emptyFees();
          byAlbum.set(albumId, addSale(cur, {
            gross: Number(p.gross_amount),
            qpay: Number(p.qpay_fee_amount),
            platform: Number(p.platform_fee_amount),
            owner: Number(p.owner_amount),
            photographerPool: Number(p.photographer_pool_amount),
            photographerIsOwner: p.photographer_id === uid,
          }, 'album-owner'));
        }
      }

      const rows = [...byAlbum.entries()]
        .map(([id, fees]) => ({ id, name: names.get(id) ?? 'Цомог', fees }))
        .filter(a => a.fees.gross > 0)
        .sort((a, b) => b.fees.gross - a.fees.gross);
      const sum = rows.reduce((s, a) => addFees(s, a.fees), emptyFees());
      const buckets = payoutBuckets((payoutRes.data ?? []) as { amount: number; status: string }[]);
      setTotals(sum);
      setAlbums(rows);
      setWithdrawable(withdrawableBalance(walletRes.data));
      setPaidOut(buckets.paid);
      setPendingPayout(buckets.pending);
      setLoading(false);
    })();
    return () => { cancel = true; };
  }, [profile, reloadToken]);

  if (!profile) return null;
  if (loading) {
    return (
      <div className="flex items-center gap-2 text-stone-500 text-sm py-4">
        <Loader2 className="w-4 h-4 animate-spin text-amber-400" /> Орлого ачаалж байна…
      </div>
    );
  }
  if (hideWhenEmpty && !error && totals.gross <= 0 && withdrawable <= 0 && paidOut <= 0 && pendingPayout <= 0) {
    return null;
  }

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-white font-semibold text-lg">Миний орлого</h2>
        <p className="text-stone-500 text-xs mt-1 leading-relaxed">
          Энгийн зурагт сайтын шимтгэл {feePercentLabel(PLATFORM_FEE_RATE)}, QPay {feePercentLabel(QPAY_FEE_RATE)} хасагдаж үлдсэн дүн түрийвчинд орно.
          Дээрх «Таны татан авах боломжтой дүн» нь одоогийн түрийвчийн үлдэгдэл (мөнгө татахад энэ дүнгээр шалгана).
          Цомог бүрийн мөр нь тухайн цомгоос танд орсон дүн.
        </p>
      </div>
      {error && (
        <p className="text-red-400 text-sm bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3">{error}</p>
      )}
      <FeeSummaryCards
        totals={totals}
        netLabel="Таны татан авах боломжтой дүн"
        netValue={withdrawable}
        paidOut={paidOut}
        pendingPayout={pendingPayout}
      />
      {showPayoutLink && (
        <div className="flex justify-end">
          <Link to="/dashboard/wallet" className="text-amber-300 text-sm hover:text-amber-200">Мөнгө татах →</Link>
        </div>
      )}
      {albums.length === 0 ? (
        <p className="text-stone-500 text-sm">Одоогоор төлөгдсөн борлуулалт алга.</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {albums.map(a => (
            <article key={a.id} className="bg-white/5 border border-white/10 rounded-2xl p-4">
              <h3 className="text-white font-medium text-sm mb-3 truncate">{a.name}</h3>
              <FeeLines fees={a.fees} netLabel="Таны татан авах боломжтой дүн" otherLabel="Өөр зурагчинд" />
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
