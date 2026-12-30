import { useEffect, useState } from 'react';
import { findAlbumsByCode } from '../lib/albumCode';
import { listPurchaseHistory } from '../lib/purchaseHistory';
import { shrinkPhoto } from '../lib/publicAiVideo';
import { rememberAlbumPhoto } from '../lib/videoCoupon';

interface OwnedPhoto { id: string; url: string; label: string }

async function ownedPhotos(): Promise<OwnedPhoto[]> {
  const out: OwnedPhoto[] = [];
  for (const entry of listPurchaseHistory().slice(0, 8)) {
    const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/qpay/signed-urls`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify({ invoiceId: entry.invoiceId }),
    });
    const body = await res.json().catch(() => ({}));
    const urls = (body.signedUrls ?? []) as { photoId?: string; signedUrl?: string; type?: string; expired?: boolean }[];
    for (const u of urls) {
      if (u.type !== 'download' || !u.signedUrl || u.expired) continue;
      out.push({ id: u.photoId || u.signedUrl, url: u.signedUrl, label: entry.albumName || 'Цомог' });
    }
  }
  return out;
}

export default function VideoAlbumPick({ template, onPicked, onClose }: {
  template: string;
  onPicked: (dataUrl: string) => void;
  onClose: () => void;
}) {
  const [owned, setOwned] = useState<OwnedPhoto[]>([]);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { ownedPhotos().then(setOwned).catch(() => setOwned([])); }, []);

  async function useUrl(url: string) {
    setBusy(true); setError('');
    try {
      const blob = await (await fetch(url)).blob();
      const file = new File([blob], 'album.jpg', { type: blob.type || 'image/jpeg' });
      const dataUrl = await shrinkPhoto(file);
      rememberAlbumPhoto(dataUrl);
      onPicked(dataUrl);
    } catch {
      setError('Зургийг нээж чадсангүй. Эхлээд цомгоос худалдаж авна уу.');
    } finally {
      setBusy(false);
    }
  }

  async function openAlbum() {
    setError('');
    const raw = code.trim();
    const link = raw.replace(/^https?:\/\/[^/]+/i, '').replace(/^\/?album\//, '').replace(/\/$/, '');
    if (/^[0-9a-fA-F-]{6,}$/.test(link) && link.length !== 6) {
      window.location.href = `/album/${link}?video=1&template=${encodeURIComponent(template)}`;
      return;
    }
    const hits = await findAlbumsByCode(raw);
    if (!hits[0]) { setError('Цомог олдсонгүй. Код эсвэл холбоосоо шалгана уу.'); return; }
    window.location.href = `/album/${hits[0].link}?video=1&template=${encodeURIComponent(template)}`;
  }

  return (
    <div className="fixed inset-0 z-50 bg-stone-950/90 p-4 overflow-y-auto">
      <div className="max-w-md mx-auto space-y-3">
        <div className="flex justify-between items-center">
          <h2 className="font-bold">Цомгоос зураг</h2>
          <button type="button" onClick={onClose} className="text-stone-400">Хаах</button>
        </div>
        {owned.length > 0 && (
          <div className="grid grid-cols-3 gap-2">
            {owned.map(p => (
              <button key={p.id} type="button" disabled={busy} onClick={() => useUrl(p.url)} className="rounded-xl overflow-hidden border border-white/10">
                <img src={p.url} alt={p.label} className="w-full aspect-square object-cover" />
              </button>
            ))}
          </div>
        )}
        <p className="text-stone-400 text-sm">Цомгийн код, QR эсвэл холбоос</p>
        <input value={code} onChange={e => setCode(e.target.value)} className="w-full bg-stone-900 border border-white/10 rounded-xl px-3 py-2" placeholder="BDB02C эсвэл холбоос" />
        <button type="button" onClick={openAlbum} className="w-full bg-amber-500 text-stone-950 font-bold rounded-xl py-3">Цомог нээх</button>
        <p className="text-stone-500 text-xs">Зураг худалдаж авсны дараа цомог дээрээс «Видеонд ашиглах» дарна. Худалдан авалтын шимтгэл хэвээр.</p>
        {error && <p className="text-red-300 text-sm">{error}</p>}
      </div>
    </div>
  );
}
