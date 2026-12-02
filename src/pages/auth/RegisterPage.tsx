import { useState, FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, Mail, Lock, User, AlertCircle, CheckCircle2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useI18n } from '../../lib/i18n';
import { LanguageSwitcher } from '../../components/LanguagePicker';
import BrandMark from '../../components/BrandMark';
import { AuthOrDivider, GoogleContinueButton } from '../../components/GoogleContinue';
import { startGoogleSignIn } from '../../lib/ensureProfile';

export default function RegisterPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const passwordStrength = getPasswordStrength(password);

  function getPasswordStrength(pw: string): { score: number; label: string; color: string } {
    let score = 0;
    if (pw.length >= 8) score++;
    if (/[A-Z]/.test(pw)) score++;
    if (/[0-9]/.test(pw)) score++;
    if (/[^A-Za-z0-9]/.test(pw)) score++;
    const labels = ['', t('Сул'), t('Дунд'), t('Сайн'), t('Маш сайн')];
    const colors = ['', 'bg-red-500', 'bg-amber-500', 'bg-yellow-400', 'bg-green-500'];
    return { score, label: labels[score] || '', color: colors[score] || '' };
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError(t('Нууц үгнүүд таарахгүй байна'));
      return;
    }
    if (password.length < 8) {
      setError(t('Нууц үг дор хаяж 8 тэмдэгт байх ёстой'));
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { name, roles: JSON.stringify(['buyer']) },
      },
    });
    if (error) {
      setError(error.message);
      setLoading(false);
    } else {
      setSuccess(true);
      setTimeout(() => navigate('/dashboard'), 2000);
    }
  }

  if (success) {
    return (
      <div className="min-h-screen bg-stone-950 flex items-center justify-center p-6">
        <div className="text-center max-w-sm">
          <div className="w-16 h-16 bg-green-500/10 rounded-full flex items-center justify-center mx-auto mb-4">
            <CheckCircle2 className="w-8 h-8 text-green-400" />
          </div>
          <h2 className="text-white text-2xl font-bold mb-2">{t('Бүртгэл амжилттай үүслээ!')}</h2>
          <p className="text-stone-400">{t('Хяналтын самбар руу шилжиж байна...')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-950 flex">
      {/* Left panel */}
      <div className="hidden lg:flex lg:w-1/2 relative overflow-hidden">
        <img
          src="https://images.pexels.com/photos/3379934/pexels-photo-3379934.jpeg"
          alt="Photography event"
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
              {t('Монголын зургийн')}<br />{t('платформд нэгдэнэ үү.')}
            </h2>
            <p className="text-stone-300 text-lg leading-relaxed max-w-sm">
              {t('Шилдэг зурагчидтай холбогдож, дурсамжаа мөнхлөөрэй.')}
            </p>
          </div>
        </div>
      </div>

      {/* Right panel */}
      <div className="w-full lg:w-1/2 flex items-center justify-center p-6 lg:p-12 overflow-y-auto">
        <div className="w-full max-w-md py-8">
          {/* Mobile logo */}
          <a href="/" title="Нүүр хуудас" className="flex items-center gap-3 mb-8 lg:hidden hover:opacity-80 transition-opacity">
            <BrandMark className="w-10 h-10 flex-shrink-0" />
            <div>
              <span className="font-brand text-white font-semibold tracking-tight text-xl">Zuragchin</span>
              <span className="font-brand text-amber-400 font-semibold text-xl">.mn</span>
            </div>
          </a>

          <div className="flex justify-end mb-4"><LanguageSwitcher /></div>
          <h1 className="text-white text-3xl font-bold mb-2">{t('Бүртгэл үүсгэх')}</h1>
          <p className="text-stone-400 mb-8">{t('Zuragchin.mn-д нэгдэнэ үү')}</p>

          {error && (
            <div className="flex items-start gap-3 bg-red-500/10 border border-red-500/20 rounded-xl p-4 mb-6">
              <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
              <p className="text-red-400 text-sm">{error}</p>
            </div>
          )}

          <GoogleContinueButton
            loading={oauthLoading}
            disabled={loading || success}
            onClick={async () => {
              setOauthLoading(true);
              setError('');
              const message = await startGoogleSignIn(next);
              if (message) {
                setError(t(message));
                setOauthLoading(false);
              }
            }}
          />
          <AuthOrDivider />

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="block text-stone-300 text-sm font-medium mb-2">{t('Бүтэн нэр')}</label>
              <div className="relative">
                <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-500" />
                <input
                  type="text"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder={t('Таны бүтэн нэр')}
                  required
                  className="w-full bg-white/5 border border-white/10 focus:border-amber-500/50 focus:ring-2 focus:ring-amber-500/20 text-white placeholder-stone-600 rounded-xl pl-11 pr-4 py-3 outline-none transition-all duration-200"
                />
              </div>
            </div>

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
              <label className="block text-stone-300 text-sm font-medium mb-2">{t('Нууц үг')}</label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-500" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder={t('Хамгийн багадаа 8 тэмдэгт')}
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
              {password && (
                <div className="mt-2">
                  <div className="flex gap-1 mb-1">
                    {[1, 2, 3, 4].map(i => (
                      <div
                        key={i}
                        className={`h-1 flex-1 rounded-full transition-all duration-300 ${
                          i <= passwordStrength.score ? passwordStrength.color : 'bg-white/10'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-xs text-stone-500">{passwordStrength.label}</span>
                </div>
              )}
            </div>

            <div>
              <label className="block text-stone-300 text-sm font-medium mb-2">{t('Нууц үг давтах')}</label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-500" />
                <input
                  type={showConfirm ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                  placeholder={t('Нууц үгээ давтан оруулна уу')}
                  required
                  className={`w-full bg-white/5 border focus:ring-2 text-white placeholder-stone-600 rounded-xl pl-11 pr-12 py-3 outline-none transition-all duration-200 ${
                    confirmPassword && confirmPassword !== password
                      ? 'border-red-500/50 focus:border-red-500/50 focus:ring-red-500/20'
                      : 'border-white/10 focus:border-amber-500/50 focus:ring-amber-500/20'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm(!showConfirm)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-stone-500 hover:text-stone-300 transition-colors"
                >
                  {showConfirm ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-amber-500 hover:bg-amber-400 text-stone-950 font-semibold rounded-xl py-3 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {loading ? (
                <div className="w-5 h-5 border-2 border-stone-950/30 border-t-stone-950 rounded-full animate-spin" />
              ) : t('Бүртгүүлэх')}
            </button>

            <p className="text-stone-600 text-xs text-center leading-relaxed">
              {t('Бүртгэл үүсгэснээр та манай Үйлчилгээний нөхцөл болон Нууцлалын бодлогыг зөвшөөрч байна.')}{' '}
              <Link to="/terms" className="text-amber-400 hover:text-amber-300">{t('Үйлчилгээний нөхцөл')}</Link>
              {' · '}
              <Link to="/privacy" className="text-amber-400 hover:text-amber-300">{t('Нууцлалын бодлого')}</Link>
            </p>
          </form>

          <p className="text-stone-500 text-center mt-6 text-sm">
            {t('Бүртгэлтэй юу?')}{' '}
            <Link to={next ? `/auth/login?next=${encodeURIComponent(next)}` : '/auth/login'} className="text-amber-400 hover:text-amber-300 font-medium transition-colors">
              {t('Нэвтрэх')}
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
