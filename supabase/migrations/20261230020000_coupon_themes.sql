-- Coupon print themes. Super admins manage batches; themes are readable by the print page through the edge function.

CREATE TABLE IF NOT EXISTS public.coupon_themes (
  id text PRIMARY KEY,
  name text NOT NULL,
  colors jsonb NOT NULL DEFAULT '{}'::jsonb,
  background_art text NOT NULL DEFAULT '',
  headline text NOT NULL DEFAULT '',
  subtext text NOT NULL DEFAULT '',
  icon text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.coupon_themes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.coupon_themes FROM anon, authenticated;

DROP POLICY IF EXISTS "Super admins read coupon themes" ON public.coupon_themes;
CREATE POLICY "Super admins read coupon themes"
  ON public.coupon_themes FOR SELECT
  TO authenticated
  USING (public.ai_is_super_admin());
GRANT SELECT ON public.coupon_themes TO authenticated;

ALTER TABLE public.ai_video_coupons
  ADD COLUMN IF NOT EXISTS theme_id text REFERENCES public.coupon_themes(id),
  ADD COLUMN IF NOT EXISTS batch_id uuid;

CREATE INDEX IF NOT EXISTS idx_ai_video_coupons_batch ON public.ai_video_coupons (batch_id);

INSERT INTO public.coupon_themes (id, name, colors, background_art, headline, subtext, icon) VALUES
(
  'ny-2027',
  'Шинэ жил 2027',
  '{"bg":"#0b0b0b","accent":"#f5c451","accent2":"#fb7185","text":"#fff7ed","muted":"#d6d3d1"}'::jsonb,
  'fireworks',
  'Шинэ жилийн бэлэг — 1 үнэгүй AI видео',
  'Камераар QR уншуулаад зурагаа оруулаарай',
  '2027'
),
(
  'tsagaan-sar',
  'Цагаан сар',
  '{"bg":"#10233f","accent":"#7dd3fc","accent2":"#f8fafc","text":"#f8fafc","muted":"#cbd5e1"}'::jsonb,
  'moon',
  'Цагаан сарын бэлэг — 1 үнэгүй AI видео',
  'Камераар QR уншуулаад зурагаа оруулаарай',
  'сар'
)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  colors = EXCLUDED.colors,
  background_art = EXCLUDED.background_art,
  headline = EXCLUDED.headline,
  subtext = EXCLUDED.subtext,
  icon = EXCLUDED.icon;

UPDATE public.ai_video_coupons
SET theme_id = 'ny-2027',
    batch_id = COALESCE(batch_id, '11111111-1111-4111-8111-111111111111'::uuid)
WHERE theme_id IS NULL;

NOTIFY pgrst, 'reload schema';
