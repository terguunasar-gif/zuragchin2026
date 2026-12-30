/*
  Gift coupons for public AI videos.
  Redemption runs only in the service-role edge function.
  Direct reads are limited by RLS to the super_admin role.
*/

ALTER TABLE public.ai_video_templates
  ADD COLUMN IF NOT EXISTS coupon_enabled boolean NOT NULL DEFAULT false;

ALTER TABLE public.public_ai_video_orders
  ADD COLUMN IF NOT EXISTS payment_method text NOT NULL DEFAULT 'qpay',
  ADD COLUMN IF NOT EXISTS coupon_code text NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS public.ai_video_coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  label text NOT NULL DEFAULT '',
  template_id uuid REFERENCES public.ai_video_templates(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'redeemed', 'disabled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  redeemed_at timestamptz,
  redeemed_order_id uuid REFERENCES public.public_ai_video_orders(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_video_coupons_label ON public.ai_video_coupons (label, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_video_coupon_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_ip text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_video_coupon_attempts_ip
  ON public.ai_video_coupon_attempts (client_ip, created_at DESC);

ALTER TABLE public.ai_video_coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_video_coupon_attempts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.ai_video_coupons FROM anon, authenticated;
REVOKE ALL ON public.ai_video_coupon_attempts FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.ai_is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_catalog'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = auth.uid() AND 'super_admin' = ANY(u.role)
  );
$$;

REVOKE ALL ON FUNCTION public.ai_is_super_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ai_is_super_admin() TO authenticated;

-- Super admins may read coupons directly; everyone else is denied by RLS.
DROP POLICY IF EXISTS "Super admins read coupons" ON public.ai_video_coupons;
CREATE POLICY "Super admins read coupons"
  ON public.ai_video_coupons FOR SELECT
  TO authenticated
  USING (public.ai_is_super_admin());

GRANT SELECT ON public.ai_video_coupons TO authenticated;

CREATE OR REPLACE FUNCTION public.guard_super_admin_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_catalog'
AS $$
DECLARE
  old_has boolean := TG_OP = 'UPDATE' AND 'super_admin' = ANY(COALESCE(OLD.role, ARRAY[]::text[]));
  new_has boolean := 'super_admin' = ANY(COALESCE(NEW.role, ARRAY[]::text[]));
BEGIN
  -- Migrations and the service role have no user id.
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF old_has IS DISTINCT FROM new_has AND NOT public.ai_is_super_admin() THEN
    RAISE EXCEPTION 'super_admin role can be changed only by a super admin';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_super_admin_role ON public.users;
CREATE TRIGGER trg_guard_super_admin_role
  BEFORE INSERT OR UPDATE OF role ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_super_admin_role();

-- The current site owner is the only admin. Grant super_admin to that account.
UPDATE public.users
SET role = CASE
  WHEN 'super_admin' = ANY(role) THEN role
  ELSE array_append(role, 'super_admin')
END
WHERE 'admin' = ANY(role);

INSERT INTO public.ai_video_templates (
  slug, name, description, emoji, prompt, sample_video_url, preview_url, tags,
  sort_order, is_active, style, coupon_enabled
) VALUES (
  'ny-2027',
  'Шинэ он 2027',
  'Нэг зураг оруулаад 8 секундын шинэ жилийн видео. 3,000₮.',
  '🎆',
  'Cinematic vertical 9:16 night-street New Year video.',
  'https://www.zuragchin.mn/assets/template.mp4',
  'https://www.zuragchin.mn/assets/template_poster.jpg',
  'Шинэ жил,хямдрал',
  1,
  true,
  'action',
  true
)
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  sample_video_url = EXCLUDED.sample_video_url,
  preview_url = EXCLUDED.preview_url,
  sort_order = 1,
  is_active = true,
  coupon_enabled = true,
  updated_at = now();

NOTIFY pgrst, 'reload schema';
