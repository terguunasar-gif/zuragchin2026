export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || 'https://srmnkrhaqpghukmygymz.supabase.co';
  const key = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';
  if (!url || !key) {
    res.status(500).json({ error: 'missing supabase env' });
    return;
  }
  const upstream = await fetch(`${url}/functions/v1/album-video/public/advance-jobs`, {
    signal: AbortSignal.timeout(55000),
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, apikey: key, 'Content-Type': 'application/json' },
    body: '{}',
  });
  const body = await upstream.json().catch(() => ({}));
  res.status(upstream.ok ? 200 : 502).json(body);
}
