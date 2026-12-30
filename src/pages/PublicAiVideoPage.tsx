import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Camera, CheckCircle2, Download, ImagePlus, Loader2, Receipt, RefreshCw, Share2, Ticket, Images } from 'lucide-react';
import AiVideoReturnBanner from '../components/AiVideoReturnBanner';
import BrandMark from '../components/BrandMark';
import CouponScanner from '../components/CouponScanner';
import VideoAlbumPick from '../components/VideoAlbumPick';
import { saveVideoToDevice } from '../lib/browserEnv';
import { forgetCoupon, recallCoupon, rememberCoupon, takeAlbumPhoto } from '../lib/videoCoupon';
import {
  forgetPublicVideo, publicAiVideoApi, PublicVideoState, recallPublicVideo, rememberPublicVideo, shrinkPhoto,
} from '../lib/publicAiVideo';

type Step = 'upload' | 'pay' | 'generating' | 'ready' | 'failed';

export default function PublicAiVideoPage() {
  const [params] = useSearchParams();
  const [step, setStep] = useState<Step>('upload');
  const [price, setPrice] = useState(3000);
  const [preview, setPreview] = useState('');
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [order, setOrder] = useState<PublicVideoState | null>(null);
  const [saved, setSaved] = useState('');
  const [toast, setToast] = useState('');
  const [fileShare, setFileShare] = useState(false);
  const [shareReady, setShareReady] = useState(false);
  const [shareFailed, setShareFailed] = useState(false);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const shareFileRef = useRef<File | null>(null);
  const templateSlug = params.get('template') || 'ny-2027';
  const [title, setTitle] = useState('Шинэ он 2027');
  const [couponEnabled, setCouponEnabled] = useState(templateSlug === 'ny-2027');
  const [couponCode, setCouponCode] = useState('');
  const [couponOpen, setCouponOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [albumOpen, setAlbumOpen] = useState(false);
  const [saveEmail, setSaveEmail] = useState('');
  const [savePhone, setSavePhone] = useState('');
  const [saveMsg, setSaveMsg] = useState('');

  const stopPoll = () => { if (poll.current) { clearInterval(poll.current); poll.current = null; } };
  useEffect(() => () => stopPoll(), []);

  useEffect(() => {
    publicAiVideoApi.offer(templateSlug).then(o => {
      setPrice(o.price);
      setTitle(o.title);
      setCouponEnabled(o.couponEnabled !== false);
    }).catch(() => {});
    const queryCoupon = params.get('coupon') || '';
    const savedCoupon = queryCoupon ? rememberCoupon(queryCoupon) : recallCoupon();
    if (savedCoupon) { setCouponCode(savedCoupon); setCouponOpen(true); }
    const albumPhoto = takeAlbumPhoto();
    if (albumPhoto) setPreview(albumPhoto);
    const orderId = params.get('order') || '';
    const key = params.get('key') || '';
    const savedJob = orderId && key ? { orderId, key } : recallPublicVideo();
    if (!savedJob) return;
    publicAiVideoApi.status(savedJob.orderId, savedJob.key)
      .then(s => { rememberPublicVideo(s.orderId, s.key); applyState(s); })
      .catch(() => forgetPublicVideo());
    // Restore a saved order once on load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  function applyState(s: PublicVideoState) {
    setOrder(s);
    if (s.status === 'pending_payment') { setStep('pay'); startPoll(s.orderId, s.key); }
    else if (s.status === 'paid' || s.status === 'processing') { setStep('generating'); startPoll(s.orderId, s.key); }
    else if (s.status === 'done') { stopPoll(); setStep('ready'); }
    else if (s.status === 'failed') { stopPoll(); setStep('failed'); setError(s.error); }
    else if (s.status === 'expired') { stopPoll(); setStep('upload'); setError('Захиалгын хугацаа дууссан. Дахин эхлүүлнэ үү.'); }
  }

  function startPoll(orderId: string, key: string) {
    stopPoll();
    poll.current = setInterval(() => {
      publicAiVideoApi.status(orderId, key).then(applyState).catch(() => {});
    }, 3000);
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError('');
    try {
      setPreview(await shrinkPhoto(file));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Зураг уншиж чадсангүй');
    }
  }

  async function pay() {
    if (!preview) { setError('Эхлээд зургаа оруулна уу'); return; }
    if (!adult) { setError('Зураг насанд хүрсэн хүнийх болохыг батална уу'); return; }
    setBusy(true); setError('');
    try {
      const s = await publicAiVideoApi.invoice(preview, templateSlug, couponEnabled ? couponCode : '');
      if (couponCode) forgetCoupon();
      rememberPublicVideo(s.orderId, s.key);
      applyState(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Нэхэмжлэх үүсгэж чадсангүй');
    } finally {
      setBusy(false);
    }
  }

  async function retry() {
    if (!order) return;
    setBusy(true); setError('');
    try {
      applyState(await publicAiVideoApi.retry(order.orderId, order.key));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Дахин оролдож чадсангүй');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    try {
      const probe = new File([new Uint8Array(64)], 'zuragchin-2027.mp4', { type: 'video/mp4' });
      const canFiles = typeof navigator.canShare === 'function' && navigator.canShare({ files: [probe] });
      const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      setFileShare(Boolean(canFiles || (mobile && typeof navigator.share === 'function')));
    } catch {
      setFileShare(false);
    }
  }, []);

  useEffect(() => {
    shareFileRef.current = null;
    setShareReady(false);
    setShareFailed(false);
    if (step !== 'ready' || !order?.shareId) return;
    let cancelled = false;
    fetch(`/api/video-share-media/${encodeURIComponent(order.shareId)}/video.mp4`)
      .then(res => {
        if (!res.ok) throw new Error('video fetch failed');
        return res.blob();
      })
      .then(blob => {
        if (cancelled) return;
        shareFileRef.current = new File([blob], 'zuragchin-2027.mp4', { type: 'video/mp4' });
        setShareReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setShareReady(false);
          setShareFailed(true);
          setToast('Видеог шэйрлэхэд бэлдэж чадсангүй. Татаж аваад оруулна уу.');
        }
      });
    return () => { cancelled = true; };
  }, [step, order?.shareId]);

  const shareUrl = order?.shareId
    ? `https://www.zuragchin.mn/v2/${order.shareId}`
    : (order?.shareUrl || '');
  const shareCaption = shareUrl
    ? `Шинэ жилийн мэнд хүргэе! Миний AI видеог үзээрэй: ${shareUrl}`
    : 'Шинэ жилийн мэнд хүргэе!';

  async function copyShareText() {
    try {
      await navigator.clipboard.writeText(shareCaption);
      setToast('Холбоосыг хуулсан, тайлбарт буулгаарай');
    } catch {
      setToast('Холбоосыг хуулж чадсангүй');
    }
  }

  function shareVideoFile() {
    const file = shareFileRef.current;
    if (!file || !shareReady) {
      setToast('Видео бэлдэж байна. Түр хүлээгээд дахин дарна уу.');
      return;
    }
    // Copy first, but do not await: Android Chrome drops the share gesture after a fetch or await.
    void navigator.clipboard?.writeText(shareCaption).catch(() => {});
    setToast('Холбоосыг хуулсан, тайлбарт буулгаарай');
    if (typeof navigator.canShare !== 'function' || !navigator.canShare({ files: [file] })) {
      setToast('Энэ утас видео файлаар шэйрлэж чадахгүй. Татаж аваад оруулна уу.');
      return;
    }
    // Files only. Facebook drops the video when text or a link is sent with the file.
    void navigator.share({ files: [file] }).catch(err => {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setToast('Шэйрлэж чадсангүй. Татаж аваад оруулна уу.');
    });
  }

  async function shareOnDesktop() {
    await copyShareText();
    if (!order?.videoUrl) return;
    const r = await saveVideoToDevice(order.videoUrl, 'zuragchin-2027.mp4');
    setSaved(r === 'manual' ? 'Видеог шинэ цонхонд нээлээ. Удаа дарж хадгална уу.' : 'Татаж авлаа');
  }

  return (
    <div className="min-h-screen bg-stone-950 text-white">
      <header className="border-b border-white/10 px-4 py-3 flex items-center gap-3">
        <Link to="/" className="text-stone-400 hover:text-white" aria-label="Нүүр"><ArrowLeft className="w-5 h-5" /></Link>
        <BrandMark />
        <Link to="/my-purchases#my-ai-videos" className="ml-auto inline-flex items-center gap-1.5 border border-emerald-400/40 text-emerald-300 font-semibold text-sm px-3 py-1.5 rounded-xl">
          <Receipt className="w-4 h-4" /> Төлсөн
        </Link>
      </header>
      <AiVideoReturnBanner />
      <main className="max-w-md mx-auto px-4 py-6 pb-24">
        <p className="text-fuchsia-300 text-xs font-semibold mb-2">{title}</p>
        <h1 className="text-2xl font-extrabold">Зургаа оруулаад видео бүтээнэ</h1>
        <p className="text-stone-400 text-sm mt-2">Нэг зураг оруулаад {couponCode && couponEnabled ? 'купоноор үнэгүй' : `${price.toLocaleString()}₮ төлнө`}. Дараа нь босоо видео гарна.</p>

        {step === 'upload' && (
          <div className="mt-6 space-y-4">
            <button type="button" onClick={() => fileRef.current?.click()}
              className="w-full aspect-[3/4] rounded-3xl border border-dashed border-white/20 bg-white/[0.03] overflow-hidden flex flex-col items-center justify-center gap-2">
              {preview ? <img src={preview} alt="Сонгосон зураг" className="w-full h-full object-cover" /> : (
                <>
                  <ImagePlus className="w-8 h-8 text-fuchsia-300" />
                  <span className="text-sm text-stone-300">Зураг оруулах</span>
                </>
              )}
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => fileRef.current?.click()}
                className="flex items-center justify-center gap-2 bg-white/10 border border-white/10 rounded-2xl py-3 font-semibold text-sm">
                <ImagePlus className="w-5 h-5" /> Зураг оруулах
              </button>
              <button type="button" onClick={() => cameraRef.current?.click()}
                className="flex items-center justify-center gap-2 bg-white/10 border border-white/10 rounded-2xl py-3 font-semibold text-sm">
                <Camera className="w-5 h-5" /> Камер нээх
              </button>
              <button type="button" disabled={!couponEnabled} onClick={() => setCouponOpen(v => !v)}
                className="flex items-center justify-center gap-2 bg-white/10 border border-white/10 rounded-2xl py-3 font-semibold text-sm disabled:opacity-40">
                <Ticket className="w-5 h-5" /> Купон ашиглах
              </button>
              <button type="button" onClick={() => setAlbumOpen(true)}
                className="flex items-center justify-center gap-2 bg-white/10 border border-white/10 rounded-2xl py-3 font-semibold text-sm">
                <Images className="w-5 h-5" /> Цомгоос зураг
              </button>
            </div>
            {couponOpen && couponEnabled && (
              <div className="space-y-2">
                <input value={couponCode} onChange={e => setCouponCode(rememberCoupon(e.target.value))}
                  placeholder="Купоны код" className="w-full bg-stone-900 border border-white/10 rounded-xl px-3 py-2 uppercase" />
                <button type="button" onClick={() => setScanOpen(true)} className="w-full bg-white/10 rounded-xl py-2 text-sm">QR уншуулах</button>
              </div>
            )}
            {scanOpen && <CouponScanner onClose={() => setScanOpen(false)} onCode={code => { setCouponCode(rememberCoupon(code)); setScanOpen(false); setCouponOpen(true); }} />}
            {albumOpen && <VideoAlbumPick template={templateSlug} onClose={() => setAlbumOpen(false)} onPicked={url => { setPreview(url); setAlbumOpen(false); }} />}
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
              onChange={e => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
            <input ref={cameraRef} type="file" accept="image/*" capture="user" className="hidden"
              onChange={e => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
            <label className="flex items-start gap-2 text-sm text-stone-300">
              <input type="checkbox" checked={adult} onChange={e => setAdult(e.target.checked)} className="mt-1 accent-amber-500" />
              Зураг дээрх хүн насанд хүрсэн бөгөөд би өөрөө эсвэл зөвшөөрөлтэй хүн.
            </label>
            <button type="button" onClick={pay} disabled={busy}
              className="w-full bg-gradient-to-r from-fuchsia-500 to-amber-500 text-stone-950 font-bold rounded-2xl py-3 disabled:opacity-60">
              {busy ? 'Үүсгэж байна…' : couponCode && couponEnabled ? 'Купоноор үүсгэх' : `Төлөөд үүсгэх · ${price.toLocaleString()}₮`}
            </button>
          </div>
        )}

        {step === 'pay' && order && (
          <div className="mt-6 text-center space-y-4">
            <div className="inline-flex items-center gap-2 text-amber-300 text-sm"><RefreshCw className="w-4 h-4 animate-spin" /> Төлбөр хүлээж байна…</div>
            <p className="text-2xl font-bold">₮{order.amount.toLocaleString()}</p>
            {order.urls?.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                {order.urls.map((u, i) => (
                  <a key={i} href={u.link} className="flex flex-col items-center gap-1.5 bg-white/5 border border-white/10 rounded-xl p-2.5 text-xs text-stone-300">
                    {u.logo ? <img src={u.logo} alt="" className="w-9 h-9 rounded-lg" /> : <div className="w-9 h-9 rounded-lg bg-white/10" />}
                    <span className="leading-tight line-clamp-2">{u.name}</span>
                  </a>
                ))}
              </div>
            )}
            {order.qrImage && (
              <div className="bg-white rounded-2xl p-4 inline-block">
                <img src={`data:image/png;base64,${order.qrImage}`} alt="QPay QR" className="w-56 h-56" />
              </div>
            )}
            <p className="text-stone-400 text-sm">Банкны аппаараа QR уншуулж төлнө үү. Төлсний дараа видео үүсэж эхэлнэ.</p>
          </div>
        )}

        {step === 'generating' && (
          <div className="mt-10 flex flex-col items-center gap-3 text-center">
            <Loader2 className="w-8 h-8 text-fuchsia-300 animate-spin" />
            <p className="font-semibold">Видео бүтээж байна…</p>
            <p className="text-stone-400 text-sm">1–3 минут болно. Энэ хуудсыг хааж болно, буцаж ирээд үргэлжилнэ.</p>
          </div>
        )}

        {step === 'ready' && order?.videoUrl && (
          <div className="mt-6 space-y-3">
            <div className="flex items-center gap-2 text-green-400"><CheckCircle2 className="w-5 h-5" /> <span className="font-semibold">Бэлэн боллоо!</span></div>
            <video src={order.videoUrl} controls autoPlay loop playsInline className="w-full rounded-3xl border border-white/10 bg-black" />
            <button type="button" onClick={async () => {
              const r = await saveVideoToDevice(order.videoUrl, 'zuragchin-shine-on-2027.mp4');
              setSaved(r === 'manual' ? 'Видеог шинэ цонхонд нээлээ. Удаа дарж хадгална уу.' : 'Татаж авлаа');
            }} className="w-full flex items-center justify-center gap-2 bg-amber-500 text-stone-950 font-bold rounded-2xl py-3">
              <Download className="w-5 h-5" /> Татаж авах
            </button>
            {fileShare ? (
              <button type="button" onClick={shareVideoFile} disabled={!shareReady}
                className="w-full flex items-center justify-center gap-2 bg-white text-stone-950 rounded-2xl py-3 font-bold disabled:opacity-60">
                {shareReady || shareFailed ? <Share2 className="w-5 h-5" /> : <Loader2 className="w-5 h-5 animate-spin" />}
                {shareReady ? 'Шэйрлэх' : shareFailed ? 'Шэйрлэж чадсангүй' : 'Видео бэлдэж байна…'}
              </button>
            ) : (
              <button type="button" onClick={shareOnDesktop}
                className="w-full flex items-center justify-center gap-2 bg-white text-stone-950 rounded-2xl py-3 font-bold">
                <Share2 className="w-5 h-5" /> Шэйрлэх
              </button>
            )}
            {saved && <p className="text-stone-400 text-xs text-center">{saved}</p>}
            {toast && <p className="text-amber-200 text-xs text-center">{toast}</p>}
            <Link to="/my-purchases#my-ai-videos" className="w-full flex items-center justify-center gap-2 border border-emerald-400/40 text-emerald-300 font-semibold rounded-2xl py-3">
              <Receipt className="w-5 h-5" /> Төлсөн / Миний видео
            </Link>
            <p className="text-stone-500 text-xs">Зочин хэрэглэгчийн видео зөвхөн энэ төхөөрөмж дээр хадгалагдана.</p>
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3 space-y-2">
              <p className="text-sm font-semibold">Хувийн холбоос</p>
              <p className="text-stone-500 text-xs">Өөр утас руу шилжих бол энэ холбоосыг хадгалж авна уу. Хуваалцах холбоос /v/{order.shareId} ажилласаар байна.</p>
              <button type="button" onClick={() => {
                const link = `${window.location.origin}/my-purchases?order=${encodeURIComponent(order.orderId)}&key=${encodeURIComponent(order.key)}`;
                void navigator.clipboard?.writeText(link).catch(() => {});
                setSaveMsg('Хувийн холбоосыг хууллаа. Bookmark хийж хадгална уу.');
              }} className="w-full bg-white/10 rounded-xl py-2 text-sm">Хувийн холбоос хуулах</button>
              <p className="text-sm font-semibold pt-1">Утас эсвэл имэйлээр хадгалах</p>
              <input value={saveEmail} onChange={e => setSaveEmail(e.target.value)} type="email" placeholder="Имэйл" className="w-full bg-stone-900 border border-white/10 rounded-xl px-3 py-2 text-sm" />
              <input value={savePhone} onChange={e => setSavePhone(e.target.value)} inputMode="tel" placeholder="Утасны дугаар" className="w-full bg-stone-900 border border-white/10 rounded-xl px-3 py-2 text-sm" />
              <button type="button" onClick={() => {
                void publicAiVideoApi.saveContact(order.orderId, order.key, saveEmail, savePhone)
                  .then(() => setSaveMsg('Хадгаллаа. Дараа нь имэйлээрээ код авч видеог сэргээнэ.'))
                  .catch(err => setSaveMsg(err instanceof Error ? err.message : 'Хадгалж чадсангүй'));
              }} className="w-full bg-white/10 rounded-xl py-2 text-sm">Хадгалах</button>
              {saveMsg && <p className="text-stone-400 text-xs">{saveMsg}</p>}
            </div>
          </div>
        )}

        {step === 'failed' && (
          <div className="mt-6 space-y-3">
            <p className="text-red-300 text-sm flex items-start gap-2"><AlertCircle className="w-4 h-4 mt-0.5" /> {error || order?.error || 'Видео бүтсэнгүй'}</p>
            {order?.canRetry && (
              <button type="button" onClick={retry} disabled={busy} className="w-full bg-white/10 rounded-2xl py-3 font-semibold">Дахин оролдох</button>
            )}
          </div>
        )}

        {error && step !== 'failed' && <p className="text-red-400 text-sm mt-4">{error}</p>}
      </main>
    </div>
  );
}
