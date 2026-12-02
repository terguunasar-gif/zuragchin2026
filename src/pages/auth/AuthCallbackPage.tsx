import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { oauthErrorMessage, safeNext } from '../../lib/googleAuth';
import { ensureGoogleProfile } from '../../lib/ensureProfile';
import { loadWizard } from '../../lib/albumWizard';
import { useI18n } from '../../lib/i18n';

/** PKCE code-ийг session болгоод `next` руу буцаана. Шидтэний ноорог байвал цомог үүсгэгч өөрөө шилжүүлнэ. */
export default function AuthCallbackPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [error, setError] = useState('');

  useEffect(() => {
    let cancel = false;
    (async () => {
      const params = new URLSearchParams(window.location.search);
      const described = params.get('error_description') || params.get('error');
      if (described) {
        setError(t(oauthErrorMessage(described)));
        return;
      }
      const code = params.get('code');
      if (code) {
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
        if (exchangeError) {
          const { data: { session } } = await supabase.auth.getSession();
          if (!session) {
            if (!cancel) setError(t(oauthErrorMessage(exchangeError.message)));
            return;
          }
        }
      }
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        if (!cancel) setError(t('Google-ээр нэвтэрч чадсангүй. Дахин оролдоно уу.'));
        return;
      }
      await ensureGoogleProfile(session.user);
      if (cancel) return;
      if (loadWizard().pendingCreate) return;
      navigate(safeNext(params.get('next')) ?? '/dashboard', { replace: true });
    })();
    return () => { cancel = true; };
  }, [navigate, t]);

  return (
    <div className="min-h-screen bg-stone-950 flex items-center justify-center p-6">
      {error ? (
        <div className="max-w-md w-full bg-red-500/10 border border-red-500/20 rounded-xl p-5">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
            <p className="text-red-300 text-sm">{error}</p>
          </div>
          <Link to="/auth/login" className="inline-block mt-4 text-amber-400 text-sm hover:text-amber-300">{t('Нэвтрэх')}</Link>
        </div>
      ) : (
        <div className="w-8 h-8 border-2 border-white/20 border-t-amber-400 rounded-full animate-spin" />
      )}
    </div>
  );
}
