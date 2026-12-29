import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import AiVideoShowcase from '../components/AiVideoShowcase';
import BrandMark from '../components/BrandMark';

const FN_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/album-video`;
const ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

interface ShareState {
  shareId: string;
  title: string;
  videoUrl: string;
  posterUrl: string;
}

export default function VideoSharePage() {
  const { shareId = '' } = useParams();
  const [share, setShare] = useState<ShareState | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!/^[A-Za-z0-9]{12,24}$/.test(shareId)) {
      setError('Видео олдсонгүй');
      return;
    }
    fetch(`${FN_URL}/public/share?id=${encodeURIComponent(shareId)}`, {
      headers: { Authorization: `Bearer ${ANON_KEY}`, apikey: ANON_KEY },
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.videoUrl) throw new Error(data?.error || 'Видео олдсонгүй');
        setShare(data as ShareState);
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Видео олдсонгүй'));
  }, [shareId]);

  return (
    <div className="min-h-screen bg-stone-950 text-white">
      <header className="border-b border-white/10 px-4 py-3">
        <Link to="/" aria-label="Нүүр"><BrandMark /></Link>
      </header>
      <main className="max-w-md mx-auto px-4 py-6">
        <h1 className="text-2xl font-extrabold">Шинэ жилийн мэнд хүргэе!</h1>
        <p className="text-stone-400 text-sm mt-2">Энэ бол Zuragchin.mn дээр бүтээсэн шинэ жилийн видео.</p>
        {error && <p className="text-red-300 text-sm mt-4">{error}</p>}
        {share && (
          <video
            src={share.videoUrl}
            poster={share.posterUrl || undefined}
            controls
            autoPlay
            loop
            playsInline
            className="w-full rounded-3xl border border-white/10 bg-black mt-4"
          />
        )}
        <Link
          to="/ai-video/try"
          className="mt-4 w-full inline-flex items-center justify-center bg-gradient-to-r from-fuchsia-500 to-amber-500 text-stone-950 font-extrabold rounded-2xl py-3"
        >
          Өөрийн видеог бүтээх
        </Link>
      </main>
      <AiVideoShowcase />
    </div>
  );
}
