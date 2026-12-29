/*
  # Нүүр хуудасны AI видео — цомоггүй, эхлээд төлбөр

  Зочин нэг зураг оруулаад QPay-ээр төлнө. Төлсний дараа л
  fal.ai image-to-video ажиллана. Үнэ: platform_settings.public_ai_video_price
  (анхдагч 3000).

  Хүснэгтэд anon/authenticated шууд бичихгүй. access_key зөвхөн
  album-video Edge Function уншина.
*/

INSERT INTO public.platform_settings (key, value) VALUES
  ('public_ai_video_enabled', 'true'::jsonb),
  ('public_ai_video_price', '3000'::jsonb)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.public_ai_video_orders (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_slug    text NOT NULL DEFAULT 'ny-2027',
  template_title   text NOT NULL DEFAULT 'Шинэ он 2027',
  buyer_id         uuid REFERENCES public.users(id) ON DELETE SET NULL,
  access_key       text NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''),
  status           text NOT NULL DEFAULT 'pending_payment'
    CHECK (status IN ('pending_payment', 'paid', 'processing', 'done', 'failed', 'expired')),
  amount_mnt       integer NOT NULL DEFAULT 3000 CHECK (amount_mnt >= 0),
  qpay_invoice_id  text NOT NULL DEFAULT '',
  qpay_payment_id  text NOT NULL DEFAULT '',
  qpay_qr_image    text NOT NULL DEFAULT '',
  qpay_qr_text     text NOT NULL DEFAULT '',
  qpay_urls        jsonb NOT NULL DEFAULT '[]'::jsonb,
  paid_at          timestamptz,
  input_path       text NOT NULL DEFAULT '',
  video_path       text NOT NULL DEFAULT '',
  video_op         text NOT NULL DEFAULT '',
  attempts         integer NOT NULL DEFAULT 0 CHECK (attempts >= 0 AND attempts <= 6),
  error            text NOT NULL DEFAULT '',
  client_ip        text NOT NULL DEFAULT '',
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  expires_at       timestamptz NOT NULL DEFAULT (now() + interval '2 days')
);

CREATE INDEX IF NOT EXISTS idx_public_ai_video_orders_invoice
  ON public.public_ai_video_orders (qpay_invoice_id)
  WHERE qpay_invoice_id <> '';

CREATE INDEX IF NOT EXISTS idx_public_ai_video_orders_ip_created
  ON public.public_ai_video_orders (client_ip, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_public_ai_video_orders_status
  ON public.public_ai_video_orders (status, updated_at DESC);

ALTER TABLE public.public_ai_video_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins view public AI video orders" ON public.public_ai_video_orders;
CREATE POLICY "Admins view public AI video orders"
  ON public.public_ai_video_orders FOR SELECT
  TO authenticated
  USING (public.ai_is_admin());

REVOKE ALL ON public.public_ai_video_orders FROM anon, authenticated;
GRANT SELECT ON public.public_ai_video_orders TO authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'public-ai-videos', 'public-ai-videos', false, 83886080,
  ARRAY['video/mp4', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
  SET public = false,
      file_size_limit = 83886080,
      allowed_mime_types = ARRAY['video/mp4', 'image/jpeg', 'image/png', 'image/webp'];

NOTIFY pgrst, 'reload schema';
