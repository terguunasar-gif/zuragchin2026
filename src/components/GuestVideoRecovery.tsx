import { useState } from 'react';
import { recoveryAuth } from '../lib/supabase';
import { publicAiVideoApi, rememberPublicVideo } from '../lib/publicAiVideo';

export default function GuestVideoRecovery({ onRecovered }: { onRecovered: () => void }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function sendCode() {
    setBusy(true);
    setMessage('');
    try {
      await publicAiVideoApi.recoverRequest(email);
      setSent(true);
      setMessage('Хэрэв энэ имэйлд видео хадгалсан бол код илгээлээ.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Имэйл илгээж чадсангүй');
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    setBusy(true);
    setMessage('');
    try {
      const auth = recoveryAuth();
      const { data, error } = await auth.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: 'email' });
      if (error || !data.session?.access_token) throw new Error('Код буруу эсвэл хугацаа дууссан.');
      const recovered = await publicAiVideoApi.recoverVideos(data.session.access_token);
      for (const order of recovered.orders ?? []) rememberPublicVideo(order.orderId, order.key);
      setMessage(recovered.orders?.length ? 'Видеонууд энэ төхөөрөмжид сэргээгдлээ.' : 'Энэ имэйлд хадгалсан видео олдсонгүй.');
      onRecovered();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Сэргээж чадсангүй');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-2">
      <p className="text-white text-sm font-semibold">Имэйлээр видео сэргээх</p>
      <p className="text-stone-500 text-xs">Өөр утас эсвэл браузер руу шилжсэн бол хадгалсан имэйлээрээ кодоо авна уу.</p>
      <input value={email} onChange={e => setEmail(e.target.value)} type="email" placeholder="Имэйл" className="w-full bg-stone-900 border border-white/10 rounded-xl px-3 py-2 text-sm" />
      {sent && (
        <input value={code} onChange={e => setCode(e.target.value)} inputMode="numeric" placeholder="Имэйлээр ирсэн код" className="w-full bg-stone-900 border border-white/10 rounded-xl px-3 py-2 text-sm" />
      )}
      <button type="button" disabled={busy} onClick={() => { void (sent ? verify() : sendCode()); }} className="w-full bg-white/10 rounded-xl py-2 text-sm font-semibold disabled:opacity-60">
        {sent ? 'Код шалгах' : 'Код авах'}
      </button>
      {message && <p className="text-stone-400 text-xs">{message}</p>}
    </div>
  );
}
