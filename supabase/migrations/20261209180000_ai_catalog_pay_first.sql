/*
  # Төлбөр эхэлж, дараа нь селфи

  Үнэгүй жишээ үүсгэхгүй. Нэг төлсөн захиалга = нэг амжилттай зураг.
  Амжилтгүй бол тэр захиалга дээр 3 хүртэл дахин оролдоно.
  «Миний худалдан авалт» зөвхөн HD бэлэн болсон захиалгыг харуулна.
*/

ALTER TABLE public.ai_catalog_orders
  ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0;

ALTER TABLE public.ai_catalog_orders DROP CONSTRAINT IF EXISTS ai_catalog_orders_status_check;
ALTER TABLE public.ai_catalog_orders
  ADD CONSTRAINT ai_catalog_orders_status_check
  CHECK (status IN ('preview_ready', 'pending_payment', 'paid', 'processing', 'failed', 'expired'));

ALTER TABLE public.ai_catalog_orders DROP CONSTRAINT IF EXISTS ai_catalog_orders_attempts_check;
ALTER TABLE public.ai_catalog_orders
  ADD CONSTRAINT ai_catalog_orders_attempts_check
  CHECK (attempts >= 0 AND attempts <= 3);

CREATE INDEX IF NOT EXISTS idx_ai_catalog_orders_unused
  ON public.ai_catalog_orders (buyer_id, template_id)
  WHERE buyer_id IS NOT NULL AND status = 'paid' AND hd_path = '';

CREATE OR REPLACE FUNCTION public.my_ai_catalog_orders()
RETURNS TABLE (
  id uuid,
  template_name text,
  amount_mnt integer,
  paid_at timestamptz,
  expires_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT o.id, COALESCE(t.name, ''), o.amount_mnt, o.paid_at, o.expires_at
    FROM public.ai_catalog_orders o
    LEFT JOIN public.ai_templates t ON t.id = o.template_id
   WHERE auth.uid() IS NOT NULL
     AND o.buyer_id = auth.uid()
     AND o.status = 'paid'
     AND o.hd_path <> ''
   ORDER BY o.paid_at DESC NULLS LAST
   LIMIT 100;
$$;

REVOKE ALL ON FUNCTION public.my_ai_catalog_orders() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.my_ai_catalog_orders() FROM anon;
GRANT EXECUTE ON FUNCTION public.my_ai_catalog_orders() TO authenticated;
