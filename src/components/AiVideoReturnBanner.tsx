import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { listSavedVideoOrders, publicAiVideoApi, PublicVideoState, rememberPublicVideo } from '../lib/publicAiVideo';

export default function AiVideoReturnBanner() {
  const [video, setVideo] = useState<PublicVideoState | null>(null);

  useEffect(() => {
    let cancel = false;
    const load = () => {
      publicAiVideoApi.mine(listSavedVideoOrders()).then(res => {
        if (cancel) return;
        const active = (res.videos ?? []).find(v => v.status === 'paid' || v.status === 'processing' || v.status === 'done' || v.status === 'failed');
        if (active) {
          rememberPublicVideo(active.orderId, active.key);
          setVideo(active);
        } else {
          setVideo(null);
        }
      }).catch(() => {});
    };
    load();
    const timer = setInterval(load, 4000);
    return () => { cancel = true; clearInterval(timer); };
  }, []);

  if (!video) return null;
  const ready = video.status === 'done';
  const failed = video.status === 'failed';
  const text = ready ? 'Your video is ready' : failed ? 'Video generation failed' : 'Your video is being made';
  const mn = ready ? 'Таны видео бэлэн боллоо' : failed ? 'Видео үүсгэж чадсангүй' : 'Таны видео хийгдэж байна';

  return (
    <Link
      to={`/ai-video/try?order=${encodeURIComponent(video.orderId)}&key=${encodeURIComponent(video.key)}`}
      className="block mx-4 mt-3 rounded-2xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-amber-100"
    >
      <span className="block text-sm font-semibold">{mn}</span>
      <span className="block text-xs text-amber-200/80">{text}</span>
    </Link>
  );
}
