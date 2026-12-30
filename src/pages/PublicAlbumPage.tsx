import { applyBaseEdit, hasEdit, type PhotoAdjust, type PrintCrop } from '../lib/photoAdjust';
import { useEffect, useState, useCallback, useLayoutEffect, useMemo, useRef, Fragment, lazy, Suspense } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Download, Printer, ShoppingCart, X, Calendar, User, Image as ImageIcon, AlertCircle, ChevronDown, ChevronUp, ChevronLeft, Receipt, FolderOpen, ScanFace, Loader2, HandCoins, Square, Grid2x2, Grid3x3, Clapperboard, Trash2, CheckCircle2, Users, KeyRound, Copy, Share2, ScanLine, Search,
} from 'lucide-react';
// Нийтийн хуудас — нэвтрэлтээс хамааралгүй клиент (session гацалтад өртөхгүй)
import { publicDb as supabase, supabase as authDb, hasRole } from '../lib/supabase';
import { photoNumberMap, parsePhotoNumber } from '../lib/photoNumbers';
import { fetchAllPages } from '../lib/fetchAll';
import { albumOrFilter, isMissingColumnError, normalizeShareLink, readAlbumQuery } from '../lib/albumLink';
import { setAlbumGuideActive } from '../lib/albumGuide';
const QPAY_FN_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/qpay`;
import { loadCart, saveCart, getPendingInvoice, setPendingInvoice, listPurchaseHistory } from '../lib/purchaseHistory';
import { useI18n } from '../lib/i18n';
import { albumCode, codeUrl } from '../lib/albumCode';
import { LanguagePickerModal, LanguageSwitcher } from '../components/LanguagePicker';
import type { PrintPick } from '../components/PrintRequestModal';
import { saveImageToDevice } from '../lib/browserEnv';
import { clampOffset, offsetWrapStyle } from '../components/WatermarkOffset';
import { useAuth } from '../contexts/AuthContext';
import AlbumExpiredView from '../components/AlbumExpiredView';
import AlbumPinGate from '../components/AlbumPinGate';
import AiTemplateStrip from '../components/AiTemplateStrip';
import VideoReturnBar from '../components/VideoReturnBar';
import { albumLockState, savedAlbumKey } from '../lib/albumLock';
import { rememberAlbum } from '../lib/visitedAlbums';
import BrandMark from '../components/BrandMark';
import AlbumVideosGrid from '../components/AlbumVideosGrid';
import GuestPhotosSection, { GuestAddPhotoButton } from '../components/GuestPhotosSection';
import { GuestInfo, guestPhotoInfo } from '../lib/guestPhotos';
import { albumVideoApi, AlbumVideo, fetchAlbumVideos, fetchOwnerVideos, OwnerVideo } from '../lib/albumVideo';
import { usePageMeta } from '../seo/head';
import { previewPathFromUrl } from '../lib/thumbs';
import { formatPrintDay, printOrdersOpen } from '../lib/printDeadline';

// Цонхнууд нээгдэх үедээ л ачаалагдана — цомгийн эхний ачаалалд ~300KB JS-ийг хэмнэнэ.
const QrScanModal = lazy(() => import('../components/QrScanModal'));
const CheckoutModal = lazy(() => import('./checkout/CheckoutModal'));
const AlbumPurchaseGuide = lazy(() => import('../components/AlbumPurchaseGuide'));
const FaceSearchModal = lazy(() => import('../components/FaceSearchModal'));
const SaveImageViewer = lazy(() => import('../components/SaveImageViewer'));
const PrintRequestModal = lazy(() => import('../components/PrintRequestModal'));
const PriceOfferModal = lazy(() => import('../components/PriceOfferModal'));
const AlbumVideoCreator = lazy(() => import('../components/AlbumVideoCreator'));

export interface AlbumData {
  id: string;
  name: string;
  event_date: string;
  description: string;
  is_free: boolean;
  download_price: number;
  owner_id: string;
  organizer_name: string;
  watermark_layers?: WatermarkLayer[];
  watermark_type?: string;
  watermark_value?: string;
  watermark_position?: string;
  watermark_opacity?: number;
  watermark_logo_url?: string;
  expires_at?: string | null;
  free_activated?: boolean;
  /** Зурагчин үнийн санал хүлээн авах эсэх (update-40) */
  accept_offers?: boolean;
  /** NULL = угаалгах хязгааргүй */
  print_deadline?: string | null;
}

export interface PhotoData {
  id: string;
  watermarked_url: string;
  title: string;
  photographer_id: string;
  print_prices: Record<string, number>;
  folder_id?: string | null;
  source?: string | null;
  /** Зураг тус бүрийн татах үнэ. null бол цомгийн үнэ */
  download_price?: number | null;
  /** Зурагчны өгсөн нэр (update-50) */
  name?: string | null;
  /** Жижиг (~640px) хувилбар — сүлжээнд ашиглана. Хуучин зурагт null */
  thumb_url?: string | null;
}

/** Зургийн татах үнэ: AI бүүт → админы үнэ, зурагчны тавьсан үнэ → цомгийн анхдагч үнэ */
export function photoDownloadPrice(photo: PhotoData, album: AlbumData, aiPrice: number): number {
  if (photo.source === 'ai_booth') return aiPrice;
  if (album.is_free) return 0;
  if (photo.download_price !== null && photo.download_price !== undefined) return Number(photo.download_price);
  return Number(album.download_price ?? 0);
}

interface AlbumFolder { id: string; name: string; }

/** Цомгийн сүлжээнд нэг удаад зурах зургийн тоо */
const GRID_PAGE = 60;

/** platform_settings-д утга байхгүй үеийн AI зургийн үнэ (qpay функцтэй ижил) */
const AI_ALBUM_PRICE_DEFAULT = 3000;

/** Хавтасны шүүлтүүр: 'all' | 'ai' | 'other' | хавтасны id */
type FolderFilter = string;

export interface CartItem {
  id: string;
  photoId: string;
  photographerId: string;
  previewUrl: string;
  filename: string;
  type: 'download' | 'print';
  printSize?: string;
  price: number;
}

interface WatermarkLayer {
  id: string;
  type: 'text' | 'logo' | 'tiled-text';
  text: string;
  fontSize: number;
  color: string;
  logoUrl: string;
  logoSize?: number;
  position: string;
  opacity: number;
  offsetX?: number;
  offsetY?: number;
}

const PRINT_SIZE_LABELS: Record<string, string> = {
  '10x15': '10×15 см', '13x18': '13×18 см', '15x21': '15×21 см (A5)',
  '20x30': '20×30 см', '30x40': '30×40 см', '40x60': '40×60 см',
  'A4': 'A4 (21×29.7)', '21x30': '21×30 см', 'digital': 'Дижитал файл',
};

const POS_STYLE: Record<string, React.CSSProperties> = {
  'top-left':      { top: '6%', left: '4%' },
  'top-center':    { top: '6%', left: '50%', transform: 'translateX(-50%)' },
  'top-right':     { top: '6%', right: '4%' },
  'middle-left':   { top: '50%', left: '4%', transform: 'translateY(-50%)' },
  'middle-center': { top: '50%', left: '50%', transform: 'translate(-50%,-50%)' },
  'middle-right':  { top: '50%', right: '4%', transform: 'translateY(-50%)' },
  'bottom-left':   { bottom: '6%', left: '4%' },
  'bottom-center': { bottom: '6%', left: '50%', transform: 'translateX(-50%)' },
  'bottom-right':  { bottom: '6%', right: '4%' },
  'center':        { top: '50%', left: '50%', transform: 'translate(-50%,-50%)' },
};

function getPosStyle(pos: string): React.CSSProperties {
  return POS_STYLE[pos] ?? POS_STYLE['bottom-right'];
}

/**
 * Цомгийн тамганы давхаргууд. watermark_value нь (хуучин цомогт) хэдэн MB байж болох тул
 * компонент дахин зурагдах бүрт биш, цомог өөрчлөгдөхөд л parse хийнэ (useMemo).
 */
function parseWmLayers(album: AlbumData | null): WatermarkLayer[] {
  if (!album) return [];
  let wmLayers: WatermarkLayer[] = [];
  if (album.watermark_type === 'layers' && album.watermark_value) {
    try {
      const parsed = JSON.parse(album.watermark_value);
      if (Array.isArray(parsed) && parsed.length > 0) {
        wmLayers = parsed.map((l: any) => ({
          id: l.id || crypto.randomUUID(),
          type: l.type === 'image' ? 'logo' : l.type,
          text: l.text || '',
          fontSize: l.fontSize || 20,
          color: l.color || '#ffffff',
          logoUrl: l.imagePreview || '',
          logoSize: l.imageSize || 20,
          position: l.position || 'bottom-right',
          opacity: typeof l.opacity === 'number' ? (l.opacity <= 1 ? l.opacity : l.opacity / 100) : 0.7,
          offsetX: clampOffset(l.offsetX),
          offsetY: clampOffset(l.offsetY),
        }));
      }
    } catch { wmLayers = []; }
  }

  // watermark_layers column (хуучин формат)
  if (wmLayers.length === 0) {
    let parsedLayers = album.watermark_layers;
    if (typeof parsedLayers === 'string') {
      try { parsedLayers = JSON.parse(parsedLayers); } catch { parsedLayers = []; }
    }
    if (parsedLayers && Array.isArray(parsedLayers) && parsedLayers.length > 0) {
      wmLayers = parsedLayers;
    }
  }

  // Хамгийн хуучин нэг layer формат
  if (wmLayers.length === 0 && (album.watermark_type || album.watermark_value)) {
    wmLayers = [{
      id: 'legacy',
      type: album.watermark_type === 'image' ? 'logo' : 'text',
      text: album.watermark_value || '',
      fontSize: 20,
      color: '#ffffff',
      logoUrl: album.watermark_logo_url || '',
      logoSize: 20,
      position: album.watermark_position || 'bottom-right',
      opacity: album.watermark_opacity ?? 0.7,
    }];
  }
  return wmLayers;
}

export default function PublicAlbumPage() {
  const { shareLink: shareParam } = useParams<{ shareLink: string }>();
  const shareLink = normalizeShareLink(shareParam);
  const navigate = useNavigate();
  const location = useLocation();
  const { t, lang, locale } = useI18n();
  // Гадаад хэлээр үзэж буй зочид зөвхөн татаж авна (угаалгах захиалга монгол хэрэглэгчдэд)
  const allowPrint = lang === 'mn';

  const [album, setAlbum] = useState<AlbumData | null>(null);
  const printOpen = !album || printOrdersOpen(album.print_deadline);
  const [photos, setPhotos] = useState<PhotoData[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [guideOn, setGuideOn] = useState(false);
  useEffect(() => {
    if (!album) return;
    try {
      const raw = JSON.parse(localStorage.getItem(`zm_album_guide_${album.id}`) || 'null');
      const known = typeof raw?.name === 'string' && raw.name.trim().length >= 2;
      const q = new URLSearchParams(window.location.search);
      setGuideOn(known || !raw?.declined || q.get('later') === '1' || q.get('pay') === '1');
    } catch { setGuideOn(true); }
  }, [album?.id]);
  const [guidePaid, setGuidePaid] = useState<string | null>(null);
  const [printSelectorPhoto, setPrintSelectorPhoto] = useState<string | null>(null);
  const [folders, setFolders] = useState<AlbumFolder[]>([]);
  const [folderFilter, setFolderFilter] = useState<FolderFilter>('all');
  // Зурагчнаар шүүх (?ph=<photographer_id>)
  const [searchParams, setSearchParams] = useSearchParams();
  const [scanOpen, setScanOpen] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [phFilter, setPhFilter] = useState<string>(searchParams.get('ph') || '');
  const [focusPhoto, setFocusPhoto] = useState<string | null>(null);
  // Зураг харах хэмжээ: том (худалдан авах товчтой) / дунд / жижиг (олноор нь гүйлгэж хайх)
  const [view, setViewState] = useState<'large' | 'medium' | 'small'>(() => {
    try { const v = localStorage.getItem('zm_album_view'); return v === 'medium' || v === 'small' ? v : 'large'; } catch { return 'large'; }
  });
  const setView = (v: 'large' | 'medium' | 'small') => {
    setViewState(v);
    try { localStorage.setItem('zm_album_view', v); } catch { /* */ }
  };
  /** Жижиг харагдацаас зураг дээр дарахад том болгоод тэр зураг руу гүйлгэнэ */
  const openLarge = (id: string) => {
    setView('large');
    setFocusPhoto(id);
    setTimeout(() => document.getElementById(`photo-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
    setTimeout(() => setFocusPhoto(f => (f === id ? null : f)), 4000);
  };
  const [albumPhotographers, setAlbumPhotographers] = useState<{ photographer_id: string; name: string; photo_count: number }[]>([]);
  // Царайгаар хайх
  const [faceEnabled, setFaceEnabled] = useState(false);
  const [faceOpen, setFaceOpen] = useState(false);
  const [faceIds, setFaceIds] = useState<string[] | null>(null);
  const [aiPrice, setAiPrice] = useState<number>(AI_ALBUM_PRICE_DEFAULT);
  const { profile } = useAuth();
  // Үнэгүй хуваалцах цомог: эх зургийг шууд татах
  const [freeBusy, setFreeBusy] = useState<string | null>(null);
  // Үнэгүй цомгийн угаалгах хүсэлт (төлбөргүй)
  const [printPicks, setPrintPicks] = useState<PrintPick[]>([]);
  const [printReqOpen, setPrintReqOpen] = useState(false);
  const togglePrintPick = (photoId: string, previewUrl: string) => setPrintPicks(prev =>
    prev.some(p => p.photoId === photoId) ? prev.filter(p => p.photoId !== photoId) : [...prev, { photoId, previewUrl, size: '10x15', qty: 1 }]);
  const [freeViewer, setFreeViewer] = useState<{ url: string; name: string; hint: 'manual' | 'downloaded' | 'shared' } | null>(null);
  async function freeDownload(photoId: string) {
    setFreeBusy(photoId);
    try {
      const res = await fetch(`${QPAY_FN_URL}/free-download`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}` },
        body: JSON.stringify({ photoId }),
      });
      const data = await res.json();
      if (!res.ok || !data.signedUrl) throw new Error(data.error || 'error');
      try {
        // Цомгийн эзний засвар (байвал) эх зурагт хэрэгжинэ
        const base = data.adjust as (PhotoAdjust & PrintCrop) | undefined;
        const { result, blobUrl } = await saveImageToDevice(data.signedUrl, data.filename, hasEdit(base) ? b => applyBaseEdit(b, base) : undefined);
        if (result !== 'shared' && result !== 'cancelled') setFreeViewer({ url: result === 'manual' && !hasEdit(base) ? data.signedUrl : (blobUrl || data.signedUrl), name: data.filename, hint: result });
      } catch {
        setFreeViewer({ url: data.signedUrl, name: data.filename, hint: 'manual' });
      }
    } catch (e) {
      window.alert(t('Татаж чадсангүй:') + ' ' + (e instanceof Error ? e.message : ''));
    } finally {
      setFreeBusy(null);
    }
  }
  const [expired, setExpired] = useState<{ id: string; name: string; expiresAt: string; purged: boolean } | null>(null);
  const [pinGate, setPinGate] = useState<{ id: string; name: string } | null>(null);
  // AI видео (update-66)
  const [videos, setVideos] = useState<AlbumVideo[]>([]);
  const [ownerVideos, setOwnerVideos] = useState<OwnerVideo[] | null>(null);
  const [videoPhoto, setVideoPhoto] = useState<{ id: string; url: string } | null>(null);
  const [lockTokenState, setLockTokenState] = useState('');
  // Зочдын зураг (update-81)
  const [guestInfo, setGuestInfo] = useState<GuestInfo | null>(null);
  // Эзэн «Зочдын зураг» товч дарж тохиргоог нээсэн эсэх (багц аваагүй цомогт таб анхдагчаар харагдахгүй)
  const [guestSetup, setGuestSetup] = useState(false);
  // Үнийн санал хүлээн авах эсэх (эзэн асааж/унтраана)
  const [offerRatio, setOfferRatio] = useState<number | null>(null);
  // Цомогт AI видео бүтээх боломж (эзэн хааж болно)
  const [videoOn, setVideoOn] = useState(true);
  const [videoSaving, setVideoSaving] = useState(false);
  async function toggleVideo() {
    if (!album) return;
    const next = !videoOn;
    setVideoSaving(true);
    const { error } = await authDb.rpc('set_album_ai_video_enabled', { p_album_id: album.id, p_enabled: next });
    setVideoSaving(false);
    if (error) { window.alert(error.message); return; }
    setVideoOn(next);
    if (!next && folderFilter === 'videos' && !videos.length) setFolderFilter('all');
  }
  const [offerSaving, setOfferSaving] = useState(false);
  async function toggleOffers() {
    if (!album) return;
    const next = !album.accept_offers;
    setOfferSaving(true);
    const { error } = await authDb.rpc('set_album_offer_settings', { p_album_id: album.id, p_accept: next, p_auto_ratio: offerRatio });
    setOfferSaving(false);
    if (error) { window.alert(error.message); return; }
    setAlbum({ ...album, accept_offers: next });
  }
  // Цомгийн эзэн: зураг сонгож устгах
  const [delMode, setDelMode] = useState(false);
  const [delPicks, setDelPicks] = useState<Set<string>>(new Set());
  const [delBusy, setDelBusy] = useState(false);
  const toggleDelPick = (id: string) => setDelPicks(prev => {
    const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n;
  });
  async function deletePicked() {
    const ids = [...delPicks];
    if (!ids.length) return;
    if (!window.confirm(t('Сонгосон {n} зургийг цомгоос устгах уу? Буцаах боломжгүй.', { n: ids.length }))) return;
    setDelBusy(true);
    // Файлыг цэвэрлэхэд эх файлын замыг урьдчилан авна (эрх хүрэхгүй бол бичлэг л устгагдана)
    type PathRow = { id: string; original_url: string | null; preview_url: string | null; thumb_url?: string | null };
    const withThumb = await authDb.from('photo_uploads').select('id, original_url, preview_url, thumb_url').in('id', ids);
    const paths: PathRow[] | null = withThumb.error
      ? (await authDb.from('photo_uploads').select('id, original_url, preview_url').in('id', ids)).data
      : withThumb.data;
    const pathById = new Map((paths ?? []).map(r => [r.id, r]));
    const done: string[] = [];
    let hidden = 0, failed = 0;
    for (const id of ids) {
      const { data: res, error } = await authDb.rpc('delete_album_photo', { p_photo_id: id });
      if (error) { failed++; continue; }
      done.push(id);
      if (res === 'hidden') { hidden++; continue; }
      const r = pathById.get(id);
      if (r) {
        const orig = String(r.original_url ?? '').replace(/^photos-original\//, '');
        const prev = String(r.preview_url ?? '').includes('/photos-preview/') ? String(r.preview_url).split('/photos-preview/')[1]?.split('?')[0] : '';
        const thumb = previewPathFromUrl(r.thumb_url);
        await Promise.all([
          orig ? authDb.storage.from('photos-original').remove([orig]).catch(() => null) : null,
          prev ? authDb.storage.from('photos-preview').remove([prev]).catch(() => null) : null,
          thumb ? authDb.storage.from('photos-preview').remove([thumb]).catch(() => null) : null,
        ]);
      }
    }
    setPhotos(prev => prev.filter(p => !done.includes(p.id)));
    setCart(prev => prev.filter(c => !done.includes(c.photoId)));
    setDelPicks(new Set());
    setDelBusy(false);
    setDelMode(false);
    const parts = [t('{n} зураг устгагдлаа.', { n: done.length - hidden })];
    if (hidden) parts.push(t('{n} зураг худалдагдсан тул нуугдлаа (худалдан авагч татах боломжтой хэвээр).', { n: hidden }));
    if (failed) parts.push(t('{n} зургийг устгаж чадсангүй.', { n: failed }));
    window.alert(parts.join(' '));
  }

  const [cartReady, setCartReady] = useState(false);
  // Үнийн санал илгээх зураг
  const [offerPhoto, setOfferPhoto] = useState<PhotoData | null>(null);
  const [paidCount] = useState(() => { try { return listPurchaseHistory().length; } catch { return 0; } });

  useEffect(() => {
    if (shareLink) loadAlbum(shareLink);
    else { setLoading(false); setLoadError(false); setNotFound(true); }
  }, [shareLink]);

  // Сагсыг браузерт хадгална — өөр хуудас руу ороод буцаж ирэхэд хэвээр байна.
  useEffect(() => {
    if (album && cartReady) saveCart(album.id, cart);
  }, [album, cart, cartReady]);

  async function restoreCart(albumId: string, current: PhotoData[], albumForPrice: AlbumData, aiPrice: number) {
    // Хадгалсан сагсны үнийг одоогийн үнээр шинэчилнэ (үнэ өөрчлөгдсөн байж болно)
    const byId = new Map(current.map(p => [p.id, p]));
    const saved = loadCart<CartItem>(albumId).flatMap(c => {
      const photo = byId.get(c.photoId);
      if (!photo) return [];
      if (c.type === 'download') {
        // Үнэгүй (0₮) зураг сагсанд байх ёсгүй — шууд татна
        const price = photoDownloadPrice(photo, albumForPrice, aiPrice);
        return price > 0 ? [{ ...c, price }] : [];
      }
      const price = Number(photo.print_prices?.[c.printSize ?? ''] ?? 0);
      return price > 0 ? [{ ...c, price }] : [];
    });
    // Өмнө нь QPay нэхэмжлэх үүсгээд хуудаснаас гарсан бол төлөгдсөн эсэхийг шалгана.
    const pending = getPendingInvoice(albumId);
    if (pending) {
      try {
        const res = await fetch(`${QPAY_FN_URL}/check-payment/${pending}`, {
          headers: { Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}` },
        });
        const data = await res.json();
        if (data.isPaid) {
          setPendingInvoice(albumId, null);
          saveCart(albumId, []);
          setCart([]);
          setCartReady(true);
          navigate(`/receipt/${pending}`);
          return;
        }
      } catch { /* сүлжээний алдаа — сагсыг хэвээр үлдээнэ */ }
    }
    setCart(saved);
    setCartReady(true);
  }

  async function loadAlbum(rawLink: string) {
    setLoading(true);
    setNotFound(false);
    setLoadError(false);
    const link = normalizeShareLink(rawLink);
    if (!link) { setNotFound(true); setLoading(false); return; }
    // Цомгийн бүх тохиргоог НЭГ хүсэлтээр уншина (өмнө нь 4–5 тусдаа хүсэлт байсан).
    const BASE_COLS = 'id, name, title, event_date, description, is_free, download_price, owner_id, status, watermark_layers, watermark_type, watermark_value, watermark_position, watermark_opacity, watermark_logo_url, size_prices, expires_at, files_purged_at';
    const FULL_COLS = BASE_COLS + ', share_link, free_activated, print_deadline, accept_offers, offer_auto_accept_ratio, ai_video_enabled, face_search_enabled';
    const byLink = albumOrFilter(link);
    const read = (cols: string) => readAlbumQuery(() => supabase.from('albums').select(cols).or(byLink).maybeSingle());
    let res = await read(FULL_COLS);
    // Шинэ багана нэмэгдсэн боловч SQL ажиллуулаагүй үед л үндсэн баганаар уншина.
    let legacy = false;
    if (res.error && isMissingColumnError(res.error)) { legacy = true; res = await read(BASE_COLS); }
    if (res.error) { setLoadError(true); setLoading(false); return; }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const albumData = res.data as any;

    if (!albumData || (albumData.status !== 'active' && !albumData.files_purged_at)) { setNotFound(true); setLoading(false); return; }

    // Хугацаа дууссан бол зураг ачаалахгүй — сунгах хуудсыг харуулна
    if (albumData.files_purged_at || (albumData.expires_at && new Date(albumData.expires_at).getTime() < Date.now())) {
      setExpired({
        id: albumData.id,
        name: albumData.title || albumData.name,
        expiresAt: albumData.expires_at ?? albumData.files_purged_at,
        purged: !!albumData.files_purged_at,
      });
      setLoading(false);
      return;
    }
    setExpired(null);

    const albumId: string = albumData.id;
    // Кодоор нээсэн түлхүүр (санах ойд) байвал зургийг шууд түлхүүрээр уншина.
    const knownToken = savedAlbumKey(albumId);
    const PHOTO_COLS = 'id, preview_url, thumb_url, filename, photographer_id, print_prices, folder_id, source, download_price, title';
    const PHOTO_COLS_OLD = 'id, preview_url, filename, photographer_id, print_prices, folder_id, source, download_price, title';
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    type Rows = { data: any[] | null; error: { code?: string; message?: string } | null };
    const photoQuery = async (from?: number, to?: number): Promise<Rows> => {
      if (knownToken) {
        let q = supabase.rpc('locked_album_photos', { p_album_id: albumId, p_token: knownToken });
        if (from !== undefined && to !== undefined) q = q.range(from, to);
        return await q as Rows;
      }
      const run = async (cols: string) => {
        let q = supabase.from('photo_uploads').select(cols)
          .eq('album_id', albumId).is('hidden_at', null)
          .order('created_at', { ascending: true }).order('id', { ascending: true });
        if (from !== undefined && to !== undefined) q = q.range(from, to);
        return await q as Rows;
      };
      const r = await run(PHOTO_COLS);
      // thumb_url багана (update-photo-thumbs SQL) нэмэгдээгүй бол хуучнаар
      return r.error && isMissingColumnError(r.error) ? run(PHOTO_COLS_OLD) : r;
    };

    // Үлдсэн бүх хүсэлтийг ЗЭРЭГ явуулна — өмнө нь 8 хүсэлт нэг нэгээрээ хүлээлгэдэг байсан.
    const FIRST_PAGE = 60;
    const lockP = albumLockState(albumId);
    const ownerP = supabase.from('profiles').select('name').eq('id', albumData.owner_id).maybeSingle();
    const firstP = photoQuery(0, FIRST_PAGE - 1);
    // 1000-аас олон зурагтай цомог: 1000-аар нь хуудаслан бүгдийг уншина (Supabase max_rows)
    const allP = fetchAllPages((from, to) => photoQuery(from, to)) as Promise<Rows>;
    const foldersP = supabase.from('album_folders').select('id, name').eq('album_id', albumId)
      .order('sort_order', { ascending: true }).order('created_at', { ascending: true });
    const aiP = supabase.from('platform_settings').select('value').eq('key', 'ai_album_price').maybeSingle();
    const photographersP = supabase.rpc('album_public_photographers', { p_album_id: albumId });

    // Кодоор түгжээтэй цомог — код оруулаагүй бол зургийг харуулахгүй
    const lock = await lockP;
    if (lock.state === 'locked') {
      setPinGate({ id: albumId, name: albumData.title || albumData.name });
      setLoading(false);
      return;
    }
    setPinGate(null);
    const lockToken = lock.state === 'ok' ? lock.token : '';
    setLockTokenState(lockToken);

    const { data: ownerData } = await ownerP;
    setOfferRatio(legacy ? null : Number(albumData.offer_auto_accept_ratio) || null);
    setVideoOn(legacy ? true : albumData.ai_video_enabled !== false);
    setFaceEnabled(legacy ? false : !!albumData.face_search_enabled);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const owner = ownerData as any;
    const albumObj: AlbumData = {
      ...albumData,
      name: albumData.title || albumData.name,
      organizer_name: owner?.name ?? '',
      accept_offers: !legacy && albumData.accept_offers === true,
    };
    setAlbum(albumObj);

    // Зурагт тусдаа угаалгах үнэ тохируулаагүй бол цомгийн «Үнэ тариф»-ыг ашиглана.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const albumPrint = albumPrintPrices((albumData as any).size_prices);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mapRows = (rows: any[] | null): PhotoData[] => (rows ?? []).map((p: any) => {
      const own = p.print_prices && typeof p.print_prices === 'object' ? p.print_prices : {};
      return {
        id: p.id,
        watermarked_url: p.preview_url,
        thumb_url: p.thumb_url ?? null,
        title: p.filename ?? p.id,
        photographer_id: p.photographer_id,
        print_prices: Object.keys(own).length > 0 ? own : albumPrint,
        folder_id: p.folder_id ?? null,
        source: p.source ?? null,
        download_price: p.download_price ?? null,
        name: typeof p.title === 'string' && p.title.trim() ? p.title.trim() : null,
      };
    });

    // Эхний 60 зургийг шууд харуулна — бүх жагсаалт (1000 зураг ≈ 0.5 MB) араас нь ирнэ.
    const first = await firstP;
    const firstRows = first.error ? [] : (first.data ?? []);
    const complete = !first.error && firstRows.length < FIRST_PAGE;
    if (firstRows.length) {
      setPhotos(mapRows(firstRows));
      setLoading(false);
    }

    const [all, folderRes, aiSetting] = await Promise.all([complete ? first : allP, foldersP, aiP]);
    setFolders(((folderRes as { data: AlbumFolder[] | null }).data ?? []) as AlbumFolder[]);
    photographersP.then(({ data }) => setAlbumPhotographers((data ?? []) as { photographer_id: string; name: string; photo_count: number }[]));
    const mapped = mapRows(all.data);
    setPhotos(mapped);

    // Нүүр хуудасны хайлтаас ирсэн бол тухайн зураг руу гүйлгэнэ
    const focusId = searchParams.get('photo');
    if (focusId && mapped.some(p => p.id === focusId)) {
      setFocusPhoto(focusId);
      setTimeout(() => document.getElementById(`photo-${focusId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 400);
      setTimeout(() => setFocusPhoto(null), 6000);
    }
    // Нүүр хуудсанд «Таны цомог» товчоор буцаж орох боломжтой болгоно
    const coverPh = mapped.find(p => p.source !== 'ai_booth') ?? mapped[0];
    rememberAlbum({
      id: albumObj.id,
      name: albumObj.name,
      link: String(albumData.share_link || link),
      cover: coverPh ? (coverPh.thumb_url || coverPh.watermarked_url) : undefined,
    });
    // AI бүүтийн зургийн цомог дахь үнийг сайтын админ тогтооно
    const aiVal = Number((aiSetting.data as { value?: unknown } | null)?.value);
    const aiPr = Number.isFinite(aiVal) && aiVal >= 0 ? aiVal : AI_ALBUM_PRICE_DEFAULT;
    setAiPrice(aiPr);
    setLoading(false);
    await restoreCart(albumId, mapped, albumObj, aiPr);
    // AI видео — боловсруулж буйг ахиулаад жагсаалтыг уншина
    fetchAlbumVideos(albumId, lockToken).then(setVideos);
    albumVideoApi.advance(albumId).then(r => { if (r.done > 0) fetchAlbumVideos(albumId, lockToken).then(setVideos); });
  }

  const refreshVideos = useCallback(() => {
    if (!album) return;
    fetchAlbumVideos(album.id, lockTokenState).then(setVideos);
    if (profile && profile.id === album.owner_id) fetchOwnerVideos(album.id).then(setOwnerVideos);
  }, [album, lockTokenState, profile]);

  // Зочдын зургийн төлөв (эзэн эсэхээс хамаарна)
  useEffect(() => {
    if (!album || pinGate || expired) { setGuestInfo(null); return; }
    guestPhotoInfo(album.id).then(setGuestInfo);
  }, [album, profile, pinGate, expired]);

  // Эзэн нэвтэрсэн бол боловсруулж буй / нуусан видеог ч харна
  useEffect(() => {
    if (album && profile && profile.id === album.owner_id) fetchOwnerVideos(album.id).then(setOwnerVideos);
    else setOwnerVideos(null);
  }, [album, profile]);

  const addToCart = useCallback((item: Omit<CartItem, 'id'>) => {
    if (item.type === 'download' && !(item.price > 0)) return; // үнэгүй зургийг сагсанд хийхгүй
    const dup = cart.find(c =>
      c.photoId === item.photoId && c.type === item.type && c.printSize === item.printSize
    );
    if (dup) return;
    setCart(prev => [...prev, { ...item, id: crypto.randomUUID() }]);
  }, [cart]);

  const removeFromCart = (id: string) => setCart(prev => prev.filter(c => c.id !== id));

  /** QR-аар (томоор харуулах дэлгэцээс) зургийг сагсанд нэмнэ — анхдагчаар «Татах» */
  const addPhotoById = useCallback((photoId: string): { ok: boolean; message: string } => {
    const idx = photos.findIndex(p => p.id === photoId);
    const ph = photos[idx];
    if (!ph || !album) return { ok: false, message: t('Энэ зураг энэ цомогт алга') };
    const price = photoDownloadPrice(ph, album, aiPrice);
    if (!(price > 0)) {
      setFocusPhoto(ph.id);
      setTimeout(() => document.getElementById(`photo-${ph.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300);
      return { ok: true, message: t('Энэ зураг үнэгүй — цомгоос шууд татна уу') };
    }
    let existed = false;
    setCart(prev => {
      if (prev.some(c => c.photoId === ph.id)) { existed = true; return prev; }
      return [...prev, {
        id: crypto.randomUUID(), photoId: ph.id, photographerId: ph.photographer_id, previewUrl: ph.watermarked_url,
        filename: ph.title || ph.id, type: 'download', price,
      }];
    });
    return existed
      ? { ok: true, message: t('Энэ зураг аль хэдийн сагсанд байна') }
      : { ok: true, message: t('Зураг сагсанд нэмэгдлээ ✓') };
  }, [photos, album, aiPrice, t]);

  const handleScan = useCallback((text: string): { ok: boolean; message: string } => {
    try {
      const u = new URL(text);
      const add = u.searchParams.get('add');
      if (add) return addPhotoById(add);
      if (/\/album\//.test(u.pathname)) return { ok: false, message: t('Энэ нь цомгийн QR байна — зургийн хажууд байгаа QR-ийг уншуулна уу') };
    } catch { /* URL биш */ }
    return { ok: false, message: t('Zuragchin.mn-ийн зургийн QR биш байна') };
  }, [addPhotoById, t]);

  // Томоор харуулах дэлгэцийн QR-ийг утасны камераар уншуулж орсон: ?add=<зураг> → сагсанд нэмнэ
  const addParam = searchParams.get('add');
  const guideVisible = guideOn && !addParam;
  useLayoutEffect(() => {
    setAlbumGuideActive(guideVisible);
    return () => setAlbumGuideActive(false);
  }, [guideVisible]);
  useEffect(() => {
    if (!addParam || !cartReady || photos.length === 0) return;
    const r = addPhotoById(addParam);
    setNotice({ ok: r.ok, text: r.message });
    setTimeout(() => setNotice(null), 4000);
    const p = new URLSearchParams(searchParams);
    p.delete('add');
    // Хөтөч горимд: сонгосон зургийн жагсаалт (татах/угаалгах сонголт) шууд нээгдэнэ
    if (guideOn && r.ok) p.set('pay', '1');
    setSearchParams(p, { replace: true });
  }, [addParam, cartReady, photos.length]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Сагсан дахь зургийн сонголтыг солих: Татах ↔ Угаалгах (хэмжээ). Ижил сонголт аль хэдийн байвал давхардуулахгүй. */
  const changeCartItem = (id: string, type: 'download' | 'print', printSize: string | undefined, price: number) =>
    setCart(prev => {
      const cur = prev.find(c => c.id === id);
      if (!cur) return prev;
      const dup = prev.some(c => c.id !== id && c.photoId === cur.photoId && c.type === type && (type === 'download' || c.printSize === printSize));
      if (dup) return prev.filter(c => c.id !== id);
      return prev.map(c => (c.id === id ? { ...c, type, printSize: type === 'print' ? printSize : undefined, price } : c));
    });

  /** Сагсан дахь зургийн боломжит сонголтууд (татах үнэ + угаалгах хэмжээ/үнэ) */
  const cartOptions = (photoId: string): { type: 'download' | 'print'; size?: string; price: number }[] => {
    const ph = photos.find(p => p.id === photoId);
    if (!ph || !album) return [];
    const opts: { type: 'download' | 'print'; size?: string; price: number }[] = [];
    const dl = photoDownloadPrice(ph, album, aiPrice);
    if (dl > 0) opts.push({ type: 'download', price: dl });
    if (allowPrint && printOpen) for (const [size, price] of Object.entries(ph.print_prices || {})) {
      if (Number(price) > 0) opts.push({ type: 'print', size, price: Number(price) });
    }
    return opts;
  };
  const cartTotal = cart.reduce((s, i) => s + i.price, 0);

  // ── Хавтаснууд: AI бүүтийн зургууд автоматаар «AI бүүт»-д, хавтасгүй нь «Бусад»-д ──
  const isAi = (p: PhotoData) => p.source === 'ai_booth';
  const folderIds = new Set(folders.map(f => f.id));
  const inFolder = (p: PhotoData) => !!p.folder_id && folderIds.has(p.folder_id);
  const aiCount = photos.filter(isAi).length;
  const otherCount = photos.filter(p => !isAi(p) && !inFolder(p)).length;
  const faceSet = new Set(faceIds ?? []);
  const folderTabs: { key: string; label: string; count: number }[] = [
    ...(faceIds ? [{ key: 'mine', label: '🙂 ' + t('Миний зургууд'), count: photos.filter(p => faceSet.has(p.id)).length }] : []),
    { key: 'all', label: t('Бүгд'), count: photos.length },
    ...folders
      .map(f => ({ key: f.id, label: f.name, count: photos.filter(p => !isAi(p) && p.folder_id === f.id).length }))
      .filter(f => f.count > 0),
    ...(aiCount > 0 ? [{ key: 'ai', label: '✨ ' + t('AI бүүт'), count: aiCount }] : []),
    ...((ownerVideos ?? videos).length > 0 || (ownerVideos && videoOn)
      ? [{ key: 'videos', label: '🎬 ' + t('AI видео'), count: (ownerVideos ?? videos).length }] : []),
    ...(guestInfo && (guestInfo.photo_limit > 0 || (guestInfo.can_manage && guestSetup))
      ? [{ key: 'guests', label: '👥 ' + t('Зочдын зураг'), count: guestInfo.used }] : []),
    ...(otherCount > 0 && (folders.length > 0 || aiCount > 0) ? [{ key: 'other', label: t('Бусад'), count: otherCount }] : []),
  ];
  const visiblePhotos = photos.filter(p => !phFilter || p.photographer_id === phFilter).filter(p =>
    folderFilter === 'all' ? true
    : folderFilter === 'mine' ? faceSet.has(p.id)
    : folderFilter === 'ai' ? isAi(p)
    : folderFilter === 'other' ? !isAi(p) && !inFolder(p)
    : !isAi(p) && p.folder_id === folderFilter);

  const wmLayers = useMemo(() => parseWmLayers(album), [album]);
  // Зургийг хэсэгчлэн (60-аар) зурна — 1000 зурагтай цомогт бүх картыг нэг дор үүсгэдэг байсан.
  const orderedPhotos = folderFilter === 'mine' && faceIds
    ? [...visiblePhotos].sort((a, b) => faceIds.indexOf(a.id) - faceIds.indexOf(b.id))
    : visiblePhotos;
  const [renderLimit, setRenderLimit] = useState(GRID_PAGE);
  useEffect(() => { setRenderLimit(GRID_PAGE); }, [folderFilter, phFilter, album?.id]);
  // Зургийн дугаар (№) — томоор үзүүлэх дэлгэцийнхтэй ижил (цомог даяар давтагдахгүй)
  const numMap = useMemo(() => photoNumberMap(photos), [photos]);
  const [numQ, setNumQ] = useState('');
  const [numErr, setNumErr] = useState('');
  const findByNumber = () => {
    const n = parsePhotoNumber(numQ);
    if (!n) return;
    let id: string | null = null;
    for (const [k, v] of numMap) if (v === n) { id = k; break; }
    if (!id) { setNumErr(t('№{n} зураг энэ хэсэгт олдсонгүй', { n })); return; }
    setNumErr('');
    if (phFilter && photos.find(p => p.id === id)?.photographer_id !== phFilter) setPhFilter('');
    // Дугаар цомог даяар давтагдахгүй — өөр хавтсанд байвал «Бүгд» таб руу шилжинэ
    if (!visiblePhotos.some(p => p.id === id)) setFolderFilter('all');
    setView('large');
    setFocusPhoto(id);
    const target = id;
    setTimeout(() => document.getElementById(`photo-${target}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300);
    setTimeout(() => setFocusPhoto(f => (f === target ? null : f)), 5000);
  };
  useEffect(() => { setNumErr(''); }, [folderFilter]);
  // Тодруулах зураг (QR, хайлт, жижиг харагдацаас дарсан) зурагдсан байх ёстой
  useEffect(() => {
    if (!focusPhoto) return;
    const i = orderedPhotos.findIndex(p => p.id === focusPhoto);
    if (i >= 0) setRenderLimit(l => Math.max(l, Math.ceil((i + 1) / GRID_PAGE) * GRID_PAGE));
  }, [focusPhoto, orderedPhotos]);
  const hasMorePhotos = renderLimit < orderedPhotos.length;
  const moreRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = moreRef.current;
    if (!el || !hasMorePhotos) return;
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) setRenderLimit(l => l + GRID_PAGE);
    }, { rootMargin: '1500px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMorePhotos, renderLimit, view, delMode]);
  // Хэсэг бүр тусдаа багана — шинэ хэсэг нэмэгдэхэд дээрх зургууд байраа солихгүй
  const photoChunks: PhotoData[][] = [];
  for (let i = 0; i < Math.min(renderLimit, orderedPhotos.length); i += GRID_PAGE) {
    photoChunks.push(orderedPhotos.slice(i, Math.min(i + GRID_PAGE, renderLimit)));
  }

  usePageMeta(!loading && album && !loadError ? {
    title: `${album.name} — Zuragchin.mn`,
    description: (album.description || `${album.name} цомгийн зургууд. Өөрийн зургаа олж, утсандаа авна.`).slice(0, 180),
    path: location.pathname,
    robots: 'index,follow',
  } : !loading && loadError ? {
    title: 'Сүлжээ удаан байна — Zuragchin.mn',
    description: 'Холболт удаан эсвэл тасарсан байна.',
    path: location.pathname,
    robots: 'noindex,nofollow',
  } : !loading ? {
    title: 'Цомог олдсонгүй — Zuragchin.mn',
    description: 'Холбоос буруу эсвэл цомог идэвхгүй болсон байж болно.',
    path: location.pathname,
    robots: 'noindex,nofollow',
  } : null);

  if (loading) {
    return (
      <div className="min-h-screen bg-stone-950 flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-white/20 border-t-amber-500 rounded-full animate-spin" />
      </div>
    );
  }

  if (pinGate) {
    return (
      <>
        <LanguagePickerModal />
        <AlbumPinGate albumId={pinGate.id} albumName={pinGate.name} onUnlocked={() => shareLink && loadAlbum(shareLink)} />
      </>
    );
  }

  if (expired) {
    return (
      <>
        <LanguagePickerModal />
        <AlbumExpiredView albumId={expired.id} albumName={expired.name} expiresAt={expired.expiresAt}
          purged={expired.purged} onExtended={() => shareLink && loadAlbum(shareLink)} />
      </>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-stone-950 flex items-center justify-center p-6">
        <LanguagePickerModal />
        <div className="text-center max-w-sm">
          <div className="w-16 h-16 bg-white/5 rounded-full flex items-center justify-center mx-auto mb-4">
            <AlertCircle className="w-8 h-8 text-amber-400" />
          </div>
          <p className="text-white font-semibold text-xl mb-2">{t('Сүлжээ удаан байна')}</p>
          <p className="text-stone-400 text-sm mb-5">{t('Сүлжээ удаан байна. Дахин оролдоно уу.')}</p>
          <button type="button" onClick={() => loadAlbum(shareLink)}
            className="bg-amber-500 hover:bg-amber-400 text-stone-950 font-semibold px-5 py-2.5 rounded-xl">
            {t('Дахин оролдох')}
          </button>
        </div>
      </div>
    );
  }

  if (notFound || !album) {
    return (
      <div className="min-h-screen bg-stone-950 flex items-center justify-center p-6">
        <LanguagePickerModal />
        <div className="text-center max-w-sm">
          <div className="w-16 h-16 bg-white/5 rounded-full flex items-center justify-center mx-auto mb-4">
            <AlertCircle className="w-8 h-8 text-stone-500" />
          </div>
          <p className="text-white font-semibold text-xl mb-2">{t('Цомог олдсонгүй')}</p>
          <p className="text-stone-400 text-sm">{t('Холбоос буруу эсвэл цомог идэвхгүй болсон байж болно.')}</p>
        </div>
      </div>
    );
  }

  // Үнэгүй хуваалцах цомог идэвхжээгүй — зочдод харуулахгүй, эзэнд идэвхжүүлэх товч
  const isOwner = !!profile && profile.id === album.owner_id;
  const canManage = isOwner || (!!profile && hasRole(profile, 'admin'));
  const freeMode = album.is_free && album.free_activated !== undefined;
  if (freeMode && !album.free_activated && !isOwner) {
    return (
      <div className="min-h-screen bg-stone-950 flex items-center justify-center p-6">
        <LanguagePickerModal />
        <div className="text-center max-w-sm">
          <div className="w-16 h-16 bg-emerald-500/10 rounded-full flex items-center justify-center mx-auto mb-4">
            <FolderOpen className="w-8 h-8 text-emerald-400" />
          </div>
          <p className="text-white font-semibold text-xl mb-2">{album.name}</p>
          <p className="text-stone-400 text-sm">{t('Цомог бэлтгэгдэж байна. Удахгүй нээгдэнэ.')}</p>
        </div>
      </div>
    );
  }
  const freeActive = freeMode && !!album.free_activated;

  return (
    <div className="min-h-screen bg-stone-950">
      <LanguagePickerModal />
      <Suspense fallback={null}>{guideOn && !addParam && (
        <AlbumPurchaseGuide
          album={album}
          photos={photos}
          folders={folders}
          aiPrice={aiPrice}
          paidInvoice={guidePaid}
          onInvoiceCreated={id => setPendingInvoice(album.id, id)}
          onPaid={invoiceId => {
            setPendingInvoice(album.id, null);
            saveCart(album.id, []);
            setCart([]);
            setGuidePaid(invoiceId);
          }}
          onClose={() => setGuideOn(false)}
          onDropCartPhoto={photoId => setCart(c => c.filter(x => x.photoId !== photoId))}
          canUpload={canManage}
        />
      )}</Suspense>
      <header className="border-b border-white/10 sticky top-0 z-30 bg-stone-950/95 backdrop-blur-sm">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {/* ── Буцах товч ── */}
            <button
              // Линкээр шууд орж ирсэн бол буцах түүх байхгүй — нүүр хуудас руу
              onClick={() => (location.key !== 'default' ? navigate(-1) : navigate('/'))}
              className="w-8 h-8 flex items-center justify-center text-stone-400 hover:text-white transition-colors flex-shrink-0"
              title={t('Буцах')}
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            {/* Лого → сайтын нүүр хуудас */}
            <a href="/" onClick={e => { e.preventDefault(); navigate('/'); }} title="Zuragchin.mn"
              className="w-8 h-8 flex-shrink-0 hover:opacity-80 transition-opacity">
              <BrandMark className="w-8 h-8" />
            </a>
            <div className="min-w-0">
              <p className="text-white font-bold truncate leading-tight">{album.name}</p>
              <p className="text-stone-500 text-xs truncate">{album.organizer_name || t('Зохион байгуулагч')}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
          <LanguageSwitcher />
          <button onClick={() => navigate('/my-purchases')}
            title={t('Төлсөн захиалга')}
            className="relative flex items-center gap-1.5 text-stone-200 hover:text-white bg-white/5 border border-white/15 hover:border-white/30 px-2.5 py-2 rounded-xl transition-colors">
            <Receipt className="w-4 h-4 text-emerald-400" />
            <span className="text-xs sm:text-sm leading-tight text-left">{t('Төлсөн')}<span className="hidden sm:inline"> {t('захиалга')}</span></span>
            {paidCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 bg-emerald-500 text-stone-950 text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center">{paidCount}</span>
            )}
          </button>
          <button onClick={() => setScanOpen(true)} title={t('Зургийн QR уншуулах')}
            className="flex items-center justify-center bg-white/5 border border-white/15 hover:border-white/30 text-amber-300 w-10 h-10 rounded-xl flex-shrink-0">
            <ScanLine className="w-5 h-5" />
          </button>
          <button onClick={() => setCartOpen(o => !o)}
            className="relative flex items-center gap-2.5 bg-amber-500 hover:bg-amber-400 text-stone-950 font-semibold px-4 py-2 rounded-xl transition-colors flex-shrink-0">
            <ShoppingCart className="w-4 h-4" />
            <span className="hidden sm:inline text-sm">{t('Сагс')}</span>
            {cart.length > 0 && (
              <span className="w-5 h-5 bg-stone-950 text-amber-400 text-xs font-bold rounded-full flex items-center justify-center">
                {cart.length}
              </span>
            )}
          </button>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-6 py-8 border-b border-white/5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-3">
          <h1 className="text-white text-3xl font-bold">{album.name}</h1>
          {canManage && (
            <button type="button" onClick={() => navigate(`/dashboard/albums/${album.id}/upload`)}
              className="inline-flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold px-4 py-2.5 rounded-xl text-sm w-full sm:w-auto shrink-0">
              📤 {t('Зураг оруулах')}
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-5 text-sm text-stone-400 mb-3">
          <span className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-amber-400" />
            {new Date(album.event_date).toLocaleDateString(locale, { month: 'long', day: 'numeric', year: 'numeric' })}
          </span>
          <span className="flex items-center gap-2">
            <User className="w-4 h-4 text-amber-400" />
            {album.organizer_name || t('Зохион байгуулагч')}
          </span>
          <span className="flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-amber-400" />
            {t('{n} зураг', { n: photos.length })}
          </span>
        </div>
        <AlbumCodeChip id={album.id} name={album.name} />
        {album.print_deadline && (printOpen
          ? <p className="mt-3 text-sm text-amber-200">{t('Угаалгах захиалга {date} хүртэл', { date: formatPrintDay(album.print_deadline, locale) })}</p>
          : <p className="mt-3 text-sm text-stone-400">{t('Угаалгах хугацаа дууссан')}. {t('Татах')}</p>)}
        {album.expires_at && (() => {
          const left = Math.ceil((new Date(album.expires_at).getTime() - Date.now()) / 86400000);
          return left <= 7 ? (
            <p className="text-amber-300 text-xs bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2 mb-3 inline-block">
              {t('Цомог {n} хоногийн дараа хаагдана — зургаа эртхэн аваарай.', { n: Math.max(left, 0) })}
            </p>
          ) : null;
        })()}
        {canManage && (
          <div className="mb-3 flex flex-wrap items-center gap-3 text-xs">
            <button onClick={toggleVideo} disabled={videoSaving}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-full border font-semibold transition-colors ${
                videoOn ? 'bg-fuchsia-500/15 border-fuchsia-500/40 text-fuchsia-200' : 'bg-white/5 border-white/15 text-stone-400 hover:text-white'}`}>
              {videoSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Clapperboard className="w-3.5 h-3.5" />}
              {videoOn ? t('AI видео: Нээлттэй') : t('AI видео: Хаалттай')}
            </button>
            <span className="text-stone-500">
              {videoOn
                ? t('Зураг бүрийн доор «Видео үүсгэх» товч гарна. Уран сайхны зурагт хэрэггүй бол хаана.')
                : t('«Видео үүсгэх» товч нуугдсан.')}
            </span>
          </div>
        )}
        {guestInfo?.can_manage && (
          <div className="mb-3 flex flex-wrap items-center gap-3 text-xs">
            <button onClick={() => { setGuestSetup(true); setFolderFilter('guests'); }}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-full border font-semibold transition-colors ${
                guestInfo.photo_limit > 0 && guestInfo.enabled ? 'bg-teal-500/15 border-teal-500/40 text-teal-200' : 'bg-white/5 border-white/15 text-stone-400 hover:text-white'}`}>
              <Users className="w-3.5 h-3.5" />
              {guestInfo.photo_limit === 0 ? t('Зочдын зураг: Хаалттай')
                : guestInfo.enabled ? t('Зочдын зураг: Нээлттэй') : t('Зочдын зураг: Түр зогссон')}
            </button>
            <span className="text-stone-500">
              {guestInfo.photo_limit === 0
                ? t('Арга хэмжээний цомогт хамт олон утасны зургаа үнэгүй хуваалцана. Уран сайхны цомогт хэрэггүй.')
                : t('{a} / {b} зураг', { a: guestInfo.used.toLocaleString(), b: guestInfo.photo_limit.toLocaleString() })}
            </span>
          </div>
        )}
        {canManage && !freeMode && (
          <div className="mb-3 flex flex-wrap items-center gap-3 text-xs">
            <button onClick={toggleOffers} disabled={offerSaving}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-full border font-semibold transition-colors ${
                album.accept_offers ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-white/5 border-white/15 text-stone-400 hover:text-white'}`}>
              {offerSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <HandCoins className="w-3.5 h-3.5" />}
              {album.accept_offers ? t('Үнийн санал: Нээлттэй') : t('Үнийн санал: Хаалттай')}
            </button>
            <span className="text-stone-500">
              {album.accept_offers
                ? t('Худалдан авагчид зураг бүрт үнэ санал болгож болно.')
                : t('Уран сайхны зураг зардаг бол асаана. Арга хэмжээний цомогт шаардлагагүй.')}
            </span>
          </div>
        )}
        {album.description && (
          <p className="text-stone-400 text-sm max-w-2xl leading-relaxed">{album.description}</p>
        )}
        {album.is_free && (
          <span className="inline-block mt-3 text-xs font-semibold text-green-400 bg-green-500/10 border border-green-500/20 px-3 py-1 rounded-full">
            {t('Үнэгүй татах')}
          </span>
        )}
      </div>

      <main className="max-w-7xl mx-auto px-6 py-8">
        {freeMode && !album.free_activated && isOwner && (
          <div className="mb-6 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4 flex flex-wrap items-center gap-3 justify-between">
            <p className="text-emerald-200 text-sm">🎁 Энэ цомог идэвхжээгүй тул зочдод харагдахгүй байна (зөвхөн танд харагдаж байна).</p>
            <button onClick={() => navigate(`/dashboard/albums/${album.id}/activate`)}
              className="bg-emerald-400 hover:bg-emerald-300 text-stone-950 font-semibold text-sm px-4 py-2 rounded-xl">Багц сонгож идэвхжүүлэх</button>
          </div>
        )}
        {faceEnabled && photos.length > 0 && (
          <div className="mb-5 flex items-center gap-3 flex-wrap">
            <button onClick={() => setFaceOpen(true)}
              className="flex items-center gap-2 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-stone-950 font-bold px-5 py-3 rounded-xl shadow-lg">
              <ScanFace className="w-5 h-5" /> {t('Өөрийн зургийг хайх')}
            </button>
            {faceIds && (
              <button onClick={() => { setFaceIds(null); setFolderFilter('all'); }}
                className="text-stone-400 hover:text-white text-sm underline underline-offset-4">
                {t('Хайлтыг цуцлах')}
              </button>
            )}
          </div>
        )}
        {albumPhotographers.length > 1 && (
          <div className="flex gap-2 overflow-x-auto pb-3 mb-1 -mx-1 px-1 items-center">
            <span className="text-stone-500 text-xs flex-shrink-0">{t('Зурагчин')}:</span>
            {[{ photographer_id: '', name: t('Бүгд'), photo_count: photos.length }, ...albumPhotographers].map(ph => (
              <button key={ph.photographer_id || 'all'} onClick={() => setPhFilter(ph.photographer_id)}
                className={`flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                  phFilter === ph.photographer_id ? 'bg-white text-stone-950 border-white' : 'bg-white/5 border-white/10 text-stone-300 hover:text-white'}`}>
                <span className="whitespace-nowrap">{ph.name}</span>
                <span className={phFilter === ph.photographer_id ? 'text-stone-600' : 'text-stone-500'}>{ph.photo_count}</span>
              </button>
            ))}
          </div>
        )}
        {/* Хавтас ба харагдацын сонголт — гүйлгэхэд толгойн доор наалдаж үлдэнэ */}
        <div className="sticky top-[65px] z-20 -mx-6 px-6 py-3 mb-3 bg-stone-950/95 backdrop-blur-sm border-b border-white/5">
        <div className="flex items-center gap-3">
          <div className="flex-1 min-w-0">
        {(folderTabs.length > 1 || faceIds) && (
          <div className="flex gap-2 overflow-x-auto -mx-1 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {folderTabs.map(f => (
              <button key={f.key} onClick={() => setFolderFilter(f.key)}
                className={`flex-shrink-0 flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium border transition-colors ${
                  folderFilter === f.key
                    ? 'bg-amber-500 border-amber-500 text-stone-950'
                    : 'bg-white/5 border-white/10 text-stone-300 hover:text-white hover:border-white/30'}`}>
                <FolderOpen className="w-4 h-4" />
                <span className="whitespace-nowrap">{f.label}</span>
                <span className={`text-xs ${folderFilter === f.key ? 'text-stone-800' : 'text-stone-500'}`}>{f.count}</span>
              </button>
            ))}
          </div>
        )}
          </div>
          {canManage && photos.length > 0 && folderFilter !== 'videos' && folderFilter !== 'guests' && (
            <button onClick={() => { setDelMode(m => !m); setDelPicks(new Set()); }} title={t('Зураг устгах')}
              className={`flex-shrink-0 flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-sm font-medium border transition-colors ${
                delMode ? 'bg-red-500 border-red-500 text-white' : 'bg-white/5 border-white/10 text-stone-300 hover:text-red-300 hover:border-red-500/40'}`}>
              <Trash2 className="w-4 h-4" /><span className="hidden sm:inline">{delMode ? t('Болих') : t('Устгах')}</span>
            </button>
          )}
          {photos.length > 0 && folderFilter !== 'guests' && folderFilter !== 'videos' && (
            <form onSubmit={e => { e.preventDefault(); findByNumber(); }} className="flex-shrink-0 relative flex items-center rounded-xl border border-white/10 bg-white/5 focus-within:border-amber-500/60"
              title={t('Дэлгэц дээр харсан дугаараар хайх')}>
              <span className="pl-2.5 text-stone-400 text-sm font-semibold">№</span>
              <input value={numQ} onChange={e => { setNumQ(e.target.value.replace(/\D/g, '').slice(0, 5)); setNumErr(''); }}
                inputMode="numeric" enterKeyHint="search" placeholder={t('Дугаар')} aria-label={t('Зургийн дугаараар хайх')}
                className="w-14 sm:w-20 bg-transparent px-1.5 py-2 text-sm text-white placeholder-stone-500 outline-none" />
              <button type="submit" className="px-2 py-2 text-stone-300 hover:text-amber-300" aria-label={t('Хайх')}><Search className="w-4 h-4" /></button>
              {numErr && <span className="absolute right-0 top-full mt-1 whitespace-nowrap text-xs bg-red-500 text-white px-2 py-1 rounded-lg shadow">{numErr}</span>}
            </form>
          )}
          {photos.length > 0 && folderFilter !== 'guests' && (
            <div className="flex-shrink-0 flex rounded-xl overflow-hidden border border-white/10 bg-white/5" role="group" aria-label={t('Харагдац')}>
              {([
                ['large', t('Том'), <Square key="l" className="w-4 h-4" />],
                ['medium', t('Дунд хэмжээ'), <Grid2x2 key="m" className="w-4 h-4" />],
                ['small', t('Жижиг'), <Grid3x3 key="s" className="w-4 h-4" />],
              ] as const).map(([k, label, icon]) => (
                <button key={k} onClick={() => setView(k)} title={label} aria-pressed={view === k}
                  className={`p-2.5 transition-colors ${view === k ? 'bg-amber-500 text-stone-950' : 'text-stone-300 hover:text-white hover:bg-white/10'}`}>
                  {icon}
                </button>
              ))}
            </div>
          )}
        </div>
        {guestInfo?.enabled && folderFilter !== 'guests' && folderFilter !== 'videos' && (
          <GuestAddPhotoButton
            className="mt-2"
            albumId={album.id}
            lockToken={lockTokenState}
            info={guestInfo}
            onInfo={setGuestInfo}
            onOpenFlow={() => setFolderFilter('guests')}
            onFinished={r => {
              if (!r.error || r.uploaded === 0) return;
              setNotice({ ok: false, text: r.error });
              setTimeout(() => setNotice(null), 5000);
            }}
          />
        )}
        </div>
        {folderFilter === 'videos' ? (
          <AlbumVideosGrid videos={videos} ownerVideos={ownerVideos} isOwner={isOwner} onRefresh={refreshVideos} />
        ) : folderFilter === 'guests' && guestInfo ? (
          <GuestPhotosSection albumId={album.id} lockToken={lockTokenState} info={guestInfo} onInfo={setGuestInfo} />
        ) : photos.length === 0 ? (
          <div className="text-center py-24 px-4">
            <div className="w-16 h-16 bg-white/5 rounded-full flex items-center justify-center mx-auto mb-4">
              <ImageIcon className="w-8 h-8 text-stone-500" />
            </div>
            {canManage ? (
              <>
                <p className="text-white font-medium text-lg mb-4">{t('Цомогт зураг алга.')}</p>
                <button type="button" onClick={() => navigate(`/dashboard/albums/${album.id}/upload`)}
                  className="inline-flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold px-5 py-3 rounded-xl">
                  📤 {t('Зураг оруулах')}
                </button>
              </>
            ) : (
              <>
                <p className="text-white font-medium text-lg mb-2">{t('Зураг байхгүй байна')}</p>
                <p className="text-stone-500 text-sm">{t('Зурагчид одоогоор зураг байршуулаагүй байна.')}</p>
              </>
            )}
          </div>
        ) : (
          view === 'small' || delMode ? (
          <>
          {!delMode && (
            <p className="text-stone-500 text-xs mb-3">{t('Татах, угаалгах захиалга өгөхдөө зураг дээр дарна уу.')}</p>
          )}
          {photoChunks.map((chunk, ci) => (
          <div key={ci} className={view !== 'small' ? 'columns-2 sm:columns-3 md:columns-4 lg:columns-6 gap-2.5' : 'columns-3 sm:columns-5 md:columns-6 lg:columns-8 gap-1.5'}>
            {chunk.map(photo => (
              <button key={photo.id} onClick={() => (delMode ? toggleDelPick(photo.id) : openLarge(photo.id))}
                className={`relative block w-full break-inside-avoid bg-stone-900 overflow-hidden group ${view !== 'small' ? 'rounded-xl mb-2.5' : 'rounded-md mb-1.5'} ${
                  delMode && delPicks.has(photo.id) ? 'ring-4 ring-red-500' : ''}`}>
                <MasonryThumb photo={photo} alt={photo.name || photo.title} sizes={view === 'small' ? SIZES.small : SIZES.pick} />
                {numMap.get(photo.id) && (
                  <span className={`absolute top-1 left-1 bg-black/70 text-white font-bold rounded px-1 leading-tight ${view === 'small' ? 'text-[10px]' : 'text-xs px-1.5 py-0.5'}`}>№{numMap.get(photo.id)}</span>
                )}
                {cart.some(c => c.photoId === photo.id) && (
                  <span className="absolute top-1.5 right-1.5 w-5 h-5 bg-amber-500 rounded-full flex items-center justify-center text-stone-950 text-[10px] font-bold">✓</span>
                )}
                {delMode && (
                  <span className={`absolute inset-0 flex items-start justify-end p-1.5 ${delPicks.has(photo.id) ? 'bg-red-500/30' : 'bg-black/10'}`}>
                    {delPicks.has(photo.id)
                      ? <CheckCircle2 className="w-6 h-6 text-white fill-red-500" />
                      : <span className="w-6 h-6 rounded-full border-2 border-white/80 bg-black/30" />}
                  </span>
                )}
                {view === 'medium' && photo.name && (
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2 pt-4 pb-1.5 text-[11px] text-white truncate text-left">{photo.name}</span>
                )}
              </button>
            ))}
          </div>
          ))}
          {hasMorePhotos && <div ref={moreRef} className="h-24 flex items-center justify-center"><Loader2 className="w-5 h-5 animate-spin text-stone-500" /></div>}
          </>
          ) : (
          // Том болон дунд харагдац: зураг бүрийн доор «Татах», «Угаалгах» товчнууд харагдана
          <>
          {photoChunks.map((chunk, ci) => (
          <Fragment key={ci}>
          <div className={view === 'medium' ? 'columns-2 sm:columns-3 lg:columns-5 gap-2.5 [&>*]:mb-2.5' : 'columns-1 sm:columns-2 md:columns-3 lg:columns-4 gap-4 [&>*]:mb-4'}>
            {chunk.map(photo => (
              <PhotoCard
                key={photo.id}
                photo={photo}
                album={album}
                sizes={view === 'medium' ? SIZES.medium : SIZES.large}
                focused={focusPhoto === photo.id}
                num={numMap.get(photo.id)}
                wmLayers={freeMode ? [] : wmLayers}
                freeDownload={photo.source !== 'ai_booth' && (freeActive || photoDownloadPrice(photo, album, aiPrice) === 0)}
                freeBusy={freeBusy === photo.id}
                onFreeDownload={() => freeDownload(photo.id)}
                printPicked={printPicks.some(p => p.photoId === photo.id)}
                onTogglePrintPick={() => togglePrintPick(photo.id, photo.watermarked_url)}
                allowPrint={allowPrint && printOpen}
                aiPrice={aiPrice}
                inCart={cart.filter(c => c.photoId === photo.id)}
                printSelectorOpen={printSelectorPhoto === photo.id}
                onTogglePrintSelector={() =>
                  setPrintSelectorPhoto(prev => prev === photo.id ? null : photo.id)
                }
                onAddDownload={() => addToCart({
                  photoId: photo.id,
                  photographerId: photo.photographer_id,
                  previewUrl: photo.watermarked_url,
                  filename: photo.title || photo.id,
                  type: 'download',
                  price: photoDownloadPrice(photo, album, aiPrice),
                })}
                onMakeVideo={canManage && videoOn ? () => setVideoPhoto({ id: photo.id, url: photo.watermarked_url }) : undefined}
                onOffer={!freeMode && album.accept_offers && photo.source !== 'ai_booth' && photoDownloadPrice(photo, album, aiPrice) > 0
                  ? () => setOfferPhoto(photo) : undefined}
                onAddPrint={(size, price) => {
                  addToCart({
                    photoId: photo.id,
                    photographerId: photo.photographer_id,
                    previewUrl: photo.watermarked_url,
                    filename: photo.title || photo.id,
                    type: 'print',
                    printSize: size,
                    price,
                  });
                  setPrintSelectorPhoto(null);
                }}
              />
            ))}
          </div>
          </Fragment>
          ))}
          {hasMorePhotos && <div ref={moreRef} className="h-24 flex items-center justify-center"><Loader2 className="w-5 h-5 animate-spin text-stone-500" /></div>}
          </>
          )
        )}
        {freeMode && (
          <p className="text-center text-stone-600 text-xs mt-10">
            {t('Энэ цомгийг')} <a href="/" className="text-amber-500 hover:underline">Zuragchin.mn</a>{t('-ээр бүтээв')}
          </p>
        )}
        {/* AI бүүтийн загварууд — доод хэсэгт урсаж харагдана */}
        {album && photos.length > 0 && !delMode && !(freeActive && printPicks.length > 0) && <AiTemplateStrip albumId={album.id} />}
      </main>

      {album && searchParams.get('video') === '1' && (
        <div className="max-w-7xl mx-auto px-4">
          <VideoReturnBar albumId={album.id} albumName={album.name} isFree={!!album.is_free} photos={photos} template={searchParams.get('template') || 'ny-2027'} />
        </div>
      )}

      {delMode && (
        <div className="fixed bottom-0 inset-x-0 z-40 bg-stone-950/95 backdrop-blur border-t border-red-500/30 p-3">
          <div className="max-w-7xl mx-auto flex items-center gap-3">
            <p className="text-white text-sm flex-1 min-w-0 whitespace-nowrap truncate">
              {delPicks.size > 0 ? t('{n} зураг сонгосон', { n: delPicks.size }) : t('Устгах зургаа дарж сонгоно уу')}
            </p>
            <button onClick={() => setDelPicks(new Set(visiblePhotos.map(p => p.id)))}
              className="text-stone-300 hover:text-white text-xs sm:text-sm px-1 whitespace-nowrap">{t('Бүгдийг сонгох')}</button>
            <button onClick={() => { setDelMode(false); setDelPicks(new Set()); }}
              className="bg-white/10 hover:bg-white/15 text-white text-sm font-semibold rounded-xl px-4 py-2.5">{t('Болих')}</button>
            <button onClick={deletePicked} disabled={!delPicks.size || delBusy}
              className="flex items-center gap-1.5 bg-red-500 hover:bg-red-400 disabled:opacity-40 text-white text-sm font-bold rounded-xl px-4 py-2.5">
              {delBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />} {t('Устгах')}
            </button>
          </div>
        </div>
      )}

      <Suspense fallback={null}>{videoPhoto && album && (
        <AlbumVideoCreator albumId={album.id} photo={videoPhoto} isAdmin={!!profile && hasRole(profile, 'admin')}
          onClose={() => { setVideoPhoto(null); refreshVideos(); }} onChanged={refreshVideos} />
      )}</Suspense>

      <Suspense fallback={null}>{freeViewer && <SaveImageViewer {...freeViewer} onClose={() => setFreeViewer(null)} />}</Suspense>

      {freeActive && printOpen && printPicks.length > 0 && !printReqOpen && (
        <div className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:right-6 z-40">
          <button onClick={() => setPrintReqOpen(true)}
            className="w-full sm:w-auto flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold px-5 py-3 rounded-2xl shadow-2xl">
            <Printer className="w-5 h-5" /> {t('Угаалгах хүсэлт илгээх')} · {printPicks.length}
          </button>
        </div>
      )}
      <Suspense fallback={null}>{printReqOpen && album && (
        <PrintRequestModal albumId={album.id} picks={printPicks} onChange={setPrintPicks}
          onClose={() => setPrintReqOpen(false)} onSent={() => setPrintPicks([])} />
      )}</Suspense>

      <Suspense fallback={null}>{scanOpen && (
        <QrScanModal
          title={t('Зургийн QR уншуулах')}
          hint={t('Том дэлгэц дээрх зургийн хажууд байгаа QR-ийг уншуулахад тэр зураг сагсанд орно. Дараагийн зургийн QR-ийг шууд үргэлжлүүлэн уншуулна.')}
          onCode={handleScan}
          onClose={() => setScanOpen(false)}
          footer={
            <button onClick={() => { setScanOpen(false); setCartOpen(true); }}
              className="w-full flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold py-3 rounded-xl">
              <ShoppingCart className="w-4 h-4" /> {t('Сагс')} ({cart.length}) · ₮{cartTotal.toLocaleString()}
            </button>
          }
        />
      )}</Suspense>
      {notice && (
        <div className={`fixed left-4 right-4 sm:left-auto sm:right-6 sm:w-96 bottom-6 z-[75] rounded-2xl px-4 py-3 font-semibold shadow-2xl ${
          notice.ok ? 'bg-emerald-500 text-stone-950' : 'bg-red-500 text-white'}`}>
          {notice.text}
          {notice.ok && !guideOn && (
            <button onClick={() => { setNotice(null); setScanOpen(true); }}
              className="mt-2 w-full flex items-center justify-center gap-2 bg-stone-950/90 text-white text-sm py-2 rounded-xl">
              <ScanLine className="w-4 h-4 text-amber-400" /> {t('Дараагийн зургийн QR уншуулах')}
            </button>
          )}
        </div>
      )}

      {cartOpen && (
        <CartSidebar
          cart={cart} total={cartTotal}
          onRemove={removeFromCart}
          onChange={changeCartItem}
          options={cartOptions}
          onScan={() => { setCartOpen(false); setScanOpen(true); }}
          onClose={() => setCartOpen(false)}
          onCheckout={() => { setCartOpen(false); setCheckoutOpen(true); }}
        />
      )}

      <Suspense fallback={null}>{offerPhoto && album && (
        <PriceOfferModal
          photoId={offerPhoto.id}
          previewUrl={offerPhoto.watermarked_url}
          listPrice={photoDownloadPrice(offerPhoto, album, aiPrice)}
          onClose={() => setOfferPhoto(null)}
        />
      )}</Suspense>

      <Suspense fallback={null}>{faceOpen && album && (
        <FaceSearchModal
          albumId={album.id}
          onClose={() => setFaceOpen(false)}
          onResult={ids => { setFaceIds(ids); setFolderFilter('mine'); }}
        />
      )}</Suspense>

      <Suspense fallback={null}>{checkoutOpen && album && (
        <CheckoutModal
          cart={cart} album={album}
          onClose={() => setCheckoutOpen(false)}
          onInvoiceCreated={(invoiceId) => setPendingInvoice(album.id, invoiceId)}
          onSuccess={(invoiceId) => {
            setCheckoutOpen(false);
            setPendingInvoice(album.id, null);
            saveCart(album.id, []);
            setCart([]);
            navigate(`/receipt/${invoiceId}`);
          }}
        />
      )}</Suspense>
    </div>
  );
}

// ── Цомгийн богино код — өөр хөтөч/утаснаас буцаж орох ─────────────────────
function AlbumCodeChip({ id, name }: { id: string; name: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const code = albumCode(id);
  const url = codeUrl(id);
  async function share() {
    try {
      if (navigator.share) { await navigator.share({ title: name, text: `${name} — ${t('цомгийн код')}: ${code}`, url }); return; }
    } catch { return; }
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* */ }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* */ }
  }
  return (
    <div className="mb-3 inline-flex flex-wrap items-center gap-x-3 gap-y-1.5 bg-amber-500/10 border border-amber-500/25 rounded-2xl px-3 py-2">
      <span className="flex items-center gap-2 text-sm text-amber-100">
        <KeyRound className="w-4 h-4 text-amber-400" />
        {t('Цомгийн код')}: <b className="text-white tracking-[0.2em] text-base">{code}</b>
      </span>
      <span className="flex items-center gap-1.5">
        <button onClick={copy} className="flex items-center gap-1 text-xs bg-white/10 hover:bg-white/15 text-white rounded-lg px-2.5 py-1.5">
          <Copy className="w-3.5 h-3.5" /> {copied ? t('Хуулагдлаа') : t('Холбоос хуулах')}
        </button>
        <button onClick={share} className="flex items-center gap-1 text-xs bg-amber-500 hover:bg-amber-400 text-stone-950 font-semibold rounded-lg px-2.5 py-1.5">
          <Share2 className="w-3.5 h-3.5" /> {t('Хадгалах / илгээх')}
        </button>
      </span>
      <span className="basis-full text-[11px] text-stone-400">
        {t('Цомгоос гарсан бол ямар ч хөтчөөр zuragchin.mn/c/{code} гэж бичээд буцаж орно.', { code })}
      </span>
    </div>
  );
}

// ── Зургийн жинхэнэ харьцаа (хөндлөн / босоо) ─────────────────────────────
// Ачаалагдахаас өмнө 4:5 орлуулагч, ачаалагдсаны дараа жинхэнэ харьцаагаар — лого, булан тасрахгүй.
const ratioCache = new Map<string, number>();
function useImgRatio(url: string) {
  const [ratio, setRatio] = useState<number | undefined>(() => ratioCache.get(url));
  const onLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
    if (w && h) { const r = w / h; ratioCache.set(url, r); setRatio(r); }
  };
  return { ratio: ratio ?? 4 / 5, onLoad };
}

/**
 * Сүлжээний зураг: жижиг хувилбар (640px) байвал түүнийг, дэлгэц том/нягт үед л preview-г хөтөч өөрөө сонгоно.
 * Хуучин (жижиг хувилбаргүй) зурагт preview хэвээр.
 */
function gridImg(photo: PhotoData, sizes: string): { src: string; srcSet?: string; sizes?: string } {
  if (!photo.thumb_url) return { src: photo.watermarked_url };
  const big = photo.watermarked_url.includes('preview_p2_') ? 1000 : 1600;
  return { src: photo.thumb_url, srcSet: `${photo.thumb_url} 640w, ${photo.watermarked_url} ${big}w`, sizes };
}
const SIZES = {
  small: '(min-width:1024px) 13vw, (min-width:768px) 17vw, (min-width:640px) 20vw, 33vw',
  pick: '(min-width:1024px) 17vw, (min-width:768px) 25vw, (min-width:640px) 33vw, 50vw',
  medium: '(min-width:1024px) 20vw, (min-width:640px) 33vw, 50vw',
  large: '(min-width:1024px) 25vw, (min-width:768px) 33vw, (min-width:640px) 50vw, 100vw',
};

function MasonryThumb({ photo, alt, sizes }: { photo: PhotoData; alt: string; sizes: string }) {
  const { ratio, onLoad } = useImgRatio(photo.watermarked_url);
  return (
    <span className="block w-full" style={{ aspectRatio: String(ratio) }}>
      <img {...gridImg(photo, sizes)} alt={alt} loading="lazy" decoding="async" draggable={false} onLoad={onLoad}
        onContextMenu={e => e.preventDefault()}
        className="w-full h-full object-cover" />
    </span>
  );
}

function PhotoCard({ photo, album, sizes, focused, num, wmLayers, allowPrint, aiPrice, inCart, printSelectorOpen, onTogglePrintSelector, onAddDownload, onAddPrint, freeDownload, freeBusy, onFreeDownload, printPicked, onTogglePrintPick, onOffer, onMakeVideo }: {
  focused?: boolean;
  /** Зургийн дугаар (дэлгэцийнхтэй ижил) */
  num?: number;
  /** <img sizes> — харагдацын баганын өргөн */
  sizes: string;
  /** Цомгийн эзэн: энэ зургаас AI видео үүсгэх */
  onMakeVideo?: () => void;
  onOffer?: () => void;
  printPicked?: boolean;
  onTogglePrintPick?: () => void;
  freeDownload?: boolean;
  freeBusy?: boolean;
  onFreeDownload?: () => void;
  photo: PhotoData;
  album: AlbumData;
  wmLayers: WatermarkLayer[];
  allowPrint: boolean;
  aiPrice: number;
  inCart: CartItem[];
  printSelectorOpen: boolean;
  onTogglePrintSelector: () => void;
  onAddDownload: () => void;
  onAddPrint: (size: string, price: number) => void;
}) {
  const { t } = useI18n();
  const downloadInCart = inCart.some(c => c.type === 'download');
  const hasPrintPrices = photo.print_prices && Object.keys(photo.print_prices).length > 0;
  const downloadPrice  = photoDownloadPrice(photo, album, aiPrice);
  // Шинэ (preview_p2_) preview-д тамга аль хэдийн шингэсэн → дээрээс нь дахин давхарлахгүй (давхар тамга гарч байсан)
  const overlayLayers = (photo.watermarked_url || '').includes('preview_p2_') ? [] : wmLayers;
  const { ratio, onLoad } = useImgRatio(photo.watermarked_url);

  return (
    <div id={`photo-${photo.id}`} className={`group break-inside-avoid bg-white/5 border rounded-2xl overflow-hidden transition-all duration-200 ${
      focused ? 'border-amber-400 ring-2 ring-amber-400/60 shadow-lg shadow-amber-500/20' : 'border-white/10 hover:border-white/20'}`}>
      <div className="relative bg-stone-900 overflow-hidden select-none" style={{ aspectRatio: String(ratio) }}>
        {num ? (
          <span className="absolute bottom-2 left-2 z-10 bg-black/75 text-white text-sm font-bold rounded-lg px-2 py-0.5 pointer-events-none">№{num}</span>
        ) : null}
        <img
          {...gridImg(photo, sizes)}
          alt={photo.name || photo.title}
          className="w-full h-full object-cover"
          loading="lazy"
          decoding="async"
          onLoad={onLoad}
          draggable={false}
          onContextMenu={e => e.preventDefault()}
        />
        {/* Булангийн layer-үүд */}
        {overlayLayers.filter(l => l.type !== 'tiled-text').map(layer => {
          const opacityVal = typeof layer.opacity === 'number' ? (layer.opacity > 1 ? layer.opacity / 100 : layer.opacity) : 0.7;
          return (
            <div key={layer.id} style={offsetWrapStyle(layer.offsetX, layer.offsetY)}>
            <div className="absolute pointer-events-none" style={{ ...getPosStyle(layer.position), opacity: opacityVal, maxWidth: '45%' }}>
              {layer.type === 'text' && layer.text && (
                <span style={{ fontSize: `clamp(8px, ${(layer.fontSize ?? 20) * 0.22}vw, ${layer.fontSize ?? 20}px)`, color: layer.color || '#ffffff', textShadow: '0 1px 4px rgba(0,0,0,0.9)', fontWeight: 700, whiteSpace: 'nowrap', userSelect: 'none', display: 'block' }}>
                  {layer.text}
                </span>
              )}
              {layer.type === 'logo' && layer.logoUrl && (
                <img src={layer.logoUrl} alt="wm" draggable={false} style={{ width: `${(layer.logoSize ?? 20) * 2}px`, height: 'auto', objectFit: 'contain', filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.8))', userSelect: 'none', display: 'block' }} />
              )}
            </div>
            </div>
          );
        })}
        {/* Битүү tiled-text layer-үүд */}
        {overlayLayers.filter(l => l.type === 'tiled-text').map(layer => {
          const op = typeof layer.opacity === 'number' ? (layer.opacity > 1 ? layer.opacity / 100 : layer.opacity) : 0.3;
          const items = [];
          for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) {
            items.push(<span key={`${r}-${c}`} style={{ fontSize: `${Math.max(6, (layer.fontSize ?? 16) * 0.28)}px`, color: layer.color || '#ffffff', opacity: op, transform: 'rotate(-30deg)', display: 'block', padding: '3px 6px', whiteSpace: 'nowrap', fontWeight: 600, userSelect: 'none' }}>{layer.text}</span>);
          }
          return (
            <div key={layer.id} className="absolute inset-0 pointer-events-none overflow-hidden" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gridTemplateRows: 'repeat(4, 1fr)', alignItems: 'center', justifyItems: 'center' }}>
              {items}
            </div>
          );
        })}
        {inCart.length > 0 && (
          <div className="absolute top-2 right-2 w-6 h-6 bg-amber-500 rounded-full flex items-center justify-center z-10">
            <span className="text-stone-950 text-xs font-bold">{inCart.length}</span>
          </div>
        )}
      </div>

      <div className="p-3 space-y-2">
        {onMakeVideo && (
          <button onClick={onMakeVideo}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-sm font-bold bg-gradient-to-r from-fuchsia-500 to-amber-500 hover:brightness-110 text-stone-950">
            <Clapperboard className="w-4 h-4" /> {t('Видео үүсгэх')}
          </button>
        )}
        {photo.name && <p className="text-white text-sm font-medium truncate" title={photo.name}>{photo.name}</p>}
        {freeDownload ? (
          <button onClick={onFreeDownload} disabled={freeBusy}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm font-semibold bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-stone-950 transition-colors">
            <span className="flex items-center gap-2">
              {freeBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              {t('Татах')}
            </span>
            <span className="text-xs">{t('Үнэгүй')}</span>
          </button>
        ) : (
        <button onClick={onAddDownload} disabled={downloadInCart}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium transition-all duration-200 ${
            downloadInCart
              ? 'bg-green-500/10 text-green-400 border border-green-500/20 cursor-default'
              : 'bg-white/5 hover:bg-amber-500/10 border border-white/10 hover:border-amber-500/20 text-white hover:text-amber-400'
          }`}>
          <span className="flex items-center gap-2">
            <Download className="w-3.5 h-3.5" />
            {downloadInCart ? t('Нэмэгдсэн ✓') : t('Татах')}
          </span>
          <span className="text-xs font-semibold">
            {downloadPrice === 0 ? t('Үнэгүй') : `₮${downloadPrice.toLocaleString()}`}
          </span>
        </button>
        )}
        {onOffer && !downloadInCart && (
          <button onClick={onOffer}
            className="w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium text-stone-400 hover:text-amber-300 hover:bg-white/5 transition-colors">
            <HandCoins className="w-3.5 h-3.5" /> {t('Үнийн санал илгээх')}
          </button>
        )}
        {freeDownload && onTogglePrintPick && printOrdersOpen(album.print_deadline) && (
          <button onClick={onTogglePrintPick}
            className={`w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-sm font-medium border transition-colors ${
              printPicked ? 'bg-amber-500/15 border-amber-500/40 text-amber-300' : 'bg-white/5 border-white/10 text-stone-300 hover:text-white'}`}>
            <Printer className="w-3.5 h-3.5" /> {printPicked ? t('Угаалгахаар сонгосон ✓') : t('Угаалгуулах')}
          </button>
        )}

        {!printOrdersOpen(album.print_deadline) && hasPrintPrices && (
          <p className="text-xs text-stone-500 px-1">{t('Угаалгах хугацаа дууссан')}</p>
        )}
        {allowPrint && hasPrintPrices && (
          <div>
            <button onClick={onTogglePrintSelector}
              className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-white transition-colors">
              <span className="flex items-center gap-2"><Printer className="w-3.5 h-3.5" />{t('Угаалгах')}</span>
              {printSelectorOpen
                ? <ChevronUp className="w-3.5 h-3.5 text-stone-500" />
                : <ChevronDown className="w-3.5 h-3.5 text-stone-500" />}
            </button>
            {printSelectorOpen && (
              <div className="mt-2 bg-stone-900 border border-white/10 rounded-xl overflow-hidden">
                {Object.entries(photo.print_prices).map(([size, price]) => {
                  const alreadyInCart = inCart.some(c => c.type === 'print' && c.printSize === size);
                  return (
                    <button key={size}
                      onClick={() => !alreadyInCart && onAddPrint(size, price as number)}
                      disabled={alreadyInCart}
                      className={`w-full flex items-center justify-between px-3 py-2.5 text-sm transition-colors border-b border-white/5 last:border-0 ${
                        alreadyInCart
                          ? 'text-green-400 bg-green-500/5 cursor-default'
                          : 'text-stone-300 hover:bg-white/5 hover:text-white'
                      }`}>
                      <span>{PRINT_SIZE_LABELS[size] ?? size}</span>
                      <span className="font-semibold">
                        {alreadyInCart ? '✓' : `₮${(price as number).toLocaleString()}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function CartSidebar({ cart, total, onRemove, onChange, options, onScan, onClose, onCheckout }: {
  onScan: () => void;
  cart: CartItem[]; total: number;
  onRemove: (id: string) => void;
  onChange: (id: string, type: 'download' | 'print', printSize: string | undefined, price: number) => void;
  options: (photoId: string) => { type: 'download' | 'print'; size?: string; price: number }[];
  onClose: () => void;
  onCheckout: () => void;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <>
      <div className="fixed inset-0 bg-stone-950/60 z-40 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed right-0 top-0 h-full w-full max-w-sm bg-stone-900 border-l border-white/10 z-50 flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-6 py-5 border-b border-white/10">
          <h2 className="text-white font-semibold text-lg flex items-center gap-2">
            <ShoppingCart className="w-5 h-5 text-amber-400" />{t('Сагс')} ({cart.length})
          </h2>
          <button onClick={onClose} className="text-stone-400 hover:text-white transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
          <button onClick={onScan}
            className="w-full flex items-center justify-center gap-2 border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 font-semibold text-sm py-2.5 rounded-xl">
            <ScanLine className="w-4 h-4" /> {t('Зургийн QR уншуулж нэмэх')}
          </button>
          {cart.length === 0 ? (
            <div className="text-center py-12">
              <ShoppingCart className="w-10 h-10 text-stone-600 mx-auto mb-3" />
              <p className="text-stone-500 text-sm">{t('Сагс хоосон байна')}</p>
            </div>
          ) : (
            cart.map(item => {
              const opts = options(item.photoId);
              const isOpen = editing === item.id;
              return (
              <div key={item.id} className="bg-white/5 rounded-xl p-3">
                <div className="flex items-center gap-3">
                <img src={item.previewUrl} alt={item.filename} className="w-12 h-12 object-cover rounded-lg flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-white text-sm truncate">{item.filename}</p>
                  <p className="text-stone-400 text-xs">
                    {item.type === 'download' ? t('Татах') : `${t('Угаалгах')} — ${PRINT_SIZE_LABELS[item.printSize!] ?? item.printSize}`}
                  </p>
                  <p className="text-amber-400 text-sm font-semibold">
                    {item.price === 0 ? t('Үнэгүй') : `₮${item.price.toLocaleString()}`}
                  </p>
                </div>
                {opts.length > 1 && (
                  <button onClick={() => setEditing(isOpen ? null : item.id)}
                    className={`text-xs font-semibold px-2.5 py-1.5 rounded-lg border flex-shrink-0 transition-colors ${
                      isOpen ? 'bg-amber-500 text-stone-950 border-amber-500' : 'border-white/15 text-stone-200 hover:bg-white/10'}`}>
                    {t('Өөрчлөх')}
                  </button>
                )}
                <button onClick={() => onRemove(item.id)} className="text-stone-600 hover:text-red-400 transition-colors flex-shrink-0">
                  <X className="w-4 h-4" />
                </button>
                </div>
                {isOpen && (
                  <div className="mt-3 grid grid-cols-2 gap-1.5">
                    {opts.map(o => {
                      const active = o.type === item.type && (o.type === 'download' || o.size === item.printSize);
                      return (
                        <button key={o.type + (o.size ?? '')}
                          onClick={() => { if (!active) onChange(item.id, o.type, o.size, o.price); setEditing(null); }}
                          className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs border transition-colors ${
                            active ? 'border-amber-400 bg-amber-500/15 text-amber-200' : 'border-white/10 text-stone-300 hover:bg-white/10 hover:text-white'}`}>
                          <span className="flex items-center gap-1.5 truncate">
                            {o.type === 'download' ? <Download className="w-3.5 h-3.5 flex-shrink-0" /> : <Printer className="w-3.5 h-3.5 flex-shrink-0" />}
                            {o.type === 'download' ? t('Татах') : (PRINT_SIZE_LABELS[o.size!] ?? o.size)}
                          </span>
                          <span className="font-semibold">₮{o.price.toLocaleString()}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              );
            })
          )}
        </div>
        {cart.length > 0 && (
          <div className="px-6 py-5 border-t border-white/10 space-y-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-stone-400">{t('Нийт дүн')}</span>
              <span className="text-white font-semibold text-lg">₮{total.toLocaleString()}</span>
            </div>
            <button onClick={onCheckout}
              className="w-full bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold py-3.5 rounded-xl transition-colors text-base">
              {t('QPay-ээр төлөх')}
            </button>
          </div>
        )}
      </div>
    </>
  );
}

/** Цомгийн size_prices ([{size, price, enabled?}]) → {"10x15": 10000, ...}. digital-ийг оруулахгүй. */
function albumPrintPrices(sizePrices: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!Array.isArray(sizePrices)) return out;
  for (const sp of sizePrices as { size?: string; price?: number; enabled?: boolean }[]) {
    const size = String(sp?.size ?? '');
    const price = Number(sp?.price ?? 0);
    if (sp?.enabled === false) continue;
    if (size && size !== 'digital' && price > 0) out[size] = price;
  }
  return out;
}
