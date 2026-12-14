import { useEffect, useRef, useState, useCallback, DragEvent, ChangeEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, Upload, X, CheckCircle2, AlertCircle, LogOut, User, Loader2, Tag, ChevronDown, ChevronUp, Eye, FolderOpen, FolderPlus, Gauge, Plus,
} from 'lucide-react';
import QuotaPayModal, { QuotaPackage, normalizeQuotaPackages, DEFAULT_QUOTA_PACKAGES } from '../../components/QuotaPayModal';
import PackageUpgradeModal from '../../components/PackageUpgradeModal';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../lib/supabase';
import { applyWatermark, makeSalePreview, WatermarkPosition } from '../../lib/watermark';
import { IMMUTABLE_CACHE, isThumbSqlMissing, makeThumb, uploadThumb } from '../../lib/thumbs';
import { albumFaceSearchEnabled, enqueueFaceScan, openFaceSource, scanAndSavePhoto } from '../../lib/faceSearch';
import { makeGridPreviewUrl } from '../../lib/imageMemory';
import { matchResume, parseResume, rememberResume, runPool, UPLOAD_CONCURRENCY, type ResumeFile } from '../../lib/uploadSession';
import BrandMark from '../../components/BrandMark';
import CameraInboxPanel from '../../components/CameraInboxPanel';
import LocalFolderPanel from '../../components/LocalFolderPanel';
import { useCameraUploadVisibility } from '../../lib/cameraUploadSettings';
import { DEFAULT_FREE_PACKAGES, FreePackage, loadFreePackages } from '../../lib/freePackages';
import type { PhotoPlan } from '../../lib/packageFit';

interface AlbumInfo {
  id: string;
  name: string;
  event_date: string;
  watermark_type: 'text' | 'image' | 'layers';
  watermark_value: string;
  watermark_position: WatermarkPosition;
  owner_id: string;
  is_free?: boolean;
  free_activated?: boolean;
  photo_limit?: number | null;
  package_code?: string | null;
  watermark_strength?: string | null;
}

const PRINT_SIZES = ['10x15', '13x18', '20x30', 'A4', '21x30'] as const;
type PrintSize = typeof PRINT_SIZES[number];

interface PrintPrices {
  [size: string]: { enabled: boolean; price: string };
}

type UploadStatus = 'idle' | 'processing' | 'uploading' | 'done' | 'error';

interface FileEntry {
  id: string;
  /** Орсон эсвэл алгассан файлын байтыг хадгалахгүй */
  file: File | null;
  name: string;
  size: number;
  previewUrl: string;
  status: UploadStatus;
  progress: number;
  errorMsg: string;
  printPrices: PrintPrices;
  /** Энэ цомогт ижил нэртэй зураг аль хэдийн байна */
  dupInAlbum?: boolean;
  /** Дахин ачаалсны дараа аль хэдийн орсон тул алгассан */
  alreadyUploaded?: boolean;
}

const resumeKey = (albumId: string) => `zm_upload_done_${albumId}`;
function loadResumeList(albumId: string): ResumeFile[] {
  try { return parseResume(sessionStorage.getItem(resumeKey(albumId))); } catch { return []; }
}
function saveUploaded(albumId: string, file: File) {
  try {
    const next = rememberResume(loadResumeList(albumId), file);
    sessionStorage.setItem(resumeKey(albumId), JSON.stringify(next));
  } catch { /* sessionStorage дүүрсэн бол алгасна — цомгийн нэрээр дахин танина */ }
}

const defaultPrintPrices = (): PrintPrices =>
  Object.fromEntries(PRINT_SIZES.map(s => [s, { enabled: false, price: '' }]));

const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_SIZE = 20 * 1024 * 1024;
/** Эх файлыг хадгалахын өмнө шахах: урт тал 4000px, JPEG 90% — утас, A4 хэвлэлд ялгаагүй, 3–4 дахин бага зай */
// A4 (300 dpi) = 2480×3508 px → 3600 px хангалттай, storage/траффик хэмнэнэ
const ORIGINAL_MAX_EDGE = 3600;
const ORIGINAL_QUALITY = 0.85;

interface PhotoQuota { applies: boolean; used: number; free_quota: number; extra: number; quota: number }

class QuotaExceededError extends Error {}

function fmtSize(bytes: number): string {
  return bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(2)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

export default function PhotoUploadPage() {
  const { albumId } = useParams<{ albumId: string }>();
  const { profile, signOut } = useAuth();
  const navigate = useNavigate();

  const [album, setAlbum] = useState<AlbumInfo | null>(null);
  const [checkingAccess, setCheckingAccess] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);

  const [files, setFiles] = useState<FileEntry[]>([]);
  // Давхардал шалгах: цомогт байгаа файлын нэрс, дараалалд байгаа нэр+хэмжээ
  const existingNamesRef = useRef<Set<string>>(new Set());
  // Хавтас бүрт цомогт байгаа зургийн тоо («Шагнал 666»)
  const [folderCounts, setFolderCounts] = useState<Record<string, number>>({});
  const queueKeysRef = useRef<Set<string>>(new Set());
  const [skippedDup, setSkippedDup] = useState(0);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [dragging, setDragging] = useState(false);
  const [uploadStarted, setUploadStarted] = useState(false);
  const [successCount, setSuccessCount] = useState(0);

  const [batchPrices, setBatchPrices] = useState<PrintPrices>(defaultPrintPrices());
  const [batchOpen, setBatchOpen] = useState(false);
  const [expandedPrices, setExpandedPrices] = useState<Set<string>>(new Set());

  // Цомог доторх хавтас (сэдэв) — зургуудыг ангилж байршуулна
  const [folders, setFolders] = useState<{ id: string; name: string }[]>([]);
  const [folderId, setFolderId] = useState<string>('');
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [folderError, setFolderError] = useState('');
  const [faceEnabled, setFaceEnabled] = useState(false);
  // «Худалдах» цомогт зурагчин бүрийн зургийн хязгаар (update-49)
  const [quota, setQuota] = useState<PhotoQuota | null>(null);
  const [quotaPkgs, setQuotaPkgs] = useState<QuotaPackage[]>(DEFAULT_QUOTA_PACKAGES);
  const [payPkg, setPayPkg] = useState<QuotaPackage | null>(null);
  const [showQuotaPkgs, setShowQuotaPkgs] = useState(false);
  const [freePlans, setFreePlans] = useState<FreePackage[]>([]);
  const [freeUsed, setFreeUsed] = useState<number | null>(null);
  const [namesReady, setNamesReady] = useState(false);
  const [resumeSignal, setResumeSignal] = useState(0);
  const [pkgModal, setPkgModal] = useState<{ suggestedCode: string | null; needed: number; folderCount: number } | null>(null);

  async function loadQuota(albumIdArg: string): Promise<PhotoQuota | null> {
    const { data, error } = await supabase.rpc('photographer_quota', { p_album_id: albumIdArg });
    const row = !error && Array.isArray(data) ? (data[0] as PhotoQuota | undefined) : undefined;
    const q = row && row.applies ? row : null;
    setQuota(q);
    return q;
  }

  useEffect(() => {
    if (!album || album.is_free) return;
    loadQuota(album.id);
    supabase.from('platform_settings').select('value').eq('key', 'photo_quota_packages').maybeSingle()
      .then(({ data }) => { if (data) setQuotaPkgs(normalizeQuotaPackages(data.value)); });
  }, [album]);

  useEffect(() => {
    if (!album) return;
    albumFaceSearchEnabled(album.id).then(setFaceEnabled);
    supabase.from('album_folders').select('id, name')
      .eq('album_id', album.id)
      .order('sort_order', { ascending: true }).order('created_at', { ascending: true })
      .then(({ data }) => setFolders(data ?? []));
  }, [album]);

  async function createFolder() {
    const name = newFolderName.trim();
    if (!album || !name) return;
    setCreatingFolder(true); setFolderError('');
    const { data, error } = await supabase.from('album_folders')
      .insert({ album_id: album.id, name, sort_order: folders.length })
      .select('id, name').single();
    setCreatingFolder(false);
    if (error || !data) { setFolderError('Хавтас үүсгэж чадсангүй: ' + (error?.message ?? '')); return; }
    setFolders(prev => [...prev, data]);
    setFolderId(data.id);
    setNewFolderName('');
  }

  const fileInputRef = useRef<HTMLInputElement>(null);
  const albumIdRef = useRef(albumId);
  albumIdRef.current = albumId;
  const liveIdsRef = useRef(new Set<string>());
  const previewUrlsRef = useRef(new Map<string, string>());
  const thumbQueueRef = useRef<{ id: string; file: File }[]>([]);
  const thumbActiveRef = useRef(0);
  const thumbPausedRef = useRef(false);
  const thumbEpochRef = useRef(0);

  const pumpThumbs = useCallback(() => {
    if (thumbPausedRef.current) return;
    while (thumbActiveRef.current < UPLOAD_CONCURRENCY && thumbQueueRef.current.length) {
      const job = thumbQueueRef.current.shift()!;
      const epoch = thumbEpochRef.current;
      thumbActiveRef.current += 1;
      makeGridPreviewUrl(job.file)
        .then(url => {
          if (epoch !== thumbEpochRef.current || !liveIdsRef.current.has(job.id)) {
            URL.revokeObjectURL(url);
            return;
          }
          const prevUrl = previewUrlsRef.current.get(job.id);
          if (prevUrl && prevUrl !== url) URL.revokeObjectURL(prevUrl);
          previewUrlsRef.current.set(job.id, url);
          setFiles(prev => prev.some(f => f.id === job.id)
            ? prev.map(f => f.id === job.id ? { ...f, previewUrl: url } : f)
            : prev);
        })
        .catch(() => { /* жижиг зураггүйгээр нэрээр харагдана */ })
        .finally(() => {
          thumbActiveRef.current -= 1;
          if (epoch === thumbEpochRef.current) pumpThumbs();
        });
    }
  }, []);

  useEffect(() => () => {
    thumbEpochRef.current += 1;
    previewUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
    previewUrlsRef.current.clear();
  }, []);

  function revokePreview(id: string) {
    const url = previewUrlsRef.current.get(id);
    if (url) URL.revokeObjectURL(url);
    previewUrlsRef.current.delete(id);
  }

  useEffect(() => {
    if (!albumId || !profile) return;
    (async () => {
      const { data: albumData } = await supabase
        .from('albums')
        .select('id, name, event_date, watermark_type, watermark_value, watermark_position, owner_id, is_free, free_activated, photo_limit, package_code')
        .eq('id', albumId)
        .maybeSingle();

      // Тамганы хүч — багана байхгүй (migration хийгээгүй) үед ч алдаагүй 'medium' болно
      if (albumData) {
        const { data: wmCfg } = await supabase.from('albums').select('watermark_strength').eq('id', albumId).maybeSingle();
        (albumData as AlbumInfo).watermark_strength = (wmCfg as { watermark_strength?: string } | null)?.watermark_strength ?? null;
      }

      if (!albumData) {
        setAccessDenied(true);
        setCheckingAccess(false);
        return;
      }

      // Эзэн болон админ — цомгийн харагдац дээрх «Зураг оруулах» эндээс орно.
      if (albumData.owner_id === profile.id || profile.role?.includes('admin')) {
        setAlbum(albumData);
        setCheckingAccess(false);
        return;
      }

      const { data: membership } = await supabase
        .from('album_photographers')
        .select('status')
        .eq('album_id', albumId)
        .eq('photographer_id', profile.id)
        .maybeSingle();

      if (!membership || membership.status !== 'approved') {
        setAccessDenied(true);
      } else {
        setAlbum(albumData);
      }
      setCheckingAccess(false);
    })();
  }, [albumId, profile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!album?.is_free) return;
    loadFreePackages().then(setFreePlans).catch(() => setFreePlans(DEFAULT_FREE_PACKAGES));
  }, [album?.id, album?.is_free]);

  useEffect(() => {
    if (!album) return;
    let cancel = false;
    setNamesReady(false);
    setFreeUsed(null);
    (async () => {
      const names = new Set<string>();
      const counts: Record<string, number> = {};
      let nonAi = 0;
      let cols = 'filename, folder_id, source';
      try {
        for (let from = 0; from < 20000; from += 1000) {
          let { data, error } = await supabase.from('photo_uploads').select(cols)
            .eq('album_id', album.id).range(from, from + 999);
          if (error && cols.includes('source')) {
            cols = 'filename, folder_id';
            ({ data, error } = await supabase.from('photo_uploads').select(cols)
              .eq('album_id', album.id).range(from, from + 999));
          }
          if (error || !data) break;
          data.forEach(r => {
            const row = r as { filename?: string | null; folder_id?: string | null; source?: string | null };
            if (row.filename) names.add(String(row.filename).toLowerCase());
            const k = row.folder_id || '';
            counts[k] = (counts[k] ?? 0) + 1;
            if (row.source !== 'ai_booth') nonAi++;
          });
          if (data.length < 1000) break;
        }
      } finally {
        if (!cancel) {
          const next = new Set(existingNamesRef.current);
          names.forEach(n => next.add(n));
          existingNamesRef.current = next;
          setFolderCounts(counts);
          setFreeUsed(nonAi);
          setNamesReady(true);
          const resumeOn = loadResumeList(album.id).length > 0;
          setFiles(prev => prev.map(f => {
            const dup = next.has(f.name.toLowerCase());
            // Дахин ачаалсан багц: цомогт нэр нь байгаа файлыг дахин задлахгүй, байршуулахгүй.
            if (resumeOn && f.status === 'idle' && f.file && dup) {
              thumbQueueRef.current = thumbQueueRef.current.filter(j => j.id !== f.id);
              return { ...f, file: null, status: 'done', progress: 100, alreadyUploaded: true, dupInAlbum: true };
            }
            return { ...f, dupInAlbum: f.status === 'idle' ? dup : f.dupInAlbum };
          }));
        }
      }
    })();
    return () => { cancel = true; };
  }, [album?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  function addFiles(incoming: File[]) {
    const accepted = incoming.filter(f => ACCEPTED.includes(f.type) && f.size <= MAX_SIZE);
    // Нэг зургийг хоёр удаа сонгосон бол (нэр + хэмжээ ижил) алгасна
    let skipped = 0;
    const valid = accepted.filter(f => {
      const key = `${f.name.toLowerCase()}|${f.size}`;
      if (queueKeysRef.current.has(key)) { skipped++; return false; }
      queueKeysRef.current.add(key);
      return true;
    });
    if (skipped) setSkippedDup(n => n + skipped);
    const aid = albumIdRef.current;
    const resumeList = aid ? loadResumeList(aid) : [];
    const resumeOn = resumeList.length > 0;
    const thumbs: { id: string; file: File }[] = [];
    const entries: FileEntry[] = valid.map(f => {
      const id = crypto.randomUUID();
      const dupInAlbum = existingNamesRef.current.has(f.name.toLowerCase());
      // Бүтэн зургийн object URL үүсгэхгүй — хэдэн зуун <img> бүтэн JPEG задлаад санах ой дүүргэдэг.
      const already = matchResume(resumeList, f) || (resumeOn && dupInAlbum);
      liveIdsRef.current.add(id);
      if (already) {
        return {
          id, file: null, name: f.name, size: f.size, previewUrl: '',
          status: 'done', progress: 100, errorMsg: '', printPrices: defaultPrintPrices(),
          dupInAlbum: true, alreadyUploaded: true,
        };
      }
      thumbs.push({ id, file: f });
      return {
        id, file: f, name: f.name, size: f.size, previewUrl: '',
        status: 'idle', progress: 0, errorMsg: '', printPrices: defaultPrintPrices(),
        dupInAlbum,
      };
    });
    setFiles(prev => [...prev, ...entries]);
    if (thumbs.length) {
      thumbQueueRef.current.push(...thumbs);
      pumpThumbs();
    }
  }

  function removeFiles(ids: Set<string>) {
    ids.forEach(id => {
      liveIdsRef.current.delete(id);
      revokePreview(id);
    });
    thumbQueueRef.current = thumbQueueRef.current.filter(j => !ids.has(j.id));
    setFiles(prev => {
      prev.filter(e => ids.has(e.id)).forEach(e => {
        queueKeysRef.current.delete(`${e.name.toLowerCase()}|${e.size}`);
      });
      return prev.filter(e => !ids.has(e.id));
    });
    setChecked(prev => { const n = new Set(prev); ids.forEach(i => n.delete(i)); return n; });
  }

  function removeFile(id: string) { removeFiles(new Set([id])); }

  // Байршуулалт дууссаны дараа «Зураг нэмэх» — өмнөх жагсаалтыг цэвэрлээд шинэ зургуудыг шууд дараалалд оруулна
  const addMoreRef = useRef<HTMLInputElement>(null);
  function resetQueue() {
    // Дөнгөж оруулсан зургууд одоо цомогт байгаа — дахин сонговол давхардал гэж тэмдэглэнэ
    const done = files.filter(e => e.status === 'done' && !e.alreadyUploaded);
    done.forEach(e => existingNamesRef.current.add(e.name.toLowerCase()));
    thumbEpochRef.current += 1;
    thumbQueueRef.current = [];
    liveIdsRef.current = new Set();
    previewUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
    previewUrlsRef.current.clear();
    if (done.length) setFolderCounts(c => ({ ...c, [folderId || '']: (c[folderId || ''] ?? 0) + done.length }));
    setFiles([]); queueKeysRef.current = new Set(); setChecked(new Set()); setSkippedDup(0); setUploadStarted(false); setSuccessCount(0);
  }
  const onAddMore = (e: ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (!list.length) return;
    resetQueue();
    addFiles(list);
  };

  const onInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) addFiles(Array.from(e.target.files));
    e.target.value = '';
  };

  const onDrop = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files) addFiles(Array.from(e.dataTransfer.files));
  }, []);

  function setFilePrice(fileId: string, size: PrintSize, field: 'enabled' | 'price', value: boolean | string) {
    setFiles(prev => prev.map(f => {
      if (f.id !== fileId) return f;
      return { ...f, printPrices: { ...f.printPrices, [size]: { ...f.printPrices[size], [field]: value } } };
    }));
  }

  function applyBatchToAll() {
    setFiles(prev => prev.map(f => ({ ...f, printPrices: { ...batchPrices } })));
  }

  function togglePricePanel(id: string) {
    setExpandedPrices(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function setFileStatus(id: string, patch: Partial<FileEntry>) {
    setFiles(prev => prev.map(f => f.id === id ? { ...f, ...patch } : f));
  }

  /**
   * Нэг зургийг ердийн дарааллаар боловсруулна: шахалт/тамга → photos-original + photos-preview + thumb →
   * photo_uploads мөр → (асаалттай бол) царайны хээ. Гараар болон «Камераас шууд» горимд хоёуланд ашиглана.
   */
  async function processAndUpload(
    file: File,
    printPrices: PrintPrices,
    onProgress: (progress: number, status?: UploadStatus) => void,
  ): Promise<string | null> {
    if (!album || !profile) throw new Error('Цомог ачаалагдаагүй байна');
    // «Үнэгүй хуваалцах» цомогт усан тэмдэг тавихгүй (зочид эх зургийг үнэгүй татна)
    // Үнэгүй цомог: зохион байгуулагчийн лого / мэндчилгээг (булангийн давхарга) эх зурагт ч, preview-д ч суулгана
    const brand = album.is_free && hasBrandLayers(album);
    let originalBlob: Blob | null = file;
    let compressed = false;
    if (brand) {
      originalBlob = await applyWatermark(file, { type: 'layers', value: album.watermark_value, position: album.watermark_position, brandOnly: true, keepTiled: true, quality: ORIGINAL_QUALITY, maxSize: ORIGINAL_MAX_EDGE });
      compressed = true;
    } else {
      // Эх файлыг A4-д хангалттай 3600 px / 85% болгож шахна (шахсан нь том болбол эхээр нь үлдээнэ)
      try {
        // Худалдах цомгийн эх файл = худалдан авагчийн төлсөн зураг → сайтын тэмдэггүй.
        // Үнэгүй цомгийн эх файлыг зочид чөлөөтэй татаж хуваалцдаг → жижиг Zuragchin.mn тэмдэгтэй (сурталчилгаа).
        const c = await applyWatermark(file, { type: 'none', value: '', position: album.watermark_position, quality: ORIGINAL_QUALITY, maxSize: ORIGINAL_MAX_EDGE, siteBadge: !!album.is_free });
        // Үнэгүй цомогт тэмдэгтэй хувилбарыг заавал ашиглана; бусад үед шахсан нь жижиг бол үргэлж шахсаныг ашиглана
        if (album.is_free || c.size < file.size) { originalBlob = c; compressed = true; }
      } catch { /* шахаж чадаагүй бол эх файлаар нь */ }
    }
    let previewBlob: Blob | null = album.is_free
      ? await applyWatermark(file, brand
          ? { type: 'layers', value: album.watermark_value, position: album.watermark_position, brandOnly: true, keepTiled: true, maxSize: 1600 }
          : { type: 'none', value: '', position: album.watermark_position, maxSize: 1600 })
      : await makeSalePreview(file, album);

    onProgress(20);

    const ext = compressed ? 'jpg' : (file.name.split('.').pop() ?? 'jpg');
    const baseName = `${crypto.randomUUID()}.${ext}`;
    const originalPath = `${profile.id}/${album.id}/${baseName}`;
    const previewPath = `${profile.id}/${album.id}/${album.is_free ? 'preview_' : 'preview_p2_'}${baseName.replace(/\.\w+$/, '.jpg')}`;

    onProgress(30, 'uploading');

    if (!originalBlob || !previewBlob) throw new Error('Зураг боловсруулагдаагүй');
    const { error: origErr } = await supabase.storage
      .from('photos-original')
      .upload(originalPath, originalBlob, { contentType: compressed ? 'image/jpeg' : file.type, upsert: false });
    originalBlob = null;
    if (origErr) throw new Error(origErr.message);

    onProgress(60);

    const { error: prevErr } = await supabase.storage
      .from('photos-preview')
      .upload(previewPath, previewBlob, { contentType: 'image/jpeg', upsert: false, cacheControl: IMMUTABLE_CACHE });
    if (prevErr) throw new Error(prevErr.message);

    // Цомгийн сүлжээнд харуулах жижиг (~640px) хувилбар — алдаа гарвал preview-ээр харагдана
    let thumb: { path: string; url: string } | null = null;
    try { thumb = await uploadThumb(await makeThumb(previewBlob), profile.id, album.id); }
    catch (e) { console.warn('thumb failed', e); }
    previewBlob = null;

    onProgress(85);

    const { data: { publicUrl } } = supabase.storage
      .from('photos-preview')
      .getPublicUrl(previewPath);

    const originalStoragePath = `photos-original/${originalPath}`;

    const printPricesJson: Record<string, number> = {};
    for (const [size, cfg] of Object.entries(printPrices)) {
      if (cfg.enabled && cfg.price) {
        const n = parseFloat(cfg.price);
        if (!isNaN(n) && n > 0) printPricesJson[size] = n;
      }
    }

    const row = {
      album_id: album.id,
      photographer_id: profile.id,
      original_url: originalStoragePath,
      preview_url: publicUrl,
      print_prices: printPricesJson,
      filename: file.name,
      ...(folderId ? { folder_id: folderId } : {}),
    };
    let { data: inserted, error: dbErr } = await supabase.from('photo_uploads')
      .insert(thumb ? { ...row, thumb_url: thumb.url } : row).select('id').single();
    if (dbErr && thumb && isThumbSqlMissing(dbErr)) {
      // thumb_url багана нэмэгдээгүй (SQL ажиллуулаагүй) — жижиг хувилбаргүйгээр бүртгэнэ
      await supabase.storage.from('photos-preview').remove([thumb.path]).catch(() => null);
      thumb = null;
      ({ data: inserted, error: dbErr } = await supabase.from('photo_uploads').insert(row).select('id').single());
    }
    if (dbErr) {
      // Бүртгэл амжилтгүй бол байршуулсан файлуудыг устгана (зай эзлэхгүй)
      await supabase.storage.from('photos-original').remove([originalPath]).catch(() => null);
      await supabase.storage.from('photos-preview').remove(thumb ? [previewPath, thumb.path] : [previewPath]).catch(() => null);
      if (/QUOTA_EXCEEDED/.test(dbErr.message)) {
        throw new QuotaExceededError(dbErr.message.replace(/^.*QUOTA_EXCEEDED:\s*/, ''));
      }
      throw new Error(dbErr.message);
    }

    // Царай: бүтэн зураг биш, 1600px хүртэл жижигрүүлж, нэг нэгээр нь (багц зэрэгцүүлэхгүй).
    if (faceEnabled && inserted?.id) {
      const photoId = inserted.id;
      try {
        onProgress(92);
        await enqueueFaceScan(async () => {
          const src = await openFaceSource(file, 1600);
          try { await scanAndSavePhoto(photoId, src.canvas); }
          finally { src.close(); }
        });
      } catch (e) {
        console.warn('Face scan failed', e);
      }
    }

    existingNamesRef.current.add(file.name.toLowerCase());
    return inserted?.id ?? null;
  }

  async function afterPackagePaid() {
    if (!albumId) return;
    const { data } = await supabase.from('albums')
      .select('photo_limit, package_code, free_activated')
      .eq('id', albumId).maybeSingle();
    if (data) setAlbum(prev => prev ? { ...prev, ...data } : prev);
    setPkgModal(null);
    setResumeSignal(n => n + 1);
  }

  async function uploadAll() {
    if (!album || !profile || files.length === 0) return;
    setUploadStarted(true);
    thumbPausedRef.current = true;
    let succeeded = files.filter(f => f.status === 'done' && !f.alreadyUploaded).length;

    // Идэвхжсэн «үнэгүй хуваалцах» цомгийн багцын хязгаар
    let remaining = Infinity;
    let quotaLimit = 0;
    if (!album.is_free) {
      const q = await loadQuota(album.id);
      if (q) { remaining = Math.max(0, q.quota - q.used); quotaLimit = q.quota; }
    }
    if (album.is_free && album.free_activated && album.photo_limit) {
      const { count } = await supabase.from('photo_uploads').select('id', { count: 'exact', head: true })
        .eq('album_id', album.id).neq('source', 'ai_booth');
      remaining = Math.max(0, album.photo_limit - (count ?? 0));
    }

    const resumeOn = loadResumeList(album.id).length > 0;
    const pending = files.filter(f => f.status !== 'done' && f.file);

    try {
      // Нэг үед 3 зураг: тамга/canvas зэрэгцэн хэдэн зуугаар үүсэхгүй.
      await runPool(pending, UPLOAD_CONCURRENCY, async (entry) => {
        const file = entry.file;
        if (!file) return;
        // Дарааллын хуулбар файл руу заахаа болино. Алдаа гарвал буцааж тавина.
        entry.file = null;
        if (resumeOn && existingNamesRef.current.has(entry.name.toLowerCase())) {
          setFileStatus(entry.id, { status: 'done', progress: 100, file: null, alreadyUploaded: true, dupInAlbum: true, errorMsg: '' });
          return;
        }
        if (remaining <= 0) {
          entry.file = file;
          setFileStatus(entry.id, {
            status: 'error',
            file,
            errorMsg: album.is_free
              ? `Багцын хязгаар (${album.photo_limit} зураг) хүрсэн. Илүү том багц авна уу.`
              : `Таны зургийн хязгаар (${quotaLimit.toLocaleString()} зураг) дүүрсэн. Нэмэлт багц аваад дахин оролдоно уу.`,
          });
          return;
        }
        remaining -= 1;
        setFileStatus(entry.id, { status: 'processing', progress: 0, file: null });
        try {
          await processAndUpload(file, entry.printPrices, (progress, status) =>
            setFileStatus(entry.id, status ? { status, progress } : { progress }));
          setFileStatus(entry.id, { status: 'done', progress: 100, file: null });
          saveUploaded(album.id, file);
          existingNamesRef.current.add(entry.name.toLowerCase());
          succeeded += 1;
        } catch (err) {
          if (err instanceof QuotaExceededError) remaining = 0;
          const msg = err instanceof Error ? err.message : 'Upload failed';
          entry.file = file;
          setFileStatus(entry.id, { status: 'error', errorMsg: msg, file });
        }
      });
    } finally {
      thumbPausedRef.current = false;
      pumpThumbs();
    }
    setSuccessCount(succeeded);
    if (!album.is_free) loadQuota(album.id);
  }

  const allDone = files.length > 0 && files.every(f => f.status === 'done' || f.status === 'error');
  const camVis = useCameraUploadVisibility();
  const isSiteAdmin = !!profile?.role?.includes('admin');
  const anyUploading = files.some(f => f.status === 'uploading' || f.status === 'processing');
  // Явцын тоо: хэдэн зургаас хэд нь орсон + үлдсэн хугацааны тооцоо
  const totalCount = files.length;
  const doneNow = files.filter(f => f.status === 'done').length;
  const errNow = files.filter(f => f.status === 'error').length;
  const finishedNow = doneNow + errNow;
  const progressPct = totalCount ? Math.round((finishedNow / totalCount) * 100) : 0;
  const rateRef = useRef<{ t0: number; f0: number } | null>(null);
  if (anyUploading && !rateRef.current) rateRef.current = { t0: Date.now(), f0: finishedNow };
  if (!anyUploading && rateRef.current) rateRef.current = null;
  const etaText = (() => {
    const r = rateRef.current;
    if (!r) return '';
    const n = finishedNow - r.f0;
    const secs = (Date.now() - r.t0) / 1000;
    if (n < 2 || secs < 5) return '';
    const left = Math.round(((totalCount - finishedNow) * secs) / n);
    if (left <= 0) return '';
    return left >= 60 ? `≈ ${Math.ceil(left / 60)} мин үлдлээ` : `≈ ${left} сек үлдлээ`;
  })();
  const pendingCount = files.filter(f => f.status === 'idle').length;

  if (checkingAccess) {
    return (
      <div className="min-h-screen bg-stone-950 flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-white/20 border-t-amber-500 rounded-full animate-spin" />
      </div>
    );
  }

  if (accessDenied) {
    return (
      <div className="min-h-screen bg-stone-950 flex items-center justify-center p-6">
        <div className="text-center max-w-sm">
          <div className="w-14 h-14 bg-red-500/10 rounded-full flex items-center justify-center mx-auto mb-4">
            <AlertCircle className="w-7 h-7 text-red-400" />
          </div>
          <p className="text-white font-semibold text-lg mb-2">Хандах эрхгүй</p>
          <p className="text-stone-400 text-sm mb-6">
            Энэ цомогт зураг байршуулахын тулд зөвшөөрөгдсөн хүсэлт шаардлагатай.
          </p>
          <button onClick={() => navigate('/dashboard')}
            className="bg-amber-500 hover:bg-amber-400 text-stone-950 font-semibold px-5 py-2.5 rounded-xl transition-colors text-sm">
            Хяналтын самбар руу буцах
          </button>
        </div>
      </div>
    );
  }

  // Усан тэмдгийн мэдээлэл харуулах
  const wmTypeLabel = () => {
    if (album?.watermark_type === 'layers') {
      try {
        const layers = JSON.parse(album.watermark_value);
        return `${layers.length} давхарга`;
      } catch { return 'Давхарга'; }
    }
    return album?.watermark_type === 'text' ? 'Текст' : 'Зураг';
  };

  return (
    <div className="min-h-screen bg-stone-950">
      <header className="border-b border-white/10 sticky top-0 z-20 bg-stone-950/90 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button onClick={() => navigate('/dashboard')} className="text-stone-400 hover:text-white transition-colors">
              <ArrowLeft className="w-5 h-5" />
            </button>
            <a href="/" title="Нүүр хуудас" className="flex items-center gap-2.5 hover:opacity-80 transition-opacity">
              <BrandMark className="w-8 h-8 flex-shrink-0" />
              <div>
                <span className="font-brand text-white font-semibold tracking-tight">Zuragchin</span>
                <span className="font-brand text-amber-400 font-semibold">.mn</span>
              </div>
            </a>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2 text-stone-300">
              <div className="w-8 h-8 bg-white/10 rounded-full flex items-center justify-center">
                <User className="w-4 h-4" />
              </div>
              <div className="hidden sm:block">
                <p className="text-sm font-medium leading-none">{profile?.name || profile?.email}</p>
                <p className="text-xs text-stone-500 mt-0.5 capitalize">{profile?.role?.join(', ')}</p>
              </div>
            </div>
            <button onClick={signOut} className="flex items-center gap-2 text-stone-400 hover:text-white transition-colors text-sm">
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Гарах</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-10">
        <div className="mb-8">
          <p className="text-stone-500 text-sm mb-1">Байршуулж байгаа цомог</p>
          <h1 className="text-white text-3xl font-bold">{album?.name}</h1>
          <p className="text-stone-400 text-sm mt-1">
            {album && new Date(album.event_date).toLocaleDateString('mn-MN', {
              weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
            })}
          </p>
        </div>

        {album && (isSiteAdmin || camVis.local || camVis.ftp) && camVis.loaded && (
          <div className="mb-6 space-y-4">
            {(isSiteAdmin || camVis.local) && (
              <div>
                {isSiteAdmin && !camVis.local && <p className="text-[11px] text-stone-500 mb-1">👁‍🗨 Хэрэглэгчдэд нуугдсан (зөвхөн админд харагдаж байна)</p>}
                <LocalFolderPanel
                  albumId={album.id}
                  process={(file, onProgress) => processAndUpload(file, batchPrices, p => onProgress(p))}
                  knownNamesRef={existingNamesRef}
                  namesReady={namesReady}
                  resumeSignal={resumeSignal}
                  upgrade={album.is_free
                    ? {
                        mode: 'absolute',
                        used: freeUsed ?? 0,
                        limit: album.free_activated && album.photo_limit ? album.photo_limit : null,
                        plans: freePlans,
                      }
                    : quota
                      ? { mode: 'additive', used: quota.used, limit: quota.quota, plans: quotaPkgs }
                      : null}
                  onUpgrade={(info: { plan: PhotoPlan | null; needed: number; folderCount: number }) => {
                    if (album.is_free) {
                      setPkgModal({ suggestedCode: info.plan?.code ?? null, needed: info.needed, folderCount: info.folderCount });
                      return;
                    }
                    if (info.plan) setPayPkg({ code: info.plan.code, name: info.plan.name, photos: info.plan.photos, price: info.plan.price });
                    else setShowQuotaPkgs(true);
                  }}
                />
              </div>
            )}
            {(isSiteAdmin || camVis.ftp) && (
              <div>
                {isSiteAdmin && !camVis.ftp && <p className="text-[11px] text-stone-500 mb-1">👁‍🗨 Хэрэглэгчдэд нуугдсан (зөвхөн админд харагдаж байна)</p>}
                <CameraInboxPanel
                  albumId={album.id}
                  process={(file, onProgress) => processAndUpload(file, batchPrices, p => onProgress(p))}
                />
              </div>
            )}
          </div>
        )}

        {allDone && successCount === 0 && files.some(f => f.alreadyUploaded) && (
          <div className="mb-6 bg-white/5 border border-white/10 rounded-2xl p-5">
            <p className="text-white font-semibold">Сонгосон зургууд аль хэдийн энэ цомогт орсон</p>
            <p className="text-stone-400 text-sm mt-0.5">Дахин байршуулаагүй. Шинэ зураг нэмбэл үргэлжлүүлнэ.</p>
          </div>
        )}

        {allDone && successCount > 0 && (
          <div className="mb-6 bg-green-500/10 border border-green-500/20 rounded-2xl p-5 flex items-start gap-4">
            <div className="w-10 h-10 bg-green-500/15 rounded-xl flex items-center justify-center flex-shrink-0">
              <CheckCircle2 className="w-5 h-5 text-green-400" />
            </div>
            <div className="flex-1">
              <p className="text-green-400 font-semibold">{successCount} зураг амжилттай оруулагдлаа</p>
              <p className="text-stone-400 text-sm mt-0.5">
                {[
                  files.some(f => f.status === 'error') ? `${files.filter(f => f.status === 'error').length} зурагт алдаа гарлаа.` : '',
                  files.some(f => f.alreadyUploaded) ? `${files.filter(f => f.alreadyUploaded).length} зураг аль хэдийн орсон тул алгассан.` : '',
                  !files.some(f => f.status === 'error') && !files.some(f => f.alreadyUploaded) ? 'Бүх зураг амжилттай байршлаа.' : '',
                ].filter(Boolean).join(' ')}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 justify-end">
              <input ref={addMoreRef} type="file" multiple accept=".jpg,.jpeg,.png,.webp" className="hidden" onChange={onAddMore} />
              <button onClick={() => addMoreRef.current?.click()}
                className="flex items-center gap-1.5 text-sm text-stone-950 font-semibold bg-green-500 hover:bg-green-400 px-3 py-1.5 rounded-lg transition-colors">
                <Plus className="w-4 h-4" /> Зураг нэмэх
              </button>
              <button onClick={resetQueue}
                className="text-sm text-stone-400 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 px-3 py-1.5 rounded-lg transition-colors">
                Дахин байршуулах
              </button>
              <button onClick={() => navigate(`/dashboard/albums/${albumId}/photos?dups=1`)}
                className="text-sm text-white bg-white/5 hover:bg-white/10 border border-white/10 px-3 py-1.5 rounded-lg transition-colors">
                Давхардал шалгах / устгах
              </button>
              <button onClick={() => navigate(`/dashboard/albums/${albumId}/photos`)}
                className="text-sm text-stone-950 font-semibold bg-amber-500 hover:bg-amber-400 px-3 py-1.5 rounded-lg transition-colors">
                Цомог харах
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-6">
            {!uploadStarted && (
              <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
                <p className="text-white font-semibold flex items-center gap-2 mb-1">
                  <FolderOpen className="w-4 h-4 text-amber-400" /> Хавтас (сэдэв)
                </p>
                <p className="text-stone-500 text-xs mb-3">
                  Зургуудыг сэдвээр нь ангилбал зочид өөрийн зургийг амархан олно. Жишээ нь: «Нээлт», «Шагнал гардуулах», «1-р ангийнхан».
                </p>
                <div className="flex flex-wrap gap-2 mb-3">
                  <button type="button" onClick={() => setFolderId('')}
                    className={`px-3 py-1.5 rounded-lg text-sm border ${folderId === '' ? 'bg-amber-500 border-amber-500 text-stone-950 font-semibold' : 'border-white/10 text-stone-300 hover:border-white/30'}`}>
                    Хавтасгүй{folderCounts[''] ? <span className="ml-1 opacity-70">{folderCounts['']}</span> : null}
                  </button>
                  {folders.map(f => (
                    <button key={f.id} type="button" onClick={() => setFolderId(f.id)}
                      className={`px-3 py-1.5 rounded-lg text-sm border ${folderId === f.id ? 'bg-amber-500 border-amber-500 text-stone-950 font-semibold' : 'border-white/10 text-stone-300 hover:border-white/30'}`}>
                      {f.name}<span className="ml-1 opacity-70">{folderCounts[f.id] ?? 0}</span>
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input value={newFolderName} onChange={e => setNewFolderName(e.target.value)} maxLength={60}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); createFolder(); } }}
                    placeholder="Шинэ хавтасны нэр"
                    className="flex-1 bg-stone-900 border border-white/10 focus:border-amber-500/50 text-white rounded-xl px-3 py-2 text-sm outline-none" />
                  <button type="button" onClick={createFolder} disabled={creatingFolder || !newFolderName.trim()}
                    className="flex items-center gap-1.5 bg-white/10 hover:bg-white/15 disabled:opacity-50 text-white px-3 rounded-xl text-sm">
                    {creatingFolder ? <Loader2 className="w-4 h-4 animate-spin" /> : <FolderPlus className="w-4 h-4" />} Үүсгэх
                  </button>
                </div>
                {folderError && <p className="text-red-400 text-xs mt-2">{folderError}</p>}
              </div>
            )}
            {!uploadStarted && (
              <div
                onDragOver={e => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-2xl p-10 text-center cursor-pointer transition-all duration-200 ${
                  dragging ? 'border-amber-500 bg-amber-500/5' : 'border-white/15 hover:border-white/30 hover:bg-white/5'
                }`}
              >
                <input ref={fileInputRef} type="file" multiple accept=".jpg,.jpeg,.png,.webp" className="hidden" onChange={onInputChange} />
                <div className="w-14 h-14 bg-amber-500/10 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Upload className="w-7 h-7 text-amber-400" />
                </div>
                <p className="text-white font-semibold text-lg mb-1">
                  {dragging ? 'Зурагнуудаа энд тавина уу' : 'Зурагнуудаа чирж оруулах'}
                </p>
                <p className="text-stone-400 text-sm mb-3">эсвэл дарж сонгоно уу</p>
                <p className="text-stone-600 text-xs">JPG, PNG, WebP — хамгийн ихдээ 20MB</p>
              </div>
            )}

            {files.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-white font-medium">{files.length} зураг сонгогдсон</h3>
                  {!uploadStarted && (
                    <button onClick={() => fileInputRef.current?.click()} className="text-xs text-amber-400 hover:text-amber-300 transition-colors">
                      + Нэмэх
                    </button>
                  )}
                </div>
                {!uploadStarted && (() => {
                  const dups = files.filter(f => f.dupInAlbum && f.status === 'idle');
                  return (
                    <>
                      {skippedDup > 0 && (
                        <p className="text-stone-400 text-xs bg-white/5 border border-white/10 rounded-xl px-3 py-2">
                          Нэг зургийг давхар сонгосон {skippedDup} файлыг автоматаар алгаслаа.
                        </p>
                      )}
                      {dups.length > 0 && (
                        <div className="flex items-center justify-between gap-3 flex-wrap bg-amber-500/10 border border-amber-500/40 rounded-xl px-3 py-2.5">
                          <p className="text-amber-100 text-sm">
                            <b>{dups.length}</b> зураг энэ цомогт <b>ижил нэртэй аль хэдийн байна</b> — дахин оруулбал эрх дэмий зарцуулна.
                          </p>
                          <button onClick={() => removeFiles(new Set(dups.map(d => d.id)))}
                            className="bg-amber-500 hover:bg-amber-400 text-stone-950 font-semibold text-sm px-3 py-1.5 rounded-lg">
                            Давхардсан {dups.length}-ийг хасах
                          </button>
                        </div>
                      )}
                      <div className="flex items-center gap-3 flex-wrap text-xs">
                        <button onClick={() => setChecked(checked.size === files.length ? new Set() : new Set(files.map(f => f.id)))}
                          className="text-stone-400 hover:text-white">
                          {checked.size === files.length ? 'Сонголтыг цуцлах' : 'Бүгдийг сонгох'}
                        </button>
                        {checked.size > 0 && (
                          <button onClick={() => removeFiles(checked)}
                            className="flex items-center gap-1 bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-red-200 font-semibold px-3 py-1.5 rounded-lg">
                            <X className="w-3.5 h-3.5" /> Сонгосон {checked.size} зургийг хасах
                          </button>
                        )}
                        <span className="text-stone-600">Зураг дээрх ☐ тэмдгээр сонгоно</span>
                      </div>
                    </>
                  );
                })()}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {files.map(entry => (
                    <FileCard
                      key={entry.id}
                      entry={entry}
                      uploadStarted={uploadStarted}
                      priceExpanded={expandedPrices.has(entry.id)}
                      onTogglePrices={() => togglePricePanel(entry.id)}
                      onRemove={() => removeFile(entry.id)}
                      checked={checked.has(entry.id)}
                      onCheck={() => setChecked(prev => { const n = new Set(prev); if (n.has(entry.id)) n.delete(entry.id); else n.add(entry.id); return n; })}
                      onPriceChange={(size, field, value) => setFilePrice(entry.id, size as PrintSize, field, value)}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-5">
            <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
              <h3 className="text-white font-medium mb-3 flex items-center gap-2">
                <Eye className="w-4 h-4 text-amber-400" />Усан тэмдэг
              </h3>
              <div className="space-y-2 text-sm">
                <Row label="Төрөл" value={wmTypeLabel()} />
                <Row label="Тунгалаг байдал" value="70%" />
              </div>
            </div>

            <div className="bg-white/5 border border-white/10 rounded-2xl overflow-hidden">
              <button onClick={() => setBatchOpen(o => !o)} className="w-full flex items-center justify-between px-5 py-4 hover:bg-white/5 transition-colors">
                <h3 className="text-white font-medium flex items-center gap-2">
                  <Tag className="w-4 h-4 text-amber-400" />Бөөнөөр хэвлэх үнэ
                </h3>
                {batchOpen ? <ChevronUp className="w-4 h-4 text-stone-500" /> : <ChevronDown className="w-4 h-4 text-stone-500" />}
              </button>
              {batchOpen && (
                <div className="px-5 pb-5 space-y-3 border-t border-white/10 pt-4">
                  <p className="text-stone-400 text-xs mb-3">Үнэ нэг удаа тохируулаад бүх зурагт хэрэглэнэ.</p>
                  {PRINT_SIZES.map(size => (
                    <PrintSizeRow key={size} size={size}
                      enabled={batchPrices[size].enabled} price={batchPrices[size].price}
                      onToggle={v => setBatchPrices(p => ({ ...p, [size]: { ...p[size], enabled: v } }))}
                      onPrice={v => setBatchPrices(p => ({ ...p, [size]: { ...p[size], price: v } }))} />
                  ))}
                  {files.length > 0 && (
                    <button onClick={applyBatchToAll} className="w-full mt-2 bg-white/5 hover:bg-white/10 border border-white/10 text-white text-sm font-medium py-2 rounded-xl transition-colors">
                      Бүх {files.length} зурагт хэрэглэх
                    </button>
                  )}
                </div>
              )}
            </div>

            {quota && (() => {
              const left = Math.max(0, quota.quota - quota.used);
              const pending = files.filter(f => f.status === 'idle');
              const over = Math.max(0, pending.length - left);
              const overBytes = pending.slice(left).reduce((n, f) => n + f.size, 0);
              const pct = Math.min(100, Math.round((quota.used / Math.max(1, quota.quota)) * 100));
              return (
                <div className={`rounded-2xl p-5 border ${over > 0 ? 'bg-amber-500/10 border-amber-500/40' : 'bg-white/5 border-white/10'}`}>
                  <h3 className="text-white font-medium flex items-center gap-2 mb-3"><Gauge className="w-4 h-4 text-amber-400" />Таны зургийн хязгаар</h3>
                  <div className="flex justify-between text-sm mb-1.5">
                    <span className="text-stone-400">Оруулсан</span>
                    <span className="text-white font-semibold">{quota.used.toLocaleString()} / {quota.quota.toLocaleString()} зураг</span>
                  </div>
                  <div className="h-2 bg-white/10 rounded-full overflow-hidden"><div className={`h-full ${pct >= 90 ? 'bg-red-400' : 'bg-amber-400'}`} style={{ width: `${pct}%` }} /></div>
                  <p className="text-stone-500 text-xs mt-2">
                    Үнэгүй {quota.free_quota.toLocaleString()} зураг{quota.extra > 0 ? ` + нэмэлт ${quota.extra.toLocaleString()}` : ''}. AI бүүтийн зураг тооцогдохгүй.
                  </p>
                  {(() => {
                    const failedQuota = files.filter(f => f.status === 'error').length;
                    const full = left === 0;
                    const urgent = over > 0 || full;
                    const open = urgent || showQuotaPkgs;
                    return (
                      <div className={`mt-4 pt-4 border-t ${urgent ? 'border-amber-500/30' : 'border-white/10'} space-y-3`}>
                        {!open ? (
                          <button onClick={() => setShowQuotaPkgs(true)}
                            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-white/10 hover:bg-white/15 text-white">
                            <Plus className="w-4 h-4" /> Цомгийн багтаамж нэмэх
                          </button>
                        ) : (
                          <>
                            <p className={`${urgent ? 'text-amber-100' : 'text-stone-300'} text-sm leading-relaxed`}>
                              {over > 0 ? (
                                <>Та <b>{pending.length.toLocaleString()}</b> зураг сонгосон. Үлдсэн эрх <b>{left.toLocaleString()}</b> зураг тул
                                  <b className="text-amber-300"> {over.toLocaleString()} зураг ({fmtSize(overBytes)})</b> хязгаараас хэтэрч байна.
                                  Эдгээрийг цомогт оруулахын тулд нэмэлт багц авна уу:</>
                              ) : full ? (
                                <><b className="text-amber-300">Зургийн хязгаар дүүрсэн.</b> Цааш зураг оруулахын тулд нэмэлт багц авна уу
                                  {failedQuota > 0 ? <> — төлсний дараа орж чадаагүй <b>{failedQuota}</b> зураг дахин оролдоно</> : null}:</>
                              ) : (
                                <>Үлдсэн эрх <b>{left.toLocaleString()}</b> зураг. Урьдчилан багтаамж нэмэх бол багцаа сонгоно уу:</>
                              )}
                            </p>
                            <div className="grid gap-2">
                              {quotaPkgs.map(p => (
                                <button key={p.code} onClick={() => setPayPkg(p)}
                                  className={`flex items-center justify-between px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors ${urgent && p.photos >= Math.max(over, failedQuota, 1) ? 'bg-amber-500 hover:bg-amber-400 text-stone-950' : 'bg-white/10 hover:bg-white/15 text-white'}`}>
                                  <span>{p.name}</span><span>₮{p.price.toLocaleString()} · QPay</span>
                                </button>
                              ))}
                            </div>
                            {over > 0 && <p className="text-stone-400 text-xs">Төлөхгүй бол «Зураг байршуулах» дарахад эхний {left.toLocaleString()} зураг л орно.</p>}
                            {!urgent && <button onClick={() => setShowQuotaPkgs(false)} className="text-xs text-stone-500 hover:text-stone-300">Хаах</button>}
                          </>
                        )}
                      </div>
                    );
                  })()}
                </div>
              );
            })()}

            {files.length > 0 && !allDone && (
              <button onClick={uploadAll} disabled={anyUploading || files.length === 0}
                className="w-full bg-amber-500 hover:bg-amber-400 disabled:opacity-50 disabled:cursor-not-allowed text-stone-950 font-bold py-3.5 rounded-xl transition-colors flex items-center justify-center gap-2.5 text-base">
                {anyUploading ? (
                  <><Loader2 className="w-5 h-5 animate-spin" />Байршуулж байна… {doneNow} / {totalCount}</>
                ) : (
                  <><Upload className="w-5 h-5" />{pendingCount > 0 ? `${pendingCount} ` : ''}Зураг байршуулах</>
                )}
              </button>
            )}

            {files.length > 0 && (
              <div className="bg-white/5 border border-white/10 rounded-2xl p-4 space-y-2">
                <div className="pb-2 mb-1 border-b border-white/10">
                  <div className="flex items-baseline justify-between">
                    <span className="text-white font-bold text-lg">{doneNow.toLocaleString()} / {totalCount.toLocaleString()}</span>
                    <span className="text-stone-400 text-sm">{progressPct}%</span>
                  </div>
                  <p className="text-stone-400 text-xs">
                    зураг цомогт орлоо{errNow > 0 ? ` · ${errNow} алдаа` : ''}{totalCount - finishedNow > 0 ? ` · ${(totalCount - finishedNow).toLocaleString()} үлдсэн` : ''}{etaText ? ` · ${etaText}` : ''}
                  </p>
                  <div className="mt-2 h-2 rounded-full bg-white/10 overflow-hidden flex">
                    <div className="h-full bg-green-500 transition-all" style={{ width: `${totalCount ? (doneNow / totalCount) * 100 : 0}%` }} />
                    <div className="h-full bg-red-500 transition-all" style={{ width: `${totalCount ? (errNow / totalCount) * 100 : 0}%` }} />
                  </div>
                </div>
                <StatusRow label="Дараалалд" value={files.filter(f => f.status === 'idle').length} color="text-stone-300" />
                <StatusRow label="Боловсруулж байна" value={files.filter(f => f.status === 'processing').length} color="text-amber-400" />
                <StatusRow label="Байршуулж байна" value={files.filter(f => f.status === 'uploading').length} color="text-blue-400" />
                <StatusRow label="Дууссан" value={files.filter(f => f.status === 'done' && !f.alreadyUploaded).length} color="text-green-400" />
                {files.some(f => f.alreadyUploaded) && (
                  <StatusRow label="Аль хэдийн орсон" value={files.filter(f => f.alreadyUploaded).length} color="text-stone-300" />
                )}
                <StatusRow label="Алдаа" value={files.filter(f => f.status === 'error').length} color="text-red-400" />
              </div>
            )}
          </div>
        </div>
      </main>
      {payPkg && album && (
        <QuotaPayModal albumId={album.id} pkg={payPkg}
          onClose={() => setPayPkg(null)}
          onPaid={() => {
            setPayPkg(null);
            loadQuota(album.id);
            // Хязгаараас болж орж чадаагүй зургуудыг дахин дараалалд оруулна
            setFiles(prev => prev.map(f => (f.status === 'error' && /хязгаар|quota/i.test(f.errorMsg ?? '') ? { ...f, status: 'idle', progress: 0, errorMsg: '' } : f)));
            setResumeSignal(n => n + 1);
          }} />
      )}
      {pkgModal && album?.is_free && (
        <PackageUpgradeModal
          albumId={album.id}
          plans={freePlans}
          suggestedCode={pkgModal.suggestedCode}
          minPhotos={pkgModal.needed}
          folderCount={pkgModal.folderCount}
          currentCode={album.package_code ?? null}
          activated={!!album.free_activated}
          onClose={() => setPkgModal(null)}
          onPaid={() => { void afterPackagePaid(); }}
        />
      )}
    </div>
  );
}

function FileCard({ entry, uploadStarted, priceExpanded, onTogglePrices, onRemove, onPriceChange, checked, onCheck }: {
  entry: FileEntry; uploadStarted: boolean; priceExpanded: boolean;
  checked: boolean; onCheck: () => void;
  onTogglePrices: () => void; onRemove: () => void;
  onPriceChange: (size: string, field: 'enabled' | 'price', value: boolean | string) => void;
}) {
  const statusColor: Record<UploadStatus, string> = {
    idle: 'bg-stone-500', processing: 'bg-amber-500', uploading: 'bg-blue-500', done: 'bg-green-500', error: 'bg-red-500',
  };
  return (
    <div className={`bg-white/5 border rounded-xl overflow-hidden ${checked ? 'border-red-400/70' : entry.dupInAlbum && !uploadStarted ? 'border-amber-500/60' : 'border-white/10'}`}>
      <div className="relative aspect-square">
        {entry.previewUrl ? (
          <img src={entry.previewUrl} alt={entry.name} decoding="async" className={`w-full h-full object-cover ${checked ? 'opacity-60' : ''}`} />
        ) : (
          <div className="w-full h-full bg-stone-900 flex items-center justify-center">
            {entry.status === 'idle' && entry.file ? <Loader2 className="w-5 h-5 text-stone-600 animate-spin" /> : null}
          </div>
        )}
        {!uploadStarted && (
          <button onClick={onCheck} aria-label="Сонгох"
            className={`absolute top-1.5 left-1.5 w-6 h-6 rounded-md border-2 flex items-center justify-center ${checked ? 'bg-red-500 border-red-500' : 'bg-stone-950/60 border-white/70'}`}>
            {checked && <CheckCircle2 className="w-4 h-4 text-white" />}
          </button>
        )}
        {entry.dupInAlbum && !uploadStarted && (
          <span className="absolute bottom-1.5 right-1.5 bg-amber-500 text-stone-950 text-[10px] font-bold px-1.5 py-0.5 rounded">Цомогт байгаа</span>
        )}
        {!uploadStarted && (
          <button onClick={onRemove} className="absolute top-1.5 right-1.5 w-6 h-6 bg-stone-950/80 hover:bg-red-500 rounded-full flex items-center justify-center transition-colors">
            <X className="w-3.5 h-3.5 text-white" />
          </button>
        )}
        {(entry.status === 'processing' || entry.status === 'uploading') && (
          <div className="absolute inset-0 bg-stone-950/60 flex flex-col items-center justify-center gap-2">
            <Loader2 className="w-6 h-6 text-amber-400 animate-spin" />
            <div className="w-4/5 h-1.5 bg-white/10 rounded-full overflow-hidden">
              <div className="h-full bg-amber-500 rounded-full transition-all duration-300" style={{ width: `${entry.progress}%` }} />
            </div>
            <p className="text-white text-xs">{entry.progress}%</p>
          </div>
        )}
        {entry.status === 'done' && (
          <div className="absolute inset-0 bg-stone-950/40 flex items-center justify-center">
            <CheckCircle2 className="w-8 h-8 text-green-400" />
          </div>
        )}
        {entry.status === 'error' && (
          <div className="absolute inset-0 bg-stone-950/60 flex flex-col items-center justify-center gap-1 p-2">
            <AlertCircle className="w-6 h-6 text-red-400 flex-shrink-0" />
            <p className="text-red-300 text-xs text-center line-clamp-2">{entry.errorMsg}</p>
          </div>
        )}
        <div className={`absolute bottom-1.5 left-1.5 w-2 h-2 rounded-full ${statusColor[entry.status]}`} />
      </div>
      <div className="p-2">
        <p className="text-stone-300 text-xs truncate">{entry.name}</p>
        <p className="text-stone-600 text-xs">{(entry.size / 1024 / 1024).toFixed(1)} MB</p>
        {!uploadStarted && (
          <button onClick={onTogglePrices} className="mt-2 w-full flex items-center justify-between text-xs text-stone-400 hover:text-white bg-white/5 hover:bg-white/10 rounded-lg px-2.5 py-1.5 transition-colors">
            <span className="flex items-center gap-1.5"><Tag className="w-3 h-3" />Хэвлэх үнэ</span>
            {priceExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        )}
      </div>
      {priceExpanded && !uploadStarted && (
        <div className="px-2 pb-2 space-y-1.5 border-t border-white/5 pt-2">
          {PRINT_SIZES.map(size => (
            <PrintSizeRow key={size} size={size} compact
              enabled={entry.printPrices[size].enabled} price={entry.printPrices[size].price}
              onToggle={v => onPriceChange(size, 'enabled', v)}
              onPrice={v => onPriceChange(size, 'price', v)} />
          ))}
        </div>
      )}
    </div>
  );
}

function PrintSizeRow({ size, enabled, price, onToggle, onPrice, compact = false }: {
  size: string; enabled: boolean; price: string;
  onToggle: (v: boolean) => void; onPrice: (v: string) => void; compact?: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <label className="flex items-center gap-2 cursor-pointer select-none flex-shrink-0">
        <input type="checkbox" checked={enabled} onChange={e => onToggle(e.target.checked)} className="w-3.5 h-3.5 accent-amber-500 cursor-pointer" />
        <span className={`font-medium ${compact ? 'text-xs text-stone-400' : 'text-sm text-stone-300'} w-12`}>{size}</span>
      </label>
      <div className="flex-1 relative">
        <span className={`absolute left-2 top-1/2 -translate-y-1/2 ${compact ? 'text-xs' : 'text-sm'} text-stone-500`}>₮</span>
        <input type="number" min="0" value={price} disabled={!enabled} onChange={e => onPrice(e.target.value)} placeholder="0"
          className={`w-full bg-white/5 border ${enabled ? 'border-white/15 text-white' : 'border-white/5 text-stone-600'} rounded-lg pl-6 pr-2 ${compact ? 'py-1 text-xs' : 'py-1.5 text-sm'} outline-none focus:border-amber-500/50 transition-colors disabled:cursor-not-allowed`} />
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-stone-500">{label}</span>
      <span className="text-stone-300 capitalize">{value}</span>
    </div>
  );
}

function StatusRow({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="flex justify-between text-sm">
      <span className="text-stone-500">{label}</span>
      <span className={`font-semibold ${color}`}>{value}</span>
    </div>
  );
}

/** Цомогт лого / текст / эзний нэмсэн битүү тамга давхарга байгаа эсэх */
function hasBrandLayers(album: { watermark_type: string; watermark_value: string }): boolean {
  if (album.watermark_type !== 'layers' || !album.watermark_value) return false;
  try {
    const layers = JSON.parse(album.watermark_value) as { type: string; text?: string; imagePreview?: string }[];
    return Array.isArray(layers) && layers.some(l => ((l.type === 'text' || l.type === 'tiled-text') && !!l.text?.trim()) || (l.type === 'image' && !!l.imagePreview));
  } catch { return false; }
}
