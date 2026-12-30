import { useState } from 'react';
import { listPurchaseHistory } from '../lib/purchaseHistory';
import { shrinkPhoto } from '../lib/publicAiVideo';
import { rememberAlbumPhoto } from '../lib/videoCoupon';

export default function VideoReturnBar({ albumId, albumName, isFree, photos, template }: {
  albumId: string;
  albumName: string;
  isFree: boolean;
  photos: { id: string; watermarked_url: string }[];
  template: string;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  async function ownedUrl(photoId: string): Promise<string> {
    const invoices = listPurchaseHistory().filter(e => e.albumId === albumId).map(e => e.invoiceId);
    for (const invoiceId of invoices) {
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/qpay/signed-urls`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
          Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({ invoiceId }),
      });
      const body = await res.json().catch(() => ({}));
      const hit = ((body.signedUrls ?? []) as { photoId?: string; signedUrl?: string; type?: string; expired?: boolean }[])
        .find(u => u.type === 'download' && u.photoId === photoId && u.signedUrl && !u.expired);
      if (hit?.signedUrl) return hit.signedUrl;
    }
    return '';
  }

  async function usePhoto(photo: { id: string; watermarked_url: string }) {
    setBusy(photo.id); setError('');
    try {
      const url = isFree ? photo.watermarked_url : await ownedUrl(photo.id);
      if (!url) { setError('Эхлээд энэ зургийг худалдаж авна уу. Дараа нь «Видеонд ашиглах» дарна.'); return; }
      const blob = await (await fetch(url)).blob();
      const dataUrl = await shrinkPhoto(new File([blob], 'album.jpg', { type: blob.type || 'image/jpeg' }));
      rememberAlbumPhoto(dataUrl);
      window.location.href = `/ai-video/try?template=${encodeURIComponent(template)}`;
    } catch {
      setError('Зургийг авч чадсангүй.');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="mb-4 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-3">
      <p className="text-amber-100 text-sm font-semibold mb-2">{albumName}: видеоонд ашиглах зургаа сонгоно уу</p>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {photos.slice(0, 24).map(p => (
          <button key={p.id} type="button" disabled={!!busy} onClick={() => usePhoto(p)}
            className="relative flex-shrink-0 w-20 h-20 rounded-xl overflow-hidden border border-white/10">
            <img src={p.watermarked_url} alt="" className="w-full h-full object-cover" />
            <span className="absolute inset-x-0 bottom-0 bg-black/70 text-[10px] py-0.5">{busy === p.id ? '…' : 'Видеонд'}</span>
          </button>
        ))}
      </div>
      {error && <p className="text-red-300 text-xs mt-2">{error}</p>}
    </div>
  );
}
