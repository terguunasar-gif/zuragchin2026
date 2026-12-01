import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, Clapperboard, Loader2, Sparkles } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { buildWizardAlbum, insertAlbum } from '../lib/createAlbum';
import {
  AlbumWizardDraft, WizardPurpose, WizardRole, applyPurpose, clearWizard, loadWizard, saveWizard, wizardCreationCost, wizardFeatures,
} from '../lib/albumWizard';
import { formatPrintDay, defaultPrintDeadlineIso } from '../lib/printDeadline';

const ROLES: { id: WizardRole; label: string; hint: string }[] = [
  { id: 'photographer', label: 'Зурагчин', hint: 'Өөрийн зургаа оруулж, орлогоо зурагчинтай хуваана.' },
  { id: 'organizer', label: 'Зохион байгуулагч', hint: 'Арга хэмжээгээ зохион байгуулж, борлуулалтын ихэнхийг авна.' },
];
const PURPOSES: { id: WizardPurpose; label: string }[] = [
  { id: 'community', label: 'Хамт олны баяр' },
  { id: 'family', label: 'Гэр бүлийн баяр' },
  { id: 'sell', label: 'Гэрэл зураг борлуулах' },
];

export default function AlbumWizardPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [draft, setDraft] = useState<AlbumWizardDraft>(() => loadWizard());
  const [openDays, setOpenDays] = useState(30);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [openCard, setOpenCard] = useState<'booth' | 'video' | null>(null);

  useEffect(() => { saveWizard(draft); }, [draft]);
  useEffect(() => {
    supabase.from('platform_settings').select('value').eq('key', 'album_open_days').maybeSingle()
      .then(({ data }) => { const n = Number(data?.value); if (n > 0) setOpenDays(n); });
  }, []);

  function patch(p: Partial<AlbumWizardDraft>) { setDraft(d => ({ ...d, ...p })); }

  async function createNow() {
    if (!user) { patch({ pendingCreate: true, step: 4 }); navigate('/auth/register'); return; }
    if (!draft.name.trim() || !draft.eventDate || !draft.role) { setErr('Нэр, огноо дутуу байна'); return; }
    setBusy(true); setErr('');
    try {
      const row = buildWizardAlbum(user.id, { ...draft, role: draft.role!, description: '' });
      const photographers: string[] = [];
      if (draft.role === 'photographer') {
        const { data } = await supabase.from('photographer_profiles').select('user_id').eq('user_id', user.id).maybeSingle();
        if (data?.user_id) photographers.push(data.user_id);
      }
      await insertAlbum(row, photographers);
      if (draft.faceSearch) {
        await supabase.rpc('set_face_search', { p_album_id: row.id, p_enabled: true });
      }
      clearWizard();
      navigate(`/album/${row.id}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Цомог үүсгэж чадсангүй');
      setBusy(false);
    }
  }

  const features = wizardFeatures(draft);
  const until = draft.print ? formatPrintDay(defaultPrintDeadlineIso(draft.eventDate)) : '';

  return (
    <div className="min-h-screen bg-stone-950 text-white">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-stone-950/95">
        <div className="max-w-lg mx-auto px-4 h-14 flex items-center gap-3">
          <button type="button" onClick={() => draft.step > 1 ? patch({ step: (draft.step - 1) as 1 | 2 | 3 }) : navigate('/')}
            className="p-2 -ml-2 text-stone-300" aria-label="Буцах"><ChevronLeft className="w-5 h-5" /></button>
          <p className="font-bold">Цомог үүсгэх</p>
          <span className="ml-auto text-xs text-stone-500">{draft.step} / 4</span>
        </div>
      </header>
      <main className="max-w-lg mx-auto px-4 py-6 space-y-4 pb-28">
        {draft.step === 1 && (
          <>
            <h1 className="text-xl font-bold">Та шинэ цомог үүсгэх гэж байна. Та зурагчин уу, зохион байгуулагч уу?</h1>
            {ROLES.map(r => (
              <button key={r.id} type="button" onClick={() => patch({ role: r.id, step: 2 })}
                className="w-full text-left rounded-2xl border border-white/10 bg-white/5 px-4 py-4 hover:border-amber-400">
                <p className="font-bold">{r.label}</p>
                <p className="text-sm text-stone-400 mt-1">{r.hint}</p>
              </button>
            ))}
          </>
        )}
        {draft.step === 2 && (
          <>
            <h1 className="text-xl font-bold">Та юунд зориулж цомог үүсгэж байна вэ?</h1>
            {PURPOSES.map(p => (
              <button key={p.id} type="button" onClick={() => setDraft(d => ({ ...applyPurpose(d, p.id), step: 3 }))}
                className="w-full text-left rounded-2xl border border-white/10 bg-white/5 px-4 py-4 font-bold hover:border-amber-400">
                {p.label}
              </button>
            ))}
          </>
        )}
        {draft.step === 3 && (
          <>
            <h1 className="text-xl font-bold">Таны цомог бэлэн боллоо</h1>
            <label className="block text-sm text-stone-400">Цомгийн нэр
              <input value={draft.name} onChange={e => patch({ name: e.target.value })}
                className="mt-1 w-full bg-white/5 border border-white/10 rounded-xl px-3 py-3 text-white" />
            </label>
            <label className="block text-sm text-stone-400">Арга хэмжээний огноо
              <input type="date" value={draft.eventDate} onChange={e => patch({ eventDate: e.target.value })}
                className="mt-1 w-full bg-stone-900 border border-white/10 rounded-xl px-3 py-3 text-white [color-scheme:dark]" />
            </label>
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm space-y-1">
              <p>Хугацаа: цомог арга хэмжээнээс хойш <b>{openDays} хоног</b> нээлттэй (хамгийн багадаа 7 хоног).</p>
              <p>Үүсгэх үнэ: <b>үнэгүй</b>.</p>
              <p>Зураг татах үнэ: <b>{draft.isFree ? 'үнэгүй' : `₮${draft.downloadPrice.toLocaleString('mn-MN')}`}</b>.</p>
              {draft.print && <p>Угаалгах: <b>{until} хүртэл</b>, 10×15 см ₮{draft.printPrice.toLocaleString('mn-MN')}.</p>}
            </div>
            <ul className="space-y-2">
              {features.map(f => (
                <li key={f.title} className="rounded-xl bg-white/5 border border-white/10 px-3 py-2">
                  <p className="font-semibold text-sm">{f.title}</p>
                  <p className="text-xs text-stone-400">{f.detail}</p>
                </li>
              ))}
            </ul>
            <div>
              <p className="font-semibold mb-2">Өөр юу нэмэх вэ?</p>
              <div className="space-y-2 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" checked={draft.print} onChange={e => patch({ print: e.target.checked })} /> Угаалгах (принт)</label>
                {draft.print && (
                  <label className="block text-stone-400">10×15 үнэ
                    <input type="number" min={1} value={draft.printPrice} onChange={e => patch({ printPrice: Number(e.target.value) || 0 })}
                      className="mt-1 w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white" />
                  </label>
                )}
                <label className="flex items-center gap-2"><input type="checkbox" checked={!draft.isFree} onChange={e => patch({ isFree: !e.target.checked })} /> Зургийг үнээр татах</label>
                {!draft.isFree && (
                  <label className="block text-stone-400">Татах үнэ
                    <input type="number" min={1} value={draft.downloadPrice} onChange={e => patch({ downloadPrice: Number(e.target.value) || 0 })}
                      className="mt-1 w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white" />
                  </label>
                )}
                <label className="flex items-center gap-2"><input type="checkbox" checked={draft.faceSearch} onChange={e => patch({ faceSearch: e.target.checked })} /> Царайгаар хайх</label>
                <p className="text-xs text-stone-500">4 оронтой нууц код цомог үүссэний дараа самбараас асна. Тэр үйлчилгээ тусдаа төлбөртэй тул энд үнэгүй асахгүй.</p>
              </div>
            </div>
            <div>
              <p className="font-semibold mb-2">Сонирхох боломжтой</p>
              <div className="grid gap-2">
                <button type="button" onClick={() => setOpenCard(c => c === 'booth' ? null : 'booth')}
                  className="text-left rounded-2xl border border-white/10 bg-white/5 p-3">
                  <p className="font-bold flex items-center gap-2"><Sparkles className="w-4 h-4 text-amber-300" /> AI booth</p>
                  {openCard === 'booth' && <p className="text-sm text-stone-300 mt-2">Хурим, шинэ жил, байгууллагын арга хэмжээндээ AI бүүтийн загвар захиална. Зочид QR уншуулаад зургаа утсандаа авна. Цомгийн «AI бүүт» тохиргооноос асаана.</p>}
                </button>
                <button type="button" onClick={() => setOpenCard(c => c === 'video' ? null : 'video')}
                  className="text-left rounded-2xl border border-white/10 bg-white/5 p-3">
                  <p className="font-bold flex items-center gap-2"><Clapperboard className="w-4 h-4 text-fuchsia-300" /> Зургаа хөдөлгөөнт видео болгох</p>
                  {openCard === 'video' && <p className="text-sm text-stone-300 mt-2">Цомгийн зурган доорх «Видео үүсгэх»-ээр загвар сонгоход AI богино видео бүтээнэ. Видео цомгийн AI видео хавтсанд орж, LED дэлгэцэнд гарна. Зураг бүрт тусдаа үнэтэй.</p>}
                </button>
              </div>
            </div>
            <button type="button" disabled={!draft.name.trim()} onClick={() => patch({ step: 4 })}
              className="w-full bg-amber-500 disabled:opacity-40 text-stone-950 font-bold rounded-xl py-3.5">Үргэлжлүүлэх</button>
          </>
        )}
        {draft.step === 4 && (
          <>
            <h1 className="text-xl font-bold">{user ? 'Цомгоо хадгалах уу?' : 'Цомог бэлэн боллоо, хадгалахын тулд бүртгүүлнэ үү'}</h1>
            <p className="text-sm text-stone-400">«{draft.name}». Үүсгэх үнэ үнэгүй ({wizardCreationCost()}₮). Сонголт таны бүртгэл хүртэл энэ төхөөрөмж дээр хадгалагдана.</p>
            {err && <p className="text-red-300 text-sm">{err}</p>}
            {user ? (
              <button type="button" disabled={busy} onClick={createNow}
                className="w-full bg-amber-500 disabled:opacity-50 text-stone-950 font-bold rounded-xl py-3.5 flex items-center justify-center gap-2">
                {busy && <Loader2 className="w-4 h-4 animate-spin" />} Цомгоо нээх
              </button>
            ) : (
              <div className="space-y-2">
                <button type="button" onClick={() => { patch({ pendingCreate: true }); navigate('/auth/register'); }}
                  className="w-full bg-amber-500 text-stone-950 font-bold rounded-xl py-3.5">Бүртгүүлэх</button>
                <button type="button" onClick={() => { patch({ pendingCreate: true }); navigate('/auth/login'); }}
                  className="w-full bg-white/10 font-semibold rounded-xl py-3.5">Нэвтрэх</button>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
