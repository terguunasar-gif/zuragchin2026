import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Camera, LogOut, User, Plus, Image, Clock,
  CheckCircle2, FolderOpen, ChevronRight,
  Users, Shield, LayoutDashboard,
  ShoppingBag, ChevronDown, Settings, Printer,
  Calendar, Eye, Upload, Trash2, QrCode, Link, Copy, Check, Pencil, Sparkles, HandCoins, MonitorPlay, ScanLine, Store, X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase, hasRole } from '../lib/supabase';
import { downloadLabeledQr } from '../lib/labeledQr';
import PhotographerProfileTab from './photographer/PhotographerProfileTab';
import BuyerPurchases, { useBuyerPurchases } from '../components/BuyerPurchases';
import { fetchPublicAlbums, PublicAlbum } from '../lib/listing';
import PublicAlbumCard from '../components/PublicAlbumCard';
import SalesPanel, { useMySales, summarize } from '../components/SalesPanel';
import CreatorEarnings from '../components/CreatorEarnings';
import BrandMark from '../components/BrandMark';
import AlbumLockPanel from '../components/AlbumLockPanel';
import GuestPhotosPanel from '../components/GuestPhotosPanel';
import ExtendAlbumForm from '../components/ExtendAlbumForm';

interface Album {
  id: string;
  name: string;
  title?: string;
  event_date: string;
  status: string;
  created_at: string;
  expires_at?: string | null;
  files_purged_at?: string | null;
  is_free?: boolean;
  free_activated?: boolean;
  photo_limit?: number | null;
  listed_until?: string | null;
}


export default function DashboardPage() {
  const { profile, signOut, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const { albumId: focusAlbumId } = useParams<{ albumId?: string }>();
  // Цомгоос «Нэвтэрч зураг оруулах» дарсан бол нэвтэрсний дараа тэр цомог руу буцаана
  useEffect(() => {
    let next = '';
    try { next = localStorage.getItem('login_next') ?? ''; localStorage.removeItem('login_next'); } catch { /* */ }
    if (next.startsWith('/') && !next.startsWith('//')) navigate(next, { replace: true });
  }, [navigate]);

  const [albums, setAlbums] = useState<Album[]>([]);
  const [qrModal, setQrModal] = useState<{ id: string; name: string; date?: string } | null>(null);
  // Цомгийн хугацаа сунгах цонх
  const [extendModal, setExtendModal] = useState<{ id: string; name: string } | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);

  function copyAlbumLink(albumId: string) {
    const url = `${window.location.origin}/album/${albumId}`;
    navigator.clipboard.writeText(url).then(() => {
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    });
  }
  const [pendingCount, setPendingCount] = useState(0);
  // Үнэгүй цомгийн шинэ угаалгах хүсэлт
  const [printReqCount, setPrintReqCount] = useState<number | null>(null);
  const [printReqByAlbum, setPrintReqByAlbum] = useState<Record<string, number>>({});
  const [offerCount, setOfferCount] = useState<number | null>(null);
  const [walletBalance, setWalletBalance] = useState(0);
  const sales = useMySales();
  const photographerSum = summarize(sales.rows.filter(r => r.is_my_photo));
  const organizerSum = summarize(sales.rows.filter(r => r.is_my_album));
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [activeRole, setActiveRole] = useState<'buyer' | 'photographer' | 'organizer'>('buyer');
  const buyer = useBuyerPurchases(!!profile && activeRole === 'buyer');

  useEffect(() => {
    if (!profile) return;
    // Зохион байгуулагч бол organizer tab, зурагчин бол photographer tab
    if (hasRole(profile, 'organizer')) {
      setActiveRole('organizer');
    } else if (hasRole(profile, 'photographer')) {
      setActiveRole('photographer');
    }
  }, [profile]);

  const isOrganizer    = hasRole(profile, 'organizer');
  const isPhotographer = hasRole(profile, 'photographer');
  const isAdmin        = hasRole(profile, 'admin');
  const isBuyer        = hasRole(profile, 'buyer');

  useEffect(() => {
    if (!profile) return;
    loadWalletBalance();
    // Цомгийн жагсаалт эзэмшигчийн эрхээс хамаарахгүй — зурагчин, худалдан авагч ч өөрийн цомгоо харна.
    loadOwnedAlbums();
    const roles: string[] = profile.role ?? [];
    if (roles.includes('organizer')) loadPendingCount();
    if (roles.includes('organizer') || roles.includes('photographer')) loadPrintRequestCount();
  }, [profile]);

  useEffect(() => {
    if (!focusAlbumId || albums.length === 0) return;
    document.getElementById(`album-card-${focusAlbumId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [focusAlbumId, albums]);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setProfileDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  async function loadOwnedAlbums() {
    const uid = profile!.id;
    // update-93: устгагдсан (нуугдсан) цомгийг харуулахгүй. deleted_at багана байхгүй бол шүүлтгүйгээр.
    let hideDeleted = true;
    const q = async (cols: string) => {
      const base = () => supabase.from('albums').select(cols).eq('owner_id', uid).order('created_at', { ascending: false }).limit(50);
      if (hideDeleted) {
        const r = await base().is('deleted_at', null);
        if (!r.error || !/deleted_at/.test(r.error.message)) return r;
        hideDeleted = false;
      }
      return base();
    };
    let { data, error } = await q('id, name, title, event_date, status, created_at, expires_at, files_purged_at, is_free, free_activated, photo_limit, listed_until');
    if (error) ({ data, error } = await q('id, name, title, event_date, status, created_at, expires_at, files_purged_at, is_free, free_activated, photo_limit'));
    if (error) ({ data, error } = await q('id, name, title, event_date, status, created_at, expires_at, files_purged_at'));
    // Хугацааны багана байхгүй (SQL ажиллуулаагүй) үед хуучин хэлбэрээр
    if (error) ({ data, error } = await q('id, name, title, event_date, status, created_at'));
    if (error) console.error('loadOwnedAlbums:', error);
    setAlbums((data ?? []) as unknown as Album[]);
  }

  async function deleteAlbum(albumId: string) {
    if (!confirm('Энэ цомгийг устгах уу? Бүх зураг устна.')) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/qpay/delete-album`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY },
        body: JSON.stringify({ albumId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Алдаа (${res.status})`);
      setAlbums(prev => prev.filter(a => a.id !== albumId));
      if (data.result === 'hidden') {
        alert('Энэ цомогт төлбөр төлөгдсөн худалдан авалт байгаа тул бүрэн устгаагүй, нуулаа. Худалдан авагчид төлсөн зургаа татаж, угаалгах захиалга хэвлэгдэх боломжтой хэвээр байна.');
      }
    } catch (e) {
      console.error('deleteAlbum error:', e);
      alert('Устгахад алдаа гарлаа: ' + (e instanceof Error ? e.message : String(e)));
    }
  }

  async function loadPrintRequestCount() {
    const { count, error } = await supabase.from('print_requests').select('id', { count: 'exact', head: true }).eq('status', 'new');
    setPrintReqCount(error ? null : (count ?? 0));
    // Цомог бүрийн шинэ угаалгах хүсэлт (үнэгүй цомог) — картан дээр тэмдэг харуулна
    if (!error && count) {
      const { data: reqs } = await supabase.from('print_requests').select('album_id').eq('status', 'new').limit(1000);
      const m: Record<string, number> = {};
      for (const r of (reqs ?? []) as { album_id: string }[]) m[r.album_id] = (m[r.album_id] ?? 0) + 1;
      setPrintReqByAlbum(m);
    } else setPrintReqByAlbum({});
    // Хариулаагүй үнийн санал (update-40-ийн SQL ажиллаагүй бол картыг нуух)
    const offers = await supabase.rpc('my_pending_offer_count');
    setOfferCount(offers.error ? null : Number(offers.data ?? 0));
  }

  async function loadPendingCount() {
    const { data: userData } = await supabase.auth.getUser();
    const uid = userData?.user?.id ?? profile!.id;
    const albumIds = (await supabase.from('albums').select('id').eq('owner_id', uid))
      .data?.map((a: any) => a.id) ?? [];
    if (albumIds.length === 0) return;
    const { count } = await supabase
      .from('album_photographers')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending')
      .in('album_id', albumIds);
    setPendingCount(count ?? 0);
  }

  async function loadWalletBalance() {
    const { data } = await supabase
      .from('wallets')
      .select('pending_balance, settled_balance')
      .eq('user_id', profile!.id)
      .maybeSingle();
    setWalletBalance(Number(data?.pending_balance ?? 0) + Number(data?.settled_balance ?? 0));
  }

  const [publicAlbums, setPublicAlbums] = useState<PublicAlbum[]>([]);

  useEffect(() => { loadPublicAlbums(); }, []);

  async function addPhotographerRole() {
    if (!profile || isPhotographer) return;
    const newRoles = [...(profile.role ?? []), 'photographer'];
    await supabase.from('profiles').update({ role: newRoles }).eq('id', profile.id);
    await refreshProfile();
  }

  async function addOrganizerRole() {
    if (!profile || isOrganizer) return;
    const newRoles = [...(profile.role ?? []), 'organizer'];
    await supabase.from('profiles').update({ role: newRoles }).eq('id', profile.id);
    await refreshProfile();
    setActiveRole('organizer');
  }

  async function loadPublicAlbums() {
    fetchPublicAlbums({ limit: 6 }).then(setPublicAlbums).catch(() => setPublicAlbums([]));
  }




  /** Цомог хаагдах хүртэл үлдсэн хоног (expires_at; байхгүй бол үйл явдлаас 30 хоног) */
  /** «Миний хувь / Хүлээгдэж буй» картыг дарахад борлуулалтын задаргаа руу гүйлгэнэ */
  function scrollToSales() {
    document.getElementById('sales-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  /** Угаалгах захиалгууд руу (шүүлтүүр «Угаалгах», сонгосон цомгоор) */
  function showPrintOrders(albumId?: string) {
    const q = new URLSearchParams({ as: activeRole === 'photographer' ? 'photographer' : 'organizer' });
    if (albumId) q.set('album', albumId);
    navigate(`/dashboard/print-orders?${q}`);
  }

  function albumExpiryDays(album: Album): number {
    const expiry = album.expires_at
      ? new Date(album.expires_at)
      : new Date(new Date(album.event_date || album.created_at).getTime() + 30 * 24 * 60 * 60 * 1000);
    return Math.ceil((expiry.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  }
  const walletStr = walletBalance > 0 ? `₮${walletBalance.toLocaleString()}` : '₮0';

  const statusLabel: Record<string, { label: string; color: string }> = {
    draft:  { label: 'Ноорог',    color: 'bg-stone-500/10 text-stone-400 border-stone-500/20' },
    active: { label: 'Идэвхтэй', color: 'bg-green-500/10 text-green-400 border-green-500/20' },
    closed: { label: 'Хаагдсан', color: 'bg-red-500/10 text-red-400 border-red-500/20' },
  };

  const roleLabels: Record<string, string> = {
    buyer:        'Худалдан авагч',
    photographer: 'Зурагчин',
    organizer:    'Зохион байгуулагч',
    admin:        'Админ',
  };

  return (
    <div className="min-h-screen bg-stone-950">
      <header className="border-b border-white/10 sticky top-0 z-20 bg-stone-950/90 backdrop-blur-sm">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <button onClick={() => navigate('/')} className="flex items-center gap-3 hover:opacity-80 transition-opacity">
            <BrandMark className="w-8 h-8 flex-shrink-0" />
            <div>
              <span className="font-brand text-white font-semibold tracking-tight">Zuragchin</span>
              <span className="font-brand text-amber-400 font-semibold">.mn</span>
            </div>
          </button>

          <div className="flex items-center gap-3">
            {isAdmin && (
              <button onClick={() => navigate('/admin')} className="hidden sm:flex items-center gap-2 text-red-400 hover:text-red-300 bg-red-500/10 border border-red-500/20 px-3 py-1.5 rounded-xl text-sm font-medium">
                <LayoutDashboard className="w-3.5 h-3.5" />Admin
              </button>
            )}
            <div className="relative" ref={dropdownRef}>
              <button onClick={() => setProfileDropdownOpen(o => !o)} className="flex items-center gap-2 text-stone-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl px-3 py-1.5">
                <div className="w-6 h-6 bg-white/10 rounded-full flex items-center justify-center">
                  <User className="w-3.5 h-3.5" />
                </div>
                <span className="hidden sm:block text-sm font-medium max-w-[120px] truncate">{profile?.name || profile?.email}</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${profileDropdownOpen ? 'rotate-180' : ''}`} />
              </button>
              {profileDropdownOpen && (
                <div className="absolute right-0 top-full mt-2 w-56 bg-stone-900 border border-white/10 rounded-2xl shadow-xl overflow-hidden z-30">
                  <div className="px-4 py-3 border-b border-white/10">
                    <p className="text-white text-sm font-medium truncate">{profile?.name}</p>
                    <p className="text-stone-500 text-xs truncate">{profile?.email}</p>
                    <div className="flex flex-wrap gap-1 mt-2">
                      {profile?.role.map(r => (
                        <span key={r} className="text-xs bg-white/10 text-stone-400 px-2 py-0.5 rounded-full">{roleLabels[r] ?? r}</span>
                      ))}
                    </div>
                  </div>
                  <div className="py-1">
                    <button onClick={() => setProfileDropdownOpen(false)} className="w-full flex items-center gap-3 px-4 py-2.5 text-stone-300 hover:text-white hover:bg-white/5 text-sm">
                      <Settings className="w-4 h-4" />Тохиргоо
                    </button>
                    <button onClick={() => { setProfileDropdownOpen(false); signOut(); }} className="w-full flex items-center gap-3 px-4 py-2.5 text-red-400 hover:text-red-300 hover:bg-red-500/5 text-sm">
                      <LogOut className="w-4 h-4" />Гарах
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
        {/* Header */}
        <div className="flex items-start justify-between mb-8 gap-4 flex-wrap">
          <div>
            <h1 className="text-white text-3xl font-bold mb-1.5">
              Тавтай морилно уу, {profile?.name?.split(' ')[0] || ''}
            </h1>
            {/* Role switcher tabs — дараалал тогтмол: Худалдан авагч → Зурагчин → Зохион байгуулагч */}
            {(isPhotographer || isOrganizer) && (
              <div className="flex gap-1 mt-3 bg-white/5 border border-white/10 rounded-xl p-1 w-fit flex-wrap">
                <button onClick={() => setActiveRole('buyer')}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${activeRole === 'buyer' ? 'bg-white/15 text-white' : 'text-stone-400 hover:text-white'}`}>
                  <ShoppingBag className="w-4 h-4" />Худалдан авагч
                </button>
                {isPhotographer && (
                  <button onClick={() => setActiveRole('photographer')}
                    className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${activeRole === 'photographer' ? 'bg-amber-500 text-stone-950' : 'text-stone-400 hover:text-white'}`}>
                    <Camera className="w-4 h-4" />Зурагчин
                  </button>
                )}
                {isOrganizer && (
                  <button onClick={() => setActiveRole('organizer')}
                    className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${activeRole === 'organizer' ? 'bg-amber-500 text-stone-950' : 'text-stone-400 hover:text-white'}`}>
                    <FolderOpen className="w-4 h-4" />Зохион байгуулагч
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="flex gap-3 flex-wrap">
            {!isPhotographer && (
              <button onClick={addPhotographerRole} className="flex items-center gap-2 bg-white/5 hover:bg-white/10 border border-white/10 text-white font-medium px-5 py-2.5 rounded-xl text-sm">
                <Camera className="w-4 h-4" />Зурагчин болох
              </button>
            )}
            {!isOrganizer && (
              <button onClick={addOrganizerRole} className="flex items-center gap-2 bg-white/5 hover:bg-white/10 border border-white/10 text-white font-medium px-5 py-2.5 rounded-xl text-sm">
                <FolderOpen className="w-4 h-4" />Зохион байгуулагч болох
              </button>
            )}
            <button onClick={() => navigate('/studios/mine')} className="flex items-center gap-2 bg-white/5 hover:bg-white/10 border border-white/10 text-white font-medium px-5 py-2.5 rounded-xl text-sm">
              <Store className="w-4 h-4" />Миний студи
            </button>
            <button onClick={() => navigate('/dashboard/albums/create')} className="flex items-center gap-2 bg-amber-500 hover:bg-amber-400 text-stone-950 font-semibold px-5 py-2.5 rounded-xl">
              <Plus className="w-5 h-5" />Шинэ цомог
            </button>
          </div>
        </div>

        {/* Stat cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {activeRole === 'buyer' && (
            <>
              <StatCard icon={<ShoppingBag className="w-5 h-5 text-blue-400" />} label="Татсан зурагнууд" value={buyer.rows.filter(r => r.type === 'download').length} />
              <StatCard icon={<Printer className="w-5 h-5 text-green-400" />} label="Угаалгах зурагнууд" value={buyer.rows.filter(r => r.type === 'print').length} />
            </>
          )}
          {activeRole === 'photographer' && isPhotographer && (
            <>
              <StatCard icon={<FolderOpen className="w-5 h-5 text-amber-400" />} label="Нийт цомог" value={albums.length} onClick={() => document.getElementById('my-albums')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} />
              <StatCard icon={<Image className="w-5 h-5 text-blue-400" />} label="Зарагдсан зураг" value={photographerSum.soldCount} />
              <StatCard icon={<Printer className="w-5 h-5 text-amber-400" />} label="Угаалгах захиалга (хүлээлгэж өгөөгүй)" value={photographerSum.openPrints} onClick={() => showPrintOrders()} />
              <StatCard icon={<CheckCircle2 className="w-5 h-5 text-green-400" />} label="Нийт орлого" value={`₮${photographerSum.myEarnings.toLocaleString()}`} onClick={scrollToSales} />
              <StatCard icon={<Clock className="w-5 h-5 text-amber-400" />} label="Таны татан авах боломжтой дүн" value={walletStr} onClick={() => navigate('/dashboard/wallet')} />
              {printReqCount !== null && (
                <StatCard icon={<Printer className="w-5 h-5 text-amber-400" />} label="Угаалгах хүсэлт (шинэ)" value={printReqCount} onClick={() => navigate('/dashboard/print-requests')} />
              )}
              {offerCount !== null && (
                <StatCard icon={<HandCoins className="w-5 h-5 text-amber-400" />} label="Үнийн санал (хариулаагүй)" value={offerCount} onClick={() => navigate('/dashboard/offers')} />
              )}
            </>
          )}
          {activeRole === 'organizer' && isOrganizer && (
            <>
              <StatCard icon={<FolderOpen className="w-5 h-5 text-amber-400" />} label="Нийт цомог" value={albums.length} />
              <StatCard icon={<Printer className="w-5 h-5 text-amber-400" />} label="Угаалгах захиалга (хүлээлгэж өгөөгүй)" value={organizerSum.openPrints} onClick={() => showPrintOrders()} />
              <StatCard icon={<Users className="w-5 h-5 text-blue-400" />} label="Хүлээгдэж буй хүсэлт" value={pendingCount} onClick={() => navigate('/dashboard/requests')} />
              <StatCard icon={<CheckCircle2 className="w-5 h-5 text-green-400" />} label="Миний хувь" value={`₮${organizerSum.myEarnings.toLocaleString()}`} onClick={scrollToSales} />
              <StatCard icon={<Clock className="w-5 h-5 text-amber-400" />} label="Таны татан авах боломжтой дүн" value={walletStr} onClick={() => navigate('/dashboard/wallet')} />
              {printReqCount !== null && (
                <StatCard icon={<Printer className="w-5 h-5 text-amber-400" />} label="Угаалгах хүсэлт (шинэ)" value={printReqCount} onClick={() => navigate('/dashboard/print-requests')} />
              )}
              {offerCount !== null && (
                <StatCard icon={<HandCoins className="w-5 h-5 text-amber-400" />} label="Үнийн санал (хариулаагүй)" value={offerCount} onClick={() => navigate('/dashboard/offers')} />
              )}
            </>
          )}
          {isAdmin && (
            <StatCard icon={<Shield className="w-5 h-5 text-red-400" />} label="Платформ" value="Admin" onClick={() => navigate('/admin')} />
          )}
        </div>

        {/* Эзэмшигчийн цомгууд — зохион байгуулагч, зурагчин, эсвэл цомогтой дурын эрх */}
        {(activeRole === 'organizer' || activeRole === 'photographer' || albums.length > 0 || !!focusAlbumId) && (
          <div id="my-albums" className="mt-8 space-y-8">
            <CreatorEarnings hideWhenEmpty />
            <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-white font-semibold text-lg">Миний цомгууд</h2>
              <button onClick={() => navigate('/dashboard/albums/create')}
                className="flex items-center gap-2 bg-amber-500 hover:bg-amber-400 text-stone-950 font-semibold px-4 py-2 rounded-xl text-sm">
                <Plus className="w-4 h-4" />Шинэ цомог
              </button>
            </div>

            {albums.length === 0 ? (
              <div className="bg-white/5 border border-white/10 rounded-2xl p-12 text-center">
                <div className="w-14 h-14 bg-amber-500/10 rounded-full flex items-center justify-center mx-auto mb-4">
                  <FolderOpen className="w-7 h-7 text-amber-400" />
                </div>
                <p className="text-white font-medium mb-1">Цомог байхгүй байна</p>
                <p className="text-stone-500 text-sm mb-4">Үүсгэсэн цомог — төлбөр хүлээгдэж буй ч — энд харагдана.</p>
                <button onClick={() => navigate('/dashboard/albums/create')}
                  className="inline-flex items-center gap-2 bg-amber-500 hover:bg-amber-400 text-stone-950 font-semibold px-5 py-2.5 rounded-xl text-sm">
                  <Plus className="w-4 h-4" />Цомог үүсгэх
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {albums.map(album => {
                  const needsPackage = !!album.is_free && !album.free_activated;
                  const st = needsPackage
                    ? { label: 'Багц сонгоно', color: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30' }
                    : (statusLabel[album.status] ?? statusLabel.draft);
                  const displayName = album.title || album.name || '—';
                  return (
                    <div key={album.id}
                      id={`album-card-${album.id}`}
                      className={`bg-white/5 border hover:border-amber-500/30 rounded-2xl p-5 transition-all group cursor-pointer ${focusAlbumId === album.id ? 'border-amber-400 ring-2 ring-amber-400/60' : 'border-white/10'}`}
                      onClick={() => navigate(needsPackage ? `/dashboard/albums/${album.id}/activate` : `/dashboard/albums/${album.id}`)}>
                      <div className="flex items-start justify-between gap-3 mb-3">
                        <div className="w-10 h-10 bg-amber-500/10 rounded-xl flex items-center justify-center flex-shrink-0">
                          <Camera className="w-5 h-5 text-amber-400" />
                        </div>
                        <span className={`text-xs px-2.5 py-1 rounded-full border ${st.color}`}>{st.label}</span>
                      </div>
                      <h3 className="text-white font-semibold mb-1 truncate">{displayName}</h3>
                      <div className="flex items-center gap-1.5 text-stone-500 text-xs">
                        <Calendar className="w-3.5 h-3.5" />
                        {new Date(album.event_date).toLocaleDateString('mn-MN', { year: 'numeric', month: 'short', day: 'numeric' })}
                      </div>
                      {/* Угаалгах захиалга ирсэн бол картан дээрээс шууд харагдана */}
                      {(() => {
                        const orders = sales.rows.filter(r => r.album_id === album.id && r.is_my_album && r.type === 'print');
                        const waiting = orders.filter(r => r.print_status === 'pending').length;
                        const open = orders.filter(r => r.print_status !== 'delivered').length;
                        const reqs = printReqByAlbum[album.id] ?? 0;
                        if (!open && !reqs) return null;
                        return (
                          <div className="flex flex-wrap gap-1.5 mt-2">
                            {open > 0 && (
                              <button onClick={e => { e.stopPropagation(); showPrintOrders(album.id); }}
                                className={`flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border ${waiting ? 'bg-red-500/15 border-red-500/40 text-red-300 animate-pulse' : 'bg-sky-500/10 border-sky-500/30 text-sky-300'}`}>
                                <Printer className="w-3 h-3" />
                                {waiting ? `${waiting} шинэ угаалгах захиалга` : `${open} угаалгах · хүлээлгэж өгөөгүй`}
                              </button>
                            )}
                            {reqs > 0 && (
                              <button onClick={e => { e.stopPropagation(); navigate('/dashboard/print-requests'); }}
                                className="flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border bg-red-500/15 border-red-500/40 text-red-300">
                                <Printer className="w-3 h-3" />{reqs} шинэ угаалгах хүсэлт
                              </button>
                            )}
                          </div>
                        );
                      })()}
                      {/* Үнэгүй хуваалцах цомог: багцын төлөв */}
                      {album.is_free && (
                        album.free_activated ? (
                          <button onClick={e => { e.stopPropagation(); navigate(`/dashboard/albums/${album.id}/activate`); }}
                            className="mt-2 text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded-md">
                            🎁 Үнэгүй хуваалцах · {album.photo_limit} хүртэл зураг
                          </button>
                        ) : (
                          <button onClick={e => { e.stopPropagation(); navigate(`/dashboard/albums/${album.id}/activate`); }}
                            className="mt-2 w-full text-xs font-semibold text-stone-950 bg-emerald-400 hover:bg-emerald-300 px-3 py-2 rounded-lg">
                            🎁 Багц сонгож идэвхжүүлэх
                          </button>
                        )
                      )}
                      {/* Худалдах цомог: нүүр хуудсанд нийтлэх */}
                      {!album.is_free && album.status === 'active' && 'listed_until' in album && (
                        album.listed_until && new Date(album.listed_until).getTime() > Date.now() ? (
                          <button onClick={e => { e.stopPropagation(); navigate(`/dashboard/albums/${album.id}/listing`); }}
                            className="mt-2 text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded-md">
                            📣 Нүүр хуудсанд · {Math.max(1, Math.ceil((new Date(album.listed_until).getTime() - Date.now()) / 86400000))} хоног
                          </button>
                        ) : (
                          <button onClick={e => { e.stopPropagation(); navigate(`/dashboard/albums/${album.id}/listing`); }}
                            className="mt-2 text-[11px] text-stone-300 hover:text-amber-300 bg-white/5 border border-white/10 hover:border-amber-500/30 px-2 py-0.5 rounded-md">
                            📣 Нүүр хуудсанд нийтлэх
                          </button>
                        )
                      )}
                      {/* Expiry countdown */}
                      {(() => {
                        const days = albumExpiryDays(album);
                        if (album.files_purged_at) return (
                          <div className="text-xs mt-1 mb-3 text-stone-500">Зургууд устгагдсан</div>
                        );
                        if (days <= 0) return (
                          <button onClick={e => { e.stopPropagation(); setExtendModal({ id: album.id, name: album.title || album.name }); }}
                            className="flex items-center gap-1.5 text-xs mt-1 mb-3 text-red-400 hover:text-red-300">
                            <Clock className="w-3 h-3 flex-shrink-0" />
                            <span className="font-semibold">Хугацаа дууссан · Сунгах →</span>
                          </button>
                        );
                        return (
                          <div className={`flex items-center gap-1.5 text-xs mt-1 mb-3 ${
                            days <= 3 ? 'text-red-400' : days <= 7 ? 'text-amber-400' : 'text-stone-500'
                          }`}>
                            <Clock className="w-3 h-3 flex-shrink-0" />
                            {days === 1
                              ? <span className="text-red-400 font-semibold">Маргааш хаагдана!</span>
                              : <span>{days} хоног үлдлээ</span>
                            }
                            <button onClick={e => { e.stopPropagation(); setExtendModal({ id: album.id, name: album.title || album.name }); }}
                              className="ml-1 px-2 py-0.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 font-semibold transition-colors">
                              Хугацаа сунгах
                            </button>
                          </div>
                        );
                      })()}
                      <div className="flex gap-2">
                        <button onClick={e => { e.stopPropagation(); navigate(`/dashboard/albums/${album.id}/edit`); }}
                          className="flex items-center justify-center gap-1.5 bg-white/5 hover:bg-white/10 border border-white/10 text-stone-300 text-xs font-medium py-2 px-3 rounded-lg transition-colors">
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={e => { e.stopPropagation(); navigate(`/dashboard/albums/${album.id}/upload`); }}
                          className="flex-1 flex items-center justify-center gap-1.5 bg-white/5 hover:bg-white/10 border border-white/10 text-stone-300 text-xs font-medium py-2 rounded-lg transition-colors">
                          <Upload className="w-3.5 h-3.5" />Зураг нэмэх
                        </button>
                        <button onClick={e => { e.stopPropagation(); navigate(`/dashboard/albums/${album.id}/photos`); }}
                          title="Зураг ба хавтас удирдах"
                          className="flex items-center justify-center gap-1.5 bg-white/5 hover:bg-white/10 border border-white/10 text-stone-300 text-xs font-medium py-2 px-3 rounded-lg transition-colors">
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={e => { e.stopPropagation(); navigate(`/album/${album.id}`); }}
                          className="flex-1 flex items-center justify-center gap-1.5 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/20 text-amber-400 text-xs font-medium py-2 rounded-lg transition-colors">
                          <Eye className="w-3.5 h-3.5" />Харах
                        </button>
                        <button onClick={e => { e.stopPropagation(); navigate(`/dashboard/albums/${album.id}/ai-booth`); }}
                          title="AI бүүт"
                          className="flex items-center justify-center gap-1.5 bg-fuchsia-500/10 hover:bg-fuchsia-500/20 border border-fuchsia-500/20 text-fuchsia-300 text-xs font-medium py-2 px-3 rounded-lg transition-colors">
                          <Sparkles className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={e => { e.stopPropagation(); setQrModal({ id: album.id, name: album.title || album.name || '—', date: album.event_date }); }}
                          className="flex items-center justify-center gap-1.5 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/20 text-blue-400 text-xs font-medium py-2 px-3 rounded-lg transition-colors">
                          <QrCode className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={e => { e.stopPropagation(); deleteAlbum(album.id); }}
                          className="flex items-center justify-center gap-1.5 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 text-xs font-medium py-2 px-3 rounded-lg transition-colors">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            </div>
          </div>
        )}

        {/* ── ORGANIZER: Цомгуудын борлуулалт ── */}
        {activeRole === 'organizer' && isOrganizer && (
          <SalesPanel mode="organizer" sales={sales} />
        )}

        {/* ── PHOTOGRAPHER: Борлуулалт ба угаалгах захиалга ── */}
        {activeRole === 'photographer' && isPhotographer && (
          <SalesPanel mode="photographer" sales={sales} />
        )}

        {/* ── PHOTOGRAPHER: Profile tab ── */}
        {activeRole === 'photographer' && isPhotographer && (
          <div className="mt-8">
            <PhotographerProfileTab />
          </div>
        )}

        {/* ── BUYER: Миний худалдан авалт ── */}
        {activeRole === 'buyer' && <BuyerPurchases rows={buyer.rows} loading={buyer.loading} />}

        {/* ── BUYER: Нийтлэгдсэн цомгууд ── */}
        {activeRole === 'buyer' && publicAlbums.length > 0 && (
          <div className="mt-10">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-white font-semibold text-lg">Зургийн цомгууд</h2>
              <button onClick={() => navigate('/explore')} className="text-amber-400 hover:text-amber-300 text-sm flex items-center gap-1">Бүгдийг харах <ChevronRight className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6">
              {publicAlbums.map(album => <PublicAlbumCard key={album.id} album={album} />)}
            </div>
          </div>
        )}
      </main>

      {/* QR Modal */}
      {extendModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-stone-950/80 backdrop-blur-sm" onClick={() => setExtendModal(null)} />
          <div className="relative bg-stone-900 border border-white/10 rounded-t-2xl sm:rounded-2xl w-full max-w-sm shadow-2xl p-6">
            <button onClick={() => setExtendModal(null)} aria-label="Хаах" className="absolute top-4 right-4 text-stone-400 hover:text-white"><X className="w-5 h-5" /></button>
            <h3 className="text-white font-semibold text-lg pr-8">Цомгийн хугацаа сунгах</h3>
            <p className="text-stone-400 text-sm mb-4 truncate">{extendModal.name}</p>
            <ExtendAlbumForm albumId={extendModal.id} defaultName={profile?.name ?? ''}
              onExtended={() => { setExtendModal(null); loadOwnedAlbums(); }} />
            <p className="text-stone-500 text-[11px] mt-3 text-center">Үлдсэн хоног дээр нэмэгдэнэ.</p>
          </div>
        </div>
      )}

      {qrModal && (
        <div className="fixed inset-0 bg-stone-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          onClick={() => setQrModal(null)}>
          <div className="bg-stone-900 border border-white/10 rounded-2xl max-w-sm w-full p-6 shadow-2xl max-h-[92vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-white font-bold text-lg truncate pr-4">{qrModal.name}</h3>
              <button onClick={() => setQrModal(null)} className="text-stone-500 hover:text-white flex-shrink-0">
                <Trash2 className="w-0 h-0" />
                <span className="text-xl leading-none">×</span>
              </button>
            </div>

            {/* QR Code using Google Charts API */}
            <div className="bg-white rounded-xl p-4 flex items-center justify-center mb-4">
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(`${window.location.origin}/album/${qrModal.id}`)}`}
                alt="QR код"
                className="w-48 h-48"
              />
            </div>

            {/* Link */}
            <div className="bg-white/5 border border-white/10 rounded-xl px-4 py-3 flex items-center gap-3 mb-4">
              <Link className="w-4 h-4 text-stone-500 flex-shrink-0" />
              <span className="text-stone-400 text-xs flex-1 truncate font-mono">
                {window.location.origin}/album/{qrModal.id}
              </span>
              <button
                onClick={() => copyAlbumLink(qrModal.id)}
                className="flex items-center gap-1.5 text-xs font-medium text-amber-400 hover:text-amber-300 flex-shrink-0 transition-colors">
                {linkCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {linkCopied ? 'Хуулагдлаа!' : 'Хуулах'}
              </button>
            </div>

            {/* Download QR */}
            <button type="button"
              onClick={() => downloadLabeledQr(`${window.location.origin}/album/${qrModal.id}`, qrModal.name, undefined, fmtQrDate(qrModal.date))
                .catch(e => alert('QR татаж чадсангүй: ' + (e instanceof Error ? e.message : e)))}
              className="w-full flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-stone-950 font-semibold py-3 rounded-xl text-sm transition-colors">
              <QrCode className="w-4 h-4" />QR код татаж авах
            </button>

            {/* LED / ТВ дэлгэцэнд урсгаж харуулах */}
            <a href={`/album/${qrModal.id}/screen`} target="_blank" rel="noreferrer"
              className="mt-2 w-full flex items-center justify-center gap-2 bg-white/10 hover:bg-white/15 text-white font-semibold py-3 rounded-xl text-sm transition-colors">
              <MonitorPlay className="w-4 h-4 text-amber-400" />Дэлгэцэнд харуулах (LED, ТВ)
            </a>

            {/* Томоор үзүүлэх — зураг бүрийн хажууд сагсны QR */}
            <a href={`/album/${qrModal.id}/kiosk`} target="_blank" rel="noreferrer"
              className="mt-2 w-full flex items-center justify-center gap-2 bg-white/10 hover:bg-white/15 text-white font-semibold py-3 rounded-xl text-sm transition-colors">
              <ScanLine className="w-4 h-4 text-amber-400" />Томоор үзүүлэх (зураг бүрт сагсны QR)
            </a>

            {/* 4 оронтой кодоор түгжих (төлбөртэй) */}
            <AlbumLockPanel albumId={qrModal.id} albumUrl={`${window.location.origin}/album/${qrModal.id}`} />

            {/* Зочдын зураг — хамт олон утасны зургаа үнэгүй хуваалцана (багцтай) */}
            <GuestPhotosPanel albumId={qrModal.id} />
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({ icon, label, value, onClick }: {
  icon: React.ReactNode; label: string; value: string | number; onClick?: () => void;
}) {
  return (
    <button onClick={onClick} className="bg-white/5 hover:bg-white/8 border border-white/10 hover:border-white/20 rounded-2xl p-5 flex items-center gap-3 text-left transition-all group w-full">
      <div className="w-10 h-10 bg-white/5 rounded-xl flex items-center justify-center flex-shrink-0">{icon}</div>
      <div className="flex-1 min-w-0">
        <p className="text-stone-400 text-xs">{label}</p>
        <p className="text-white font-semibold text-lg leading-tight">{value}</p>
      </div>
      <ChevronRight className="w-4 h-4 text-stone-700 group-hover:text-stone-400 flex-shrink-0" />
    </button>
  );
}

/** QR зурган дээрх огноо: 2026.11.14 */
function fmtQrDate(d?: string | null): string | undefined {
  if (!d) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  return m ? `${m[1]}.${m[2]}.${m[3]}` : undefined;
}
