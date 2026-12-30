import { useEffect, useRef, useState } from 'react';
import { Download, Share2 } from 'lucide-react';
import { saveVideoToDevice } from '../lib/browserEnv';
import { listSavedVideoOrders, publicAiVideoApi, PublicVideoState } from '../lib/publicAiVideo';

function keepLabel(iso?: string) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `Хадгалагдах хугацаа: ${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} хүртэл`;
}

export default function MyAiVideos() {
  const [videos, setVideos] = useState<PublicVideoState[]>([]);
  const files = useRef<Record<string, File>>({});

  useEffect(() => {
    let cancel = false;
    const load = () => {
      publicAiVideoApi.mine(listSavedVideoOrders()).then(res => {
        if (cancel) return;
        const list = res.videos ?? [];
        setVideos(list);
        for (const video of list) {
          if (video.status === 'done' && video.shareId && !files.current[video.orderId]) {
            void fileFor(video).catch(() => {});
          }
        }
      }).catch(() => {});
    };
    load();
    const timer = setInterval(load, 5000);
    return () => { cancel = true; clearInterval(timer); };
  }, []);

  async function fileFor(video: PublicVideoState) {
    if (files.current[video.orderId]) return files.current[video.orderId];
    if (!video.shareId) throw new Error('share missing');
    const res = await fetch(`/api/video-share-media/${encodeURIComponent(video.shareId)}/video.mp4`);
    if (!res.ok) throw new Error('video fetch failed');
    const blob = await res.blob();
    const file = new File([blob], 'zuragchin-2027.mp4', { type: 'video/mp4' });
    files.current[video.orderId] = file;
    return file;
  }

  function share(video: PublicVideoState) {
    const caption = video.shareId
      ? `Шинэ жилийн мэнд хүргэе! Миний AI видеог үзээрэй: https://www.zuragchin.mn/v2/${video.shareId}`
      : 'Шинэ жилийн мэнд хүргэе!';
    void navigator.clipboard?.writeText(caption).catch(() => {});
    const ready = files.current[video.orderId];
    const send = (file: File) => {
      if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [file] })) return;
      void navigator.share({ files: [file] }).catch(() => {});
    };
    if (ready) { send(ready); return; }
    void fileFor(video).then(send).catch(() => {});
  }

  useEffect(() => {
    if (window.location.hash !== '#my-ai-videos') return;
    document.getElementById('my-ai-videos')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [videos.length]);

  return (
    <section id="my-ai-videos" className="space-y-3 scroll-mt-20">
      <h2 className="text-white font-semibold">Миний AI видеонууд</h2>
      {!videos.length && <p className="text-stone-500 text-sm">Одоогоор AI видео алга.</p>}
      {videos.map(video => (
        <article key={video.orderId} className="bg-stone-900 border border-white/10 rounded-2xl p-4 space-y-3">
          <p className="text-white font-medium">{video.title || 'AI видео'}</p>
          <p className="text-stone-500 text-xs">{keepLabel(video.keepUntil)}</p>
          {video.status === 'done' && video.videoUrl ? (
            <video src={video.videoUrl} controls playsInline className="w-full rounded-xl bg-black" />
          ) : (
            <p className="text-amber-200 text-sm">{video.status === 'failed' ? (video.error || 'Алдаа') : 'Видео хийгдэж байна'}</p>
          )}
          {video.status === 'done' && (
            <div className="flex gap-2">
              <button type="button" onClick={() => share(video)} className="flex-1 flex items-center justify-center gap-2 bg-white/10 rounded-xl py-2 text-sm">
                <Share2 className="w-4 h-4" /> Шэйрлэх
              </button>
              <button type="button" onClick={() => video.videoUrl && saveVideoToDevice(video.videoUrl, 'zuragchin-2027.mp4')} className="flex-1 flex items-center justify-center gap-2 bg-white/10 rounded-xl py-2 text-sm">
                <Download className="w-4 h-4" /> Татаж авах
              </button>
            </div>
          )}
        </article>
      ))}
    </section>
  );
}
