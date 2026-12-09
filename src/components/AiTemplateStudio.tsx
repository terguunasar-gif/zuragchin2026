import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, ImagePlus, Loader2, CheckCircle2, Download } from 'lucide-react';
import { AiTemplatePublic, AI_CATEGORY_GRADIENT, AI_CATEGORY_LABELS } from '../lib/aiTemplates';
import {
  catalogLoginPath, createCatalogInvoice, createCatalogPreview, downloadCatalogHd,
  fetchCatalogStatus, recallCatalogKey, recallCatalogLast, rememberCatalogKey,
  rememberCatalogLast, rememberCatalogPurchase, type CatalogInvoice, type CatalogPreview,
} from '../lib/aiCatalog';
import { canvasToDataUrl, loadImage, saveHint, saveImageToDevice, scaleCanvas } from '../lib/aiBooth';
import { useAuth } from '../contexts/AuthContext';
import { useDownloadDays } from './LicenseConsent';
import BankLinks, { canOpenBankApps } from './BankLinks';

type Phase = 'view' | 'camera' | 'generating' | 'preview' | 'pay' | 'ready';

/** Загварын цонх: селфи → тамгатай жишээ → нэвтэрч QPay → HD татах. */
export default function AiTemplateStudio({
  template,
  resumeOrderId,
  onLockNav,
}: {
  template: AiTemplatePublic;
  resumeOrderId: string;
  onLockNav: (locked: boolean) => void;
}) {
  const navigate = useNavigate();
  const { session, loading: authLoading } = useAuth();
  const days = useDownloadDays();
  const [phase, setPhase] = useState<Phase>('view');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState('');
  const [orderId, setOrderId] = useState('');
  const [amount, setAmount] = useState(5000);
  const [accepted, setAccepted] = useState(false);
  const [invoice, setInvoice] = useState<CatalogInvoice | null>(null);
  const [payBusy, setPayBusy] = useState(false);
  const [hdUrl, setHdUrl] = useState('');
  const [hdBlob, setHdBlob] = useState<Blob | null>(null);
  const [saved, setSaved] = useState<'shared' | 'downloaded' | null>(null);
  const [camReady, setCamReady] = useState(false);
  const [camError, setCamError] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraFileRef = useRef<HTMLInputElement>(null);
  const orderRef = useRef({ id: '', name: template.name, amount: 5000 });
  const saving = useRef(false);

  useEffect(() => { onLockNav(phase !== 'view'); }, [phase, onLockNav]);

  useEffect(() => {
    if (authLoading) return;
    const id = resumeOrderId || recallCatalogLast(template.id);
    if (!id) return;
    let cancel = false;
    fetchCatalogStatus(id, recallCatalogKey(id), true).then((st) => {
      if (cancel || st.templateId !== template.id) return;
      applyStatus(st, !!session);
    }).catch(() => { /* шинэ селфи авч болно */ });
    return () => { cancel = true; };
    // Нэвтрэлт ачаалсны дараа нэг удаа сэргээнэ.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template.id, resumeOrderId, authLoading]);

  useEffect(() => {
    if (phase !== 'camera') return;
    let stopped = false;
    setCamReady(false);
    setCamError(false);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamError(true);
      return;
    }
    navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
    }).then(async (stream) => {
      if (stopped) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
        setCamReady(true);
      }
    }).catch(() => { if (!stopped) setCamError(true); });
    return () => {
      stopped = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [phase]);

  useEffect(() => {
    if (phase !== 'pay' || !invoice?.invoiceId || !orderId) return;
    let n = 0;
    const timer = setInterval(() => {
      if (++n > 100) { clearInterval(timer); return; }
      fetchCatalogStatus(orderId, recallCatalogKey(orderId), false).then((st) => {
        if (st.status === 'paid') {
          clearInterval(timer);
          void finishPaid(st);
        }
      }).catch(() => { /* дараагийн шалгалт */ });
    }, 3000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, invoice?.invoiceId, orderId]);

  useEffect(() => () => { if (hdUrl) URL.revokeObjectURL(hdUrl); }, [hdUrl]);

  function applyStatus(st: CatalogPreview, signedIn: boolean) {
    setOrderId(st.orderId);
    setAmount(st.amount || 5000);
    orderRef.current = { id: st.orderId, name: st.templateName || template.name, amount: st.amount || 5000 };
    if (st.preview) setPreview(st.preview);
    if (st.status === 'paid') {
      void finishPaid(st);
      return;
    }
    if (st.status === 'pending_payment' && st.qrImage) {
      setInvoice({
        status: st.status,
        amount: st.amount,
        invoiceId: st.invoiceId || '',
        qrImage: st.qrImage,
        qrText: st.qrText || '',
        urls: st.urls || [],
      });
      setPhase('pay');
      return;
    }
    if (st.status === 'expired') {
      setError('Жишээ зургийн хугацаа дууссан. Дахин селфи авна уу.');
      setPhase('view');
      return;
    }
    if (st.status === 'preview_ready') setPhase(signedIn && resumeOrderId ? 'pay' : 'preview');
  }

  async function finishPaid(st: CatalogPreview) {
    if (saving.current) return;
    saving.current = true;
    setPhase('ready');
    setError('');
    rememberCatalogPurchase({
      invoiceId: st.invoiceId || invoice?.invoiceId || orderRef.current.id,
      orderId: st.orderId || orderRef.current.id,
      templateName: st.templateName || orderRef.current.name,
      amount: st.amount || orderRef.current.amount,
    });
    if (hdBlob) return;
    try {
      const file = await downloadCatalogHd(st.orderId || orderRef.current.id, recallCatalogKey(st.orderId || orderRef.current.id));
      setHdBlob(file.blob);
      setHdUrl(URL.createObjectURL(file.blob));
    } catch (err) {
      saving.current = false;
      setError(err instanceof Error ? err.message : 'Зураг татаж чадсангүй');
    }
  }

  async function submit(dataUrl: string) {
    setPhase('generating');
    setError('');
    try {
      const res = await createCatalogPreview(template.id, dataUrl);
      rememberCatalogKey(res.orderId, res.key);
      rememberCatalogLast(template.id, res.orderId);
      applyStatus(res, !!session);
      setPhase('preview');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Зураг үүсгэхэд алдаа гарлаа');
      setPhase('camera');
    }
  }

  function snap() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    void submit(canvasToDataUrl(scaleCanvas(canvas, 1600), 0.85));
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError('');
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url);
      void submit(canvasToDataUrl(scaleCanvas(img, 1600), 0.85));
    } catch {
      setError('Зураг нээж чадсангүй. Өөр зураг сонгоно уу.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function buyHd() {
    if (authLoading) return;
    if (!session) {
      navigate(catalogLoginPath(template.slug || template.id, orderId));
      return;
    }
    setAccepted(false);
    setPhase('pay');
  }

  async function startPay() {
    if (!accepted || payBusy || !orderId) return;
    setPayBusy(true);
    setError('');
    try {
      const inv = await createCatalogInvoice(orderId, recallCatalogKey(orderId));
      if (inv.status === 'paid') {
        await finishPaid({ orderId, key: '', status: 'paid', amount: inv.amount, templateId: template.id, templateName: template.name, invoiceId: inv.invoiceId });
        return;
      }
      setInvoice(inv);
      setAmount(inv.amount);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Нэхэмжлэх үүсгэж чадсангүй';
      if (/Нэвтэрнэ үү/.test(msg)) navigate(catalogLoginPath(template.slug || template.id, orderId));
      else setError(msg);
    } finally {
      setPayBusy(false);
    }
  }

  async function saveHd() {
    if (!hdBlob) return;
    const result = await saveImageToDevice(hdBlob, 'zuragchin-ai.jpg');
    setSaved(result);
  }

  const priceLabel = `₮${amount.toLocaleString('en-US')}`;

  return (
    <div>
      {phase === 'view' && (
        template.preview_url ? (
          <img src={template.preview_url} alt={template.name} className="w-full max-h-[52vh] object-contain rounded-2xl bg-stone-900" />
        ) : (
          <div className={`aspect-[3/4] max-h-[52vh] rounded-2xl bg-gradient-to-br ${AI_CATEGORY_GRADIENT[template.category] ?? 'from-stone-700 to-stone-900'}`} />
        )
      )}

      {phase === 'camera' && (
        <div className="relative bg-black rounded-2xl overflow-hidden aspect-[3/4] max-h-[52vh]">
          {!camError && (
            <video ref={videoRef} playsInline muted autoPlay className="absolute inset-0 w-full h-full object-cover -scale-x-100" />
          )}
          {!camReady && !camError && (
            <div className="absolute inset-0 flex items-center justify-center"><Loader2 className="w-8 h-8 text-amber-400 animate-spin" /></div>
          )}
          {camError && (
            <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-stone-300 text-sm">
              Камер нээгдсэнгүй. Доорх товчоор камер эсвэл галерейгээс зургаа оруулна уу.
            </div>
          )}
        </div>
      )}

      {phase === 'generating' && (
        <div className="rounded-2xl bg-stone-900 border border-white/10 min-h-[40vh] flex flex-col items-center justify-center gap-3 px-6 text-center">
          <Loader2 className="w-10 h-10 text-amber-400 animate-spin" />
          <p className="text-white font-semibold">AI зураг бүтээж байна</p>
          <p className="text-stone-400 text-sm">Минут хүртэл үргэлжилж болно. Энэ цонхыг хаахгүй хүлээнэ үү.</p>
        </div>
      )}

      {(phase === 'preview' || phase === 'pay') && preview && (
        <img src={preview} alt="Бага нягтралтай жишээ" draggable={false} className="w-full max-h-[48vh] object-contain rounded-2xl bg-stone-900" />
      )}

      {phase === 'ready' && (
        hdUrl ? (
          <img src={hdUrl} alt="HD зураг" className="w-full max-h-[52vh] object-contain rounded-2xl bg-stone-900" />
        ) : (
          <div className="rounded-2xl bg-stone-900 min-h-[30vh] flex flex-col items-center justify-center gap-3 px-6">
            {error ? (
              <button type="button" onClick={() => { void finishPaid({ orderId, key: '', status: 'paid', amount, templateId: template.id, templateName: template.name, invoiceId: invoice?.invoiceId || '' }); }}
                className="bg-amber-500 text-stone-950 font-bold px-5 py-3 rounded-2xl">Дахин татах</button>
            ) : <Loader2 className="w-8 h-8 text-amber-400 animate-spin" />}
          </div>
        )
      )}

      <div className="mt-4 text-center">
        <p className="text-white text-xl font-bold">{template.name}</p>
        {phase === 'view' && template.description && <p className="text-stone-400 mt-1">{template.description}</p>}
        {phase === 'view' && (
          <p className="text-stone-500 text-sm mt-2">{AI_CATEGORY_LABELS[template.category] ?? template.category} · 1–{template.max_people} хүн</p>
        )}
        {phase === 'camera' && (
          <p className="text-stone-400 text-sm mt-2">1–4 хүн нэг зургаар болно. Цээжнээс дээш, гэрэлтэй газар зогсоно уу.</p>
        )}
        {(phase === 'preview' || phase === 'pay') && (
          <p className="text-stone-400 text-sm mt-2">Энэ бол бага нягтралтай жишээ. «Zuragchin.mn» / «ЖИШЭЭ» тамгатай. HD зураг төлсний дараа тамгагүй татагдана.</p>
        )}
      </div>

      {error && <p className="mt-3 text-red-300 text-sm text-center">{error}</p>}

      <div className="mt-4 space-y-2">
        {phase === 'view' && (
          <button type="button" onClick={() => { setError(''); setPhase('camera'); }}
            className="w-full bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold py-4 rounded-2xl text-lg">
            📸 Селфи авах
          </button>
        )}

        {phase === 'camera' && (
          <>
            {camReady && (
              <button type="button" onClick={snap}
                className="w-full flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold py-4 rounded-2xl text-lg">
                <Camera className="w-5 h-5" /> Авах
              </button>
            )}
            {camError && (
              <button type="button" onClick={() => cameraFileRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold py-4 rounded-2xl text-lg">
                <Camera className="w-5 h-5" /> Камер нээх
              </button>
            )}
            <button type="button" onClick={() => fileRef.current?.click()}
              className="w-full flex items-center justify-center gap-2 bg-white/5 hover:bg-white/10 border border-white/15 text-white font-semibold py-3.5 rounded-2xl">
              <ImagePlus className="w-5 h-5 text-amber-400" /> Галерейгээс сонгох
            </button>
            <button type="button" onClick={() => setPhase('view')} className="w-full text-stone-400 text-sm py-2">Буцах</button>
            <input ref={cameraFileRef} type="file" accept="image/*" capture="user" className="hidden" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
          </>
        )}

        {phase === 'preview' && (
          <>
            <button type="button" onClick={buyHd} disabled={authLoading}
              className="w-full bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-stone-950 font-bold py-4 rounded-2xl text-lg">
              HD зургаа авах — {priceLabel}
            </button>
            <button type="button" onClick={() => setPhase('camera')} className="w-full text-stone-400 text-sm py-2">Өөр селфи авах</button>
          </>
        )}

        {phase === 'pay' && !invoice && (
          <div className="text-left space-y-3 bg-white/5 border border-white/10 rounded-2xl p-4">
            <p className="text-center text-amber-400 font-bold text-2xl">{priceLabel}</p>
            <p className="text-stone-400 text-xs leading-relaxed">
              Зургаа төлбөр хийснээс хойш {days} хоногийн дотор татаж авна. Хувийн хэрэглээнд зориулсан, дахин зарахгүй.
            </p>
            <label className="flex items-start gap-3 cursor-pointer">
              <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)}
                className="mt-1 h-4 w-4 shrink-0 accent-amber-500" />
              <span className="text-white text-sm font-semibold">Зөвшөөрч байна</span>
            </label>
            <button type="button" disabled={!accepted || payBusy} onClick={() => { void startPay(); }}
              className="w-full flex items-center justify-center gap-2 bg-amber-500 disabled:opacity-40 text-stone-950 font-bold py-3.5 rounded-2xl">
              {payBusy && <Loader2 className="w-4 h-4 animate-spin" />}
              QPay-ээр төлөх
            </button>
          </div>
        )}

        {phase === 'pay' && invoice && (
          <div className="text-center space-y-3">
            <p className="text-amber-300 text-sm">Төлбөр хүлээж байна…</p>
            <p className="text-white font-bold text-xl">{priceLabel}</p>
            <div className="bg-white rounded-2xl p-3 inline-block">
              {invoice.qrImage
                ? <img src={`data:image/png;base64,${invoice.qrImage}`} alt="QPay QR" width={200} height={200} className="block" />
                : <p className="text-stone-500 text-sm w-48 py-16">QR алга</p>}
            </div>
            <p className="text-stone-300 text-sm">QPay апп-аар уншуулж төлнө үү</p>
            {invoice.urls.length > 0 && (
              <div className="space-y-2 text-left">
                {canOpenBankApps && <p className="text-stone-500 text-xs text-center">Эсвэл апп-аар нээх:</p>}
                <BankLinks urls={invoice.urls} />
              </div>
            )}
          </div>
        )}

        {phase === 'ready' && hdBlob && (
          <div className="space-y-2">
            <div className="flex items-center justify-center gap-2 text-emerald-300 text-sm font-semibold">
              <CheckCircle2 className="w-4 h-4" /> Төлөгдсөн · тамгагүй HD
            </div>
            <button type="button" onClick={() => { void saveHd(); }}
              className="w-full flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold py-4 rounded-2xl text-lg">
              <Download className="w-5 h-5" /> Утсандаа хадгалах
            </button>
            {saved && <p className="text-stone-400 text-xs">{saveHint(saved)}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
