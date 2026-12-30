import { useEffect, useRef, useState } from 'react';
import { Download, Play, Share2 } from 'lucide-react';
import { saveVideoToDevice } from '../lib/browserEnv';
import { listSavedVideoOrders, publicAiVideoApi, PublicVideoState } from '../lib/publicAiVideo';

function keepLabel(iso?: string) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `Хадгалагдах хугацаа: ${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} хүртэл`;
}

function signedUrlExpiry(url: string, fallback?: string) {
  try {
    const token = new URL(url).searchParams.get('token');
    const payload = token?.split('.')[1];
    if (payload) {
      const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: number };
      if (json.exp) return json.exp * 1000;
    }
  } catch { /* signed URL shape can vary */ }
  const parsed = fallback ? Date.parse(fallback) : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
}

function urlFresh(url: string, expiresAt?: string) {
  if (!url) return false;
  const expiry = signedUrlExpiry(url, expiresAt);
  return expiry === 0 || expiry - Date.now() > 60_000;
}

function dedupe(videos: PublicVideoState[]) {
  const seen = new Set<string>();
  return videos.filter(video => {
    if (!video.orderId || seen.has(video.orderId)) return false;
    seen.add(video.orderId);
    return true;
  });
}

function posterFor(video: PublicVideoState) {
  if (video.shareId) return `/api/video-share-media/${encodeURIComponent(video.shareId)}/poster.jpg`;
  return video.posterUrl || '';
}

export default function MyAiVideos() {
  const [videos, setVideos] = useState<PublicVideoState[]>([]);
  const [activeId, setActiveId] = useState('');
  const [sources, setSources] = useState<Record<string, string>>({});
  const files = useRef<Record<string, File>>({});
  const players = useRef<Record<string, HTMLVideoElement | null>>({});

  useEffect(() => {
    let cancel = false;
    const load = () => {
      publicAiVideoApi.mine(listSavedVideoOrders()).then(res => {
        if (cancel) return;
        setVideos(dedupe(res.videos ?? []));
      }).catch(() => {});
    };
    load();
    const onShow = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('pageshow', load);
    const timer = setInterval(load, 15000);
    return () => {
      cancel = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('pageshow', load);
    };
  }, []);

  async function freshVideo(video: PublicVideoState) {
    const current = sources[video.orderId] || video.videoUrl;
    if (urlFresh(current, video.videoExpiresAt)) return current;
    const latest = await publicAiVideoApi.status(video.orderId, video.key);
    if (!latest.videoUrl) throw new Error('video missing');
    setVideos(current => dedupe(current.map(item => item.orderId === latest.orderId ? { ...item, ...latest } : item)));
    return latest.videoUrl;
  }

  async function play(video: PublicVideoState) {
    const url = await freshVideo(video);
    setSources(current => ({ ...current, [video.orderId]: url }));
    setActiveId(video.orderId);
  }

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

  async function download(video: PublicVideoState) {
    const url = await freshVideo(video);
    await saveVideoToDevice(url, 'zuragchin-2027.mp4');
  }

  useEffect(() => {
    if (window.location.hash !== '#my-ai-videos') return;
    document.getElementById('my-ai-videos')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [videos.length]);

  return (
    <section id="my-ai-videos" className="space-y-3 scroll-mt-20">
      <h2 className="text-white font-semibold">Миний AI видеонууд</h2>
      <p className="text-stone-500 text-xs">Зочин хэрэглэгчийн видео зөвхөн энэ төхөөрөмж дээр хадгалагдана. Өөр утас руу шилжих бол үр дүнгийн хуудасны хувийн холбоосыг хадгална уу.</p>
      {!videos.length && <p className="text-stone-500 text-sm">Одоогоор AI видео алга.</p>}
      {videos.map(video => {
        const poster = posterFor(video);
        const src = sources[video.orderId] || '';
        const playing = activeId === video.orderId && !!src;
        return (
          <article key={video.orderId} className="bg-stone-900 border border-white/10 rounded-2xl p-4 space-y-3">
            <p className="text-white font-medium">{video.title || 'AI видео'}</p>
            <p className="text-stone-500 text-xs">{keepLabel(video.keepUntil)}</p>
            {video.status === 'done' ? (
              <div className="relative overflow-hidden rounded-xl bg-black">
                {playing ? (
                  <video
                    ref={el => { players.current[video.orderId] = el; }}
                    src={src}
                    poster={poster || undefined}
                    controls
                    autoPlay
                    playsInline
                    preload="metadata"
                    className="w-full bg-black"
                    onError={() => {
                      void freshVideo(video).then(url => {
                        setSources(current => ({ ...current, [video.orderId]: url }));
                        const el = players.current[video.orderId];
                        if (el) { el.src = url; void el.play().catch(() => {}); }
                      }).catch(() => {});
                    }}
                  />
                ) : (
                  <button type="button" onClick={() => { void play(video).catch(() => {}); }} className="relative block w-full">
                    {poster ? (
                      <img src={poster} alt="" className="w-full aspect-[9/16] object-cover bg-black" />
                    ) : (
                      <span className="block w-full aspect-[9/16] bg-stone-800" />
                    )}
                    <span className="absolute inset-0 flex items-center justify-center">
                      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/55 text-white">
                        <Play className="h-7 w-7 fill-white" />
                      </span>
                    </span>
                  </button>
                )}
              </div>
            ) : (
              <p className="text-amber-200 text-sm">{video.status === 'failed' ? (video.error || 'Алдаа') : 'Видео хийгдэж байна'}</p>
            )}
            {video.status === 'done' && (
              <div className="flex gap-2">
                <button type="button" onClick={() => share(video)} className="flex-1 flex items-center justify-center gap-2 bg-white/10 rounded-xl py-2 text-sm">
                  <Share2 className="w-4 h-4" /> Шэйрлэх
                </button>
                <button type="button" onClick={() => { void download(video).catch(() => {}); }} className="flex-1 flex items-center justify-center gap-2 bg-white/10 rounded-xl py-2 text-sm">
                  <Download className="w-4 h-4" /> Татаж авах
                </button>
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
}
