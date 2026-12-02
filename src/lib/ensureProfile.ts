import type { User } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { googleDisplayName, googleRedirectTo, oauthErrorMessage, shouldFillProfileName } from './googleAuth';

export async function startGoogleSignIn(next: string | null): Promise<string | null> {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: googleRedirectTo(window.location.origin, next) },
  });
  if (!error) return null;
  return oauthErrorMessage(error.message);
}

/**
 * Google-ээр орсон хэрэглэгчид профайл мөр, бүтэн нэр байгаа эсэхийг шалгана.
 * Триггер `public.users` руу бичдэг; апп `profiles`-оос уншдаг тул хоёуланг нь үздэг.
 */
const ensured = new Map<string, Promise<void>>();

export function ensureGoogleProfile(user: User | null | undefined): Promise<void> {
  if (!user) return Promise.resolve();
  const existing = ensured.get(user.id);
  if (existing) return existing;
  const pending = fillGoogleProfile(user);
  ensured.set(user.id, pending);
  return pending;
}

async function fillGoogleProfile(user: User): Promise<void> {
  const wanted = googleDisplayName(user.user_metadata);
  const email = user.email ?? '';
  for (const table of ['profiles', 'users'] as const) {
    const { data, error } = await supabase.from(table).select('name').eq('id', user.id).maybeSingle();
    if (error || (!data && !wanted)) continue;
    if (!data) {
      const base = { id: user.id, email, name: wanted || email.split('@')[0] || '' };
      const inserted = await supabase.from(table).insert({ ...base, role: ['buyer'] });
      if (inserted.error) await supabase.from(table).insert({ ...base, role: 'buyer' });
      continue;
    }
    const name = (data as { name?: string }).name;
    if (wanted && shouldFillProfileName(name, email)) {
      await supabase.from(table).update({ name: wanted }).eq('id', user.id);
    }
  }
}
