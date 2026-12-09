/*
  # AI каталогийн селфи захиалга

  Нүүр хуудас / AI бүүтийн цомгоос загвар сонгоод селфи авна.
  Төлбөрийн өмнө зөвхөн бага нягтралтай, тамгатай жишээ үүснэ.
  HD файл ai-booth хувийн саванд үлдэнэ. Төлсний дараа нэвтэрсэн
  худалдан авагч болон баталгаажсан имэйлээр дахин татна.

  Хүснэгтэд anon/authenticated шууд бичихгүй. access_key, hd_path
  зөвхөн service role (ai-booth Edge Function) уншина.
*/

CREATE TABLE IF NOT EXISTS public.ai_catalog_orders (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id      uuid NOT NULL REFERENCES public.ai_templates(id) ON DELETE RESTRICT,
  access_key       text NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''),
  status           text NOT NULL DEFAULT 'preview_ready'
    CHECK (status IN ('preview_ready', 'pending_payment', 'paid', 'failed', 'expired')),
  amount_mnt       integer NOT NULL DEFAULT 5000 CHECK (amount_mnt >= 0),
  buyer_id         uuid REFERENCES public.users(id) ON DELETE SET NULL,
  buyer_email      text NOT NULL DEFAULT '',
  qpay_invoice_id  text NOT NULL DEFAULT '',
  qpay_payment_id  text NOT NULL DEFAULT '',
  qpay_qr_image    text NOT NULL DEFAULT '',
  qpay_qr_text     text NOT NULL DEFAULT '',
  qpay_urls        jsonb NOT NULL DEFAULT '[]'::jsonb,
  paid_at          timestamptz,
  license_accepted_at timestamptz,
  input_path       text NOT NULL DEFAULT '',
  hd_path          text NOT NULL DEFAULT '',
  preview_path     text NOT NULL DEFAULT '',
  error            text NOT NULL DEFAULT '',
  client_ip        text NOT NULL DEFAULT '',
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  -- Төлөөгүй жишээ богино настай. Төлсний дараа татах хугацаагаар сунгана.
  expires_at       timestamptz NOT NULL DEFAULT (now() + interval '2 days')
);

CREATE INDEX IF NOT EXISTS idx_ai_catalog_orders_template
  ON public.ai_catalog_orders (template_id);

CREATE INDEX IF NOT EXISTS idx_ai_catalog_orders_buyer
  ON public.ai_catalog_orders (buyer_id)
  WHERE buyer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ai_catalog_orders_email
  ON public.ai_catalog_orders (buyer_email)
  WHERE status = 'paid' AND buyer_email <> '';

CREATE INDEX IF NOT EXISTS idx_ai_catalog_orders_invoice
  ON public.ai_catalog_orders (qpay_invoice_id)
  WHERE qpay_invoice_id <> '';

CREATE INDEX IF NOT EXISTS idx_ai_catalog_orders_ip_created
  ON public.ai_catalog_orders (client_ip, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_catalog_orders_expires
  ON public.ai_catalog_orders (expires_at)
  WHERE status <> 'expired';

ALTER TABLE public.ai_catalog_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins view AI catalog orders" ON public.ai_catalog_orders;
CREATE POLICY "Admins view AI catalog orders"
  ON public.ai_catalog_orders FOR SELECT
  TO authenticated
  USING (public.ai_is_admin());

-- Нэвтэрсэн худалдан авагчийн төлсөн захиалга. Нууц багана буцаахгүй.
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
   ORDER BY o.paid_at DESC NULLS LAST
   LIMIT 100;
$$;

REVOKE ALL ON FUNCTION public.my_ai_catalog_orders() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.my_ai_catalog_orders() FROM anon;
GRANT EXECUTE ON FUNCTION public.my_ai_catalog_orders() TO authenticated;
