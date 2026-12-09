import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { AlertCircle, ArrowUpCircle, CheckCircle2, FolderOpen, Loader2, Pause, Play } from 'lucide-react';
import { fmtMNT } from '../lib/freePackages';
import {
  folderFileDecision, isPhotoLimitError, projectedAlbumPhotos, smallestFittingPlan, type PhotoPlan,
} from '../lib/packageFit';

/**
 * 📁 Компьютерийн хавтаснаас шууд — Sony камер FTP-ээр ЭНЭ компьютер дээрх FTP сервер (FileZilla Server)
 * рүү зураг илгээнэ → тэр хавтсыг энэ самбар 3 сек тутам шалгаж, шинэ зураг бүрийг ердийн байршуулалтын
 * дарааллаар (тамга, preview, thumb, квот, царай) цомогт нэмнэ. Файлыг устгахгүй — орсон файлуудыг
 * энэ төхөөрөмж дээр (localStorage) тэмдэглэж, дахин оруулахгүй. Chrome / Edge шаардана.
 */

const POLL_MS = 3000;
const MAX_BYTES = 80 * 1024 * 1024;
const MAX_TRIES = 3;
const IMAGE_EXT = /\.(jpe?g|png|webp)$/i;

/* eslint-disable @typescript-eslint/no-explicit-any */
type DirHandle = any;

interface LogItem { key: string; name: string; status: 'working' | 'done' | 'error' | 'skip'; msg?: string }

export interface FolderUpgrade {
  /** absolute: багц солигдоход photos нь шинэ хязгаар. additive: photos нь хязгаар дээр нэмэгдэнэ. */
  mode: 'absolute' | 'additive';
  /** Багцад аль хэдийн тооцогдсон зураг (энэ сонголтын өмнөх). */
  used: number;
  /** Одоогийн хязгаар. null = хаалт хараахан байхгүй (идэвхжээгүй үнэгүй цомог). */
  limit: number | null;
  plans: PhotoPlan[];
}

export interface LocalFolderPanelProps {
  albumId: string;
  process: (file: File, onProgress: (p: number) => void) => Promise<string | null>;
  /** Цомогт байгаа файлын нэрс (жижиг үсгээр). Амжилттай оруулалт энд нэмэгдэнэ. */
  knownNamesRef?: MutableRefObject<Set<string>>;
  /** Нэрс ачаалагдсан. Дуусаагүй бол оруулалт хүлээнэ — цомогт байгаа зургийг дахин оруулахгүй. */
  namesReady?: boolean;
  upgrade?: FolderUpgrade | null;
  /** Төлбөр амжилттай болоход нэмэгдэнэ. Зогссон дараалал үргэлжилнэ. */
  resumeSignal?: number;
  onUpgrade?: (info: { plan: PhotoPlan | null; needed: number; folderCount: number }) => void;
}

const storeKey = (albumId: string) => `zm_local_done_${albumId}`;
function loadDone(albumId: string): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(storeKey(albumId)) ?? '[]')); } catch { return new Set(); }
}
function saveDone(albumId: string, s: Set<string>) {
  try { localStorage.setItem(storeKey(albumId), JSON.stringify([...s].slice(-20000))); } catch { /* ignore */ }
}

async function walk(dir: DirHandle, path = '', depth = 0, out: { key: string; handle: any; name: string }[] = []) {
  for await (const [name, h] of dir.entries()) {
    if (name.startsWith('.') || name.startsWith('~')) continue;
    if (h.kind === 'directory') { if (depth < 4) await walk(h, `${path}${name}/`, depth + 1, out); continue; }
    if (IMAGE_EXT.test(name)) out.push({ key: `${path}${name}`, handle: h, name });
  }
  return out;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

function priceLine(plan: PhotoPlan, additive: boolean): string {
  const price = plan.price <= 0 ? 'Үнэгүй' : fmtMNT(plan.price);
  if (additive) return price;
  const days = plan.days ? ` · ${plan.days} хоног` : '';
  return `${price} · ${plan.photos.toLocaleString('en-US')} хүртэл зураг${days}`;
}

export default function LocalFolderPanel({
  albumId, process, knownNamesRef, namesReady = false, upgrade = null, resumeSignal = 0, onUpgrade,
}: LocalFolderPanelProps) {
  const supported = typeof window !== 'undefined' && 'showDirectoryPicker' in window;
  const [dir, setDir] = useState<DirHandle | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState<{ name: string; progress: number } | null>(null);
  const [queued, setQueued] = useState(0);
  const [doneCount, setDoneCount] = useState(0);
  const [log, setLog] = useState<LogItem[]>([]);
  const [fatal, setFatal] = useState('');
  const [lastCheck, setLastCheck] = useState<number | null>(null);
  const [folderCount, setFolderCount] = useState<number | null>(null);
  const [overlap, setOverlap] = useState(0);
  /** Энэ сессэд шинээр орсон зураг — дараагийн хавтсын тооцоонд суурь дээр нэмнэ. */
  const [sessionBase, setSessionBase] = useState(0);
  /** Хавтасны тоо цомгийн нэрстэй тулгагдсан. Ингэхээс өмнө багц санал болгохгүй. */
  const [countedWithNames, setCountedWithNames] = useState(false);
  const [counting, setCounting] = useState(false);

  const processRef = useRef(process); processRef.current = process;
  const onRef = useRef(on); onRef.current = on;
  const tries = useRef<Map<string, number>>(new Map());
  const seen = useRef<Map<string, string>>(new Map()); // key -> "size|mtime" (бичигдэж дууссан эсэх)
  const namesReadyRef = useRef(namesReady); namesReadyRef.current = namesReady;
  const knownRef = useRef(knownNamesRef); knownRef.current = knownNamesRef;
  const initialNames = useRef<Set<string>>(new Set());
  const seeded = useRef(false);
  const resumeSeen = useRef(0);
  const doneCountRef = useRef(0);
  doneCountRef.current = doneCount;

  const pushLog = (item: LogItem) => setLog(prev => [item, ...prev.filter(l => l.key !== item.key)].slice(0, 30));

  // Тооцоог эффект дотор шинэчилж болохгүй — эффект дарааллыг дахин эхлүүлэхгүй.
  const measureRef = useRef<(entries: { name: string }[]) => void>(() => {});
  measureRef.current = (entries) => {
    if (!seeded.current && namesReadyRef.current && knownRef.current) {
      initialNames.current = new Set(knownRef.current.current);
      seeded.current = true;
      const base = doneCountRef.current;
      setSessionBase(prev => (prev === base ? prev : base));
    }
    let nextOverlap = 0;
    if (seeded.current) {
      for (const e of entries) if (initialNames.current.has(e.name.toLowerCase())) nextOverlap++;
    }
    setFolderCount(prev => (prev === entries.length ? prev : entries.length));
    setOverlap(prev => (prev === nextOverlap ? prev : nextOverlap));
    const applied = seeded.current || !knownRef.current;
    setCountedWithNames(prev => (prev === applied ? prev : applied));
  };

  async function pickFolder() {
    setFatal('');
    setCounting(true);
    try {
      const h = await (window as any).showDirectoryPicker({ id: 'zm-camera', mode: 'read' });
      // Шинэ хавтас: цомогт орчихсон нэрсийг суурь болгоно (энэ сессийн оруулалтыг дахин тоолохгүй).
      if (namesReadyRef.current && knownRef.current) {
        initialNames.current = new Set(knownRef.current.current);
        seeded.current = true;
        setSessionBase(doneCountRef.current);
      }
      const entries = await walk(h);
      measureRef.current(entries);
      setDir(h);
      setOn(true);
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') setFatal((e as Error).message);
    } finally {
      setCounting(false);
    }
  }

  useEffect(() => {
    seeded.current = false;
    initialNames.current = new Set();
    setFolderCount(null);
    setOverlap(0);
    setSessionBase(0);
    setCountedWithNames(false);
    setDoneCount(0);
  }, [albumId]);

  // Төлбөр баталгаажмагц зогссон дарааллыг үргэлжлүүлнэ. Орсон файлын тэмдэг localStorage-д үлдэнэ.
  useEffect(() => {
    if (!resumeSignal || resumeSignal === resumeSeen.current) return;
    resumeSeen.current = resumeSignal;
    setFatal('');
    setOn(true);
  }, [resumeSignal]);

  // Дэлгэц унтахаас сэргийлнэ
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    const acquire = () => navigator.wakeLock.request('screen').then(l => { lock = l; }).catch(() => null);
    acquire();
    const onVis = () => { if (document.visibilityState === 'visible') acquire(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { document.removeEventListener('visibilitychange', onVis); lock?.release().catch(() => null); };
  }, [on]);

  useEffect(() => {
    if (!on) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [on]);

  useEffect(() => {
    if (!on || !dir) return;
    let cancelled = false;
    const done = loadDone(albumId);
    (async () => {
      while (!cancelled && onRef.current) {
        try {
          const entries = await walk(dir);
          measureRef.current(entries);
          // Цомгийн нэрс ачаалагдахаас өмнө оруулбал аль хэдийн байгаа зургийг дахин оруулна.
          if (knownRef.current && !namesReadyRef.current) {
            setLastCheck(Date.now());
            await sleep(POLL_MS);
            continue;
          }
          const pending: { key: string; file: File }[] = [];
          let markedAlbum = false;
          for (const e of entries) {
            if ((tries.current.get(e.key) ?? 0) >= MAX_TRIES) continue;
            const file: File = await e.handle.getFile();
            const sig = `${file.size}|${file.lastModified}`;
            const doneKey = `${e.key}|${sig}`;
            const decision = folderFileDecision(file.name, doneKey, done, knownRef.current?.current);
            if (decision === 'done') continue;
            if (decision === 'album') {
              done.add(doneKey);
              markedAlbum = true;
              continue;
            }
            // FTP бичиж дуусаагүй файлыг алгасна: 2 удаа дараалан ижил хэмжээтэй байх ёстой
            const prev = seen.current.get(e.key);
            seen.current.set(e.key, sig);
            if (prev !== sig || file.size === 0) continue;
            pending.push({ key: e.key, file });
          }
          if (markedAlbum) saveDone(albumId, done);
          pending.sort((a, b) => a.file.lastModified - b.file.lastModified);
          setLastCheck(Date.now());
          setQueued(pending.length);

          for (const p of pending) {
            if (cancelled || !onRef.current) break;
            const sig = `${p.file.size}|${p.file.lastModified}`;
            if (p.file.size > MAX_BYTES) {
              tries.current.set(p.key, MAX_TRIES);
              pushLog({ key: p.key, name: p.file.name, status: 'skip', msg: '80 MB-аас том' });
              continue;
            }
            setBusy({ name: p.file.name, progress: 0 });
            pushLog({ key: p.key, name: p.file.name, status: 'working' });
            try {
              const type = /\.png$/i.test(p.file.name) ? 'image/png' : /\.webp$/i.test(p.file.name) ? 'image/webp' : 'image/jpeg';
              const f = new File([p.file], p.file.name, { type, lastModified: p.file.lastModified });
              await processRef.current(f, pr => setBusy({ name: p.file.name, progress: pr }));
              done.add(`${p.key}|${sig}`);
              saveDone(albumId, done);
              tries.current.delete(p.key);
              knownRef.current?.current.add(p.file.name.toLowerCase());
              setDoneCount(n => n + 1);
              setQueued(q => Math.max(0, q - 1));
              pushLog({ key: p.key, name: p.file.name, status: 'done' });
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              pushLog({ key: p.key, name: p.file.name, status: 'error', msg });
              // Хязгаарын алдаа файлын буруу биш — оролдлого тоолохгүй, багц томруулсны дараа дахин оруулна.
              if (isPhotoLimitError(msg)) { setFatal(msg); onRef.current = false; setOn(false); break; }
              tries.current.set(p.key, (tries.current.get(p.key) ?? 0) + 1);
            } finally {
              setBusy(null);
            }
          }
        } catch (err) {
          setFatal(err instanceof Error ? err.message : String(err));
        }
        await sleep(POLL_MS);
      }
    })();
    return () => { cancelled = true; };
  }, [on, dir, albumId]);

  const plansReady = !!upgrade && upgrade.plans.length > 0 && countedWithNames;
  const needed = folderCount == null
    ? 0
    : (plansReady && upgrade ? projectedAlbumPhotos(upgrade.used + sessionBase, folderCount, overlap) : folderCount);
  const suggested = plansReady && upgrade && folderCount != null
    ? smallestFittingPlan(upgrade.plans, needed, upgrade.mode, upgrade.limit ?? 0)
    : null;
  const over = !!(plansReady && upgrade && upgrade.limit != null && folderCount != null && needed > upgrade.limit);
  const offerWhenNoCap = !!(plansReady && upgrade && upgrade.mode === 'absolute' && upgrade.limit == null && suggested && folderCount);
  const showButton = over || offerWhenNoCap;

  if (!supported) {
    return (
      <div className="rounded-2xl p-4 sm:p-5 border bg-white/5 border-white/10 text-sm text-stone-400">
        <p className="text-white font-semibold flex items-center gap-2 mb-1"><FolderOpen className="w-4 h-4 text-amber-400" /> Компьютерийн хавтаснаас шууд</p>
        Энэ горим зөвхөн компьютерийн <b className="text-stone-200">Chrome</b> эсвэл <b className="text-stone-200">Edge</b> дээр ажиллана.
      </div>
    );
  }

  return (
    <div className={`rounded-2xl p-4 sm:p-5 border ${on ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-white/5 border-white/10'}`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <p className="text-white font-semibold flex items-center gap-2 flex-wrap">
            <FolderOpen className="w-4 h-4 text-amber-400" /> Компьютерийн хавтаснаас шууд
            {on && <span className="ml-1 inline-flex items-center gap-1 text-xs text-emerald-300"><span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" /> идэвхтэй</span>}
          </p>
          <p className="text-stone-400 text-sm mt-1">
            Камер FTP-ээр энэ компьютер рүү илгээсэн зураг (FileZilla Server-ийн хавтас) тамга, хэвлэх үнэ, хавтасны
            тохиргоогоор автоматаар цомогт орно. Хуудсыг <b className="text-stone-200">нээлттэй</b> байлгана.
          </p>
          {dir && <p className="text-[11px] text-stone-500 mt-1">Хавтас: {dir.name}</p>}
        </div>
        <div className="flex flex-col gap-2 flex-shrink-0">
          {!dir ? (
            <button type="button" onClick={pickFolder} disabled={counting}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-amber-500 text-stone-950 hover:bg-amber-400 disabled:opacity-60 w-full sm:w-auto">
              {counting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FolderOpen className="w-4 h-4" />}
              {counting ? 'Тоолж байна…' : 'Хавтас сонгох'}
            </button>
          ) : (
            <>
              <button type="button" onClick={() => { if (!on) setFatal(''); setOn(v => !v); }}
                className={`inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold w-full sm:w-auto ${on ? 'bg-white/10 text-white hover:bg-white/20' : 'bg-amber-500 text-stone-950 hover:bg-amber-400'}`}>
                {on ? <><Pause className="w-4 h-4" /> Зогсоох</> : <><Play className="w-4 h-4" /> Эхлүүлэх</>}
              </button>
              {!on && <button type="button" onClick={pickFolder} className="text-xs text-stone-400 hover:text-white text-left">Өөр хавтас</button>}
            </>
          )}
        </div>
      </div>

      {(on || doneCount > 0) && (
        <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-3 text-center">
          <div className="bg-black/20 rounded-xl py-2 px-1"><p className="text-white text-lg font-bold">{doneCount}</p><p className="text-stone-400 text-xs">цомогт орсон</p></div>
          <div className="bg-black/20 rounded-xl py-2 px-1"><p className="text-white text-lg font-bold">{queued}</p><p className="text-stone-400 text-xs">хүлээгдэж буй</p></div>
          <div className="bg-black/20 rounded-xl py-2 px-1"><p className="text-white text-sm sm:text-lg font-bold leading-tight">{lastCheck ? new Date(lastCheck).toLocaleTimeString('mn-MN', { hour: '2-digit', minute: '2-digit', hour12: false }) : '—'}</p><p className="text-stone-400 text-xs">сүүлд шалгасан</p></div>
        </div>
      )}

      {folderCount != null && (
        <FolderPlanHint
          folderCount={folderCount}
          needed={needed}
          over={over}
          showButton={showButton}
          prominent={over}
          loading={!!upgrade && !plansReady}
          limit={upgrade?.limit ?? null}
          additive={upgrade?.mode === 'additive'}
          suggested={suggested}
          plans={upgrade?.plans ?? []}
          onUpgrade={onUpgrade ? () => onUpgrade({ plan: suggested, needed, folderCount }) : undefined}
        />
      )}

      {busy && (
        <div className="mt-3 flex items-center gap-2 text-sm text-stone-200">
          <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
          <span className="truncate">{busy.name}</span>
          <span className="ml-auto text-stone-400">{busy.progress}%</span>
        </div>
      )}

      {fatal && <p className="mt-3 text-sm text-red-300 flex items-start gap-2"><AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" /> {fatal}</p>}

      {log.length > 0 && (
        <ul className="mt-3 max-h-48 overflow-auto space-y-1 text-xs">
          {log.map(l => (
            <li key={l.key} className="flex items-center gap-2 text-stone-300">
              {l.status === 'done' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />}
              {l.status === 'working' && <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400 flex-shrink-0" />}
              {(l.status === 'error' || l.status === 'skip') && <AlertCircle className={`w-3.5 h-3.5 flex-shrink-0 ${l.status === 'error' ? 'text-red-400' : 'text-stone-500'}`} />}
              <span className="truncate">{l.name}</span>
              {l.msg && <span className="text-stone-500 truncate">— {l.msg}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FolderPlanHint({
  folderCount, needed, over, showButton, prominent, loading, limit, additive, suggested, plans, onUpgrade,
}: {
  folderCount: number;
  needed: number;
  over: boolean;
  showButton: boolean;
  prominent: boolean;
  loading: boolean;
  limit: number | null;
  additive: boolean;
  suggested: PhotoPlan | null;
  plans: PhotoPlan[];
  onUpgrade?: () => void;
}) {
  const countText = `Таны хавтаст ${folderCount.toLocaleString('en-US')} зураг байна`;
  const extra = needed > folderCount ? ` Цомогт нийт ${needed.toLocaleString('en-US')} зураг болно.` : '';
  const largest = plans.reduce<PhotoPlan | null>((best, p) => (!best || p.photos > best.photos ? p : best), null);

  let message = `${countText}.`;
  let detail = '';
  if (loading) {
    message = `${countText}. Багц тооцоолж байна…`;
  } else if (over && suggested) {
    message = `${countText} — танд «${suggested.name}» багц тохирно.${extra}`;
    detail = priceLine(suggested, additive);
  } else if (over && !suggested) {
    message = `${countText}.${extra}`;
    detail = largest
      ? `Хамгийн том багц «${largest.name}» · ${priceLine(largest, additive)}. Энэ тоонд хүрэлцэхгүй.`
      : 'Энэ тоонд хүрэх багц алга.';
  } else if (limit != null) {
    message = `${countText} — одоогийн багц (${limit.toLocaleString('en-US')} зураг) хангалттай.`;
  } else if (suggested) {
    message = `${countText} — танд «${suggested.name}» багц тохирно.${extra}`;
    detail = priceLine(suggested, additive);
  }

  return (
    <div className={`mt-4 rounded-xl border p-3 sm:p-4 ${over ? 'bg-amber-500/15 border-amber-500/50' : 'bg-black/20 border-white/10'}`} aria-live="polite">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className={`text-sm font-medium leading-relaxed ${over ? 'text-amber-50' : 'text-stone-200'}`}>{message}</p>
          {detail && <p className={`text-sm mt-1 ${over ? 'text-amber-200 font-semibold' : 'text-stone-400'}`}>{detail}</p>}
        </div>
        {showButton && onUpgrade && (
          <button type="button" onClick={onUpgrade}
            className={prominent
              ? 'inline-flex items-center justify-center gap-2 w-full sm:w-auto flex-shrink-0 px-4 py-2.5 rounded-xl text-sm font-bold bg-amber-500 hover:bg-amber-400 text-stone-950'
              : 'inline-flex items-center justify-center gap-2 w-full sm:w-auto flex-shrink-0 px-4 py-2 rounded-xl text-sm font-semibold border border-white/15 text-white hover:bg-white/10'}>
            <ArrowUpCircle className="w-4 h-4" /> Багц томруулах
          </button>
        )}
      </div>
    </div>
  );
}
