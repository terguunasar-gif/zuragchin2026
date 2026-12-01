import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { buildWizardAlbum, insertAlbum } from '../lib/createAlbum';
import { clearWizard, loadWizard } from '../lib/albumWizard';

/** Бүртгэл/нэвтрэлт/OTP буцахад хадгалсан шидтэнгээр цомог үүсгэнэ. */
export default function WizardDraftResume() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const ran = useRef(false);

  useEffect(() => {
    if (loading || !user || ran.current) return;
    const draft = loadWizard();
    if (!draft.pendingCreate || !draft.role || !draft.name.trim() || !draft.eventDate) return;
    if (sessionStorage.getItem('zm_wizard_lock')) return;
    sessionStorage.setItem('zm_wizard_lock', '1');
    ran.current = true;
    (async () => {
      try {
        const row = buildWizardAlbum(user.id, { ...draft, role: draft.role!, description: '' });
        const photographers: string[] = [];
        if (draft.role === 'photographer') {
          const { data } = await supabase.from('photographer_profiles').select('user_id').eq('user_id', user.id).maybeSingle();
          if (data?.user_id) photographers.push(data.user_id);
        }
        await insertAlbum(row, photographers);
        if (draft.faceSearch) await supabase.rpc('set_face_search', { p_album_id: row.id, p_enabled: true });
        clearWizard();
        sessionStorage.removeItem('zm_wizard_lock');
        navigate(`/album/${row.id}`, { replace: true });
      } catch {
        sessionStorage.removeItem('zm_wizard_lock');
        ran.current = false;
      }
    })();
  }, [user, loading, navigate]);

  return null;
}
