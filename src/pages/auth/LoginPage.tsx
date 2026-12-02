import { useState, FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, Mail, Lock, AlertCircle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { safeNext } from '../../lib/googleAuth';
import { useI18n } from '../../lib/i18n';
import { LanguageSwitcher } from '../../components/LanguagePicker';
import BrandMark from '../../components/BrandMark';
import { AuthOrDivider, GoogleContinueButton } from '../../components/GoogleContinue';
import { startGoogleSignIn } from '../../lib/ensureProfile';

export default function LoginPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<'google' | null>(null);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setError(error.message);
      setLoading(false);
    } else {
      navigate(safeNext(next) ?? '/dashboard');
    }
  }

  async function handleOAuth() {
    setOauthLoading('google');
    setError('');
    const message = await startGoogleSignIn(next);
    if (message) {
      setError(t(message));
      setOauthLoading(null);
    }
  }

  return (
    <div className="min-h-screen bg-stone-950 flex">
      {/* Left panel - branding */}
      <div className="hidden lg:flex lg:w-1/2 relative overflow-hidden">
        <img
          src="https://images.pexels.com/photos/1024993/pexels-photo-1024993.jpeg"
          alt="Event photography"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-br from-stone-950/80 via-stone-950/40 to-transparent" />
        <div className="relative z-10 flex flex-col justify-between p-12 w-full">
          <a href="/" title="Нүүр хуудас" className="flex items-center gap-3 hover:opacity-80 transition-opacity">
            <BrandMark className="w-10 h-10 flex-shrink-0" />
            <div>
              <span className="font-brand text-white font-semibold tracking-tight text-xl">Zuragchin</span>
              <span className="font-brand text-amber-400 font-semibold text-xl">.mn</span>
            </div>
          </a>
          <div>
            <h2 className="text-white text-4xl font-bold leading-tight mb-4">
              {t('Таны үйл ажиллагаа,')}<br />{t('гоёор дүрслэгдсэн.')}
            </h2>
            <p className="text-stone-300 text-lg leading-relaxed max-w-sm">
              {t('Зурагчид, зохион байгуулагчид болон дурсамжийг холбодог платформ.')}
            </p>
          </div>
        </div>
      </div>

      {/* Right panel - form */}
      <div className="w-full lg:w-1/2 flex items-center justify-center p-6 lg:p-12">
        <div className="w-full max-w-md">
          {/* Mobile logo */}
          <a href="/" title="Нүүр хуудас" className="flex items-center gap-3 mb-8 lg:hidden hover:opacity-80 transition-opacity">
            <BrandMark className="w-10 h-10 flex-shrink-0" />
            <div>
              <span className="font-brand text-white font-semibold tracking-tight text-xl">Zuragchin</span>
              <span className="font-brand text-amber-400 font-semibold text-xl">.mn</span>
            </div>
          </a>

          <div className="flex justify-end mb-4"><LanguageSwitcher /></div>
          <h1 className="text-white text-3xl font-bold mb-2">{t('Тавтай морилно уу')}</h1>
          <p className="text-stone-400 mb-8">{t('Өөрийн бүртгэлд нэвтрэрнэ үү')}</p>

          {error && (
            <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/20 rounded-xl p-4 mb-6">
              <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
              <p className="text-red-400 text-sm">{error}</p>
            </div>
          )}

          <GoogleContinueButton loading={oauthLoading === 'google'} disabled={loading} onClick={handleOAuth} />
          <AuthOrDivider />

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="block text-stone-300 text-sm font-medium mb-2">{t('Имэйл хаяг')}</label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-500" />
                <input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  className="w-full bg-white/5 border border-white/10 focus:border-amber-500/50 focus:ring-2 focus:ring-amber-500/20 text-white placeholder-stone-600 rounded-xl pl-11 pr-4 py-3 outline-none transition-all duration-200"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-stone-300 text-sm font-medium">{t('Нууц үг')}</label>
                <Link to="/auth/forgot-password" className="text-amber-400 hover:text-amber-300 text-sm transition-colors">
                  {t('Нууц үг мартсан?')}
                </Link>
              </div>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-500" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  className="w-full bg-white/5 border border-white/10 focus:border-amber-500/50 focus:ring-2 focus:ring-amber-500/20 text-white placeholder-stone-600 rounded-xl pl-11 pr-12 py-3 outline-none transition-all duration-200"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-stone-500 hover:text-stone-300 transition-colors"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setRememberMe(!rememberMe)}
                className={`w-5 h-5 rounded flex items-center justify-center border transition-all duration-200 flex-shrink-0 ${
                  rememberMe
                    ? 'bg-amber-500 border-amber-500'
                    : 'bg-white/5 border-white/20 hover:border-white/40'
                }`}
              >
                {rememberMe && (
                  <svg className="w-3 h-3 text-stone-950" fill="none" viewBox="0 0 12 12">
                    <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                )}
              </button>
              <span className="text-stone-400 text-sm">{t('Намайг 30 хоног сана')}</span>
            </div>

            <button
              type="submit"
              disabled={loading || !!oauthLoading}
              className="w-full bg-amber-500 hover:bg-amber-400 text-stone-950 font-semibold rounded-xl py-3 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {loading ? (
                <div className="w-5 h-5 border-2 border-stone-950/30 border-t-stone-950 rounded-full animate-spin" />
              ) : t('Нэвтрэх')}
            </button>
          </form>

          <p className="text-stone-500 text-center mt-6 text-sm">
            {t('Бүртгэл байхгүй юу?')}{' '}
            <Link to={next ? `/auth/register?next=${encodeURIComponent(next)}` : '/auth/register'} className="text-amber-400 hover:text-amber-300 font-medium transition-colors">
              {t('Бүртгүүлэх')}
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
