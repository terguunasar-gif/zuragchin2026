import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

function codeFromScan(raw: string): string {
  const text = raw.trim();
  try {
    const url = new URL(text);
    const coupon = url.searchParams.get('coupon');
    if (coupon) return coupon.trim().toUpperCase();
    const gift = url.pathname.match(/\/gift\/([A-Za-z0-9]{6,12})\/?$/);
    if (gift) return gift[1].toUpperCase();
  } catch { /* plain code */ }
  return text.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export default function CouponScanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let stop = false;
    let stream: MediaStream | null = null;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        const Detector = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
        const detector = Detector ? new Detector({ formats: ['qr_code'] }) : null;
        const tick = async () => {
          if (stop || !videoRef.current) return;
          const v = videoRef.current;
          if (v.readyState >= 2) {
            try {
              if (detector) {
                const hits = await detector.detect(v);
                if (hits[0]?.rawValue) { onCode(codeFromScan(hits[0].rawValue)); return; }
              } else if (ctx) {
                canvas.width = v.videoWidth;
                canvas.height = v.videoHeight;
                ctx.drawImage(v, 0, 0);
                const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const hit = jsQR(img.data, img.width, img.height);
                if (hit?.data) { onCode(codeFromScan(hit.data)); return; }
              }
            } catch { /* keep scanning */ }
          }
          requestAnimationFrame(() => { void tick(); });
        };
        void tick();
      } catch {
        setError('Камер нээгдсэнгүй. Кодоо гараар бичнэ үү.');
      }
    }
    void start();
    return () => {
      stop = true;
      stream?.getTracks().forEach(t => t.stop());
    };
  }, [onCode]);

  return (
    <div className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-4">
      <video ref={videoRef} playsInline muted className="w-full max-w-sm rounded-2xl bg-black" />
      {error && <p className="text-amber-200 text-sm mt-3">{error}</p>}
      <button type="button" onClick={onClose} className="mt-4 text-white underline">Хаах</button>
    </div>
  );
}
