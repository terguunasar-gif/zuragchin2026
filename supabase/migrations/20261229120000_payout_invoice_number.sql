-- Мөнгө татах хүсэлт бүрт уншихад хялбар нэхэмжлэлийн дугаар.
-- Хэлбэр: ZRG-YYYYMMDD-NNNN (Улаанбаатарын огноо, тухайн өдрийн 4 оронтой дугаар).
-- Жишээ: ZRG-20261229-0001
--
-- payout_requests-д created_at байхгүй тул хуучин мөрийг requested_at, id дарааллаар нөхнө.
-- Дугаар олгох нь өдрийн тоолуурын мөрийг түгжиж нэмдэг тул зэрэг хүсэлтэд давхардахгүй.

CREATE TABLE IF NOT EXISTS public.payout_invoice_counters (
  day date PRIMARY KEY,
  last_n integer NOT NULL CHECK (last_n >= 0)
);

ALTER TABLE public.payout_invoice_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.payout_invoice_counters FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.next_payout_invoice_number(p_at timestamptz DEFAULT now())
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_day date := (coalesce(p_at, now()) AT TIME ZONE 'Asia/Ulaanbaatar')::date;
  v_n integer;
BEGIN
  INSERT INTO public.payout_invoice_counters (day, last_n)
  VALUES (v_day, 1)
  ON CONFLICT (day) DO UPDATE
    SET last_n = public.payout_invoice_counters.last_n + 1
  RETURNING last_n INTO v_n;

  RETURN 'ZRG-' || to_char(v_day, 'YYYYMMDD') || '-' || lpad(v_n::text, 4, '0');
END;
$$;

REVOKE ALL ON FUNCTION public.next_payout_invoice_number(timestamptz) FROM PUBLIC, anon, authenticated;

ALTER TABLE public.payout_requests
  ADD COLUMN IF NOT EXISTS invoice_number text;

-- Аль хэдийн олгосон дугаараас тоолуурыг сэргээнэ (дахин ажиллуулахад давхардахгүй).
INSERT INTO public.payout_invoice_counters (day, last_n)
SELECT
  to_date(substring(invoice_number FROM 5 FOR 8), 'YYYYMMDD'),
  max(substring(invoice_number FROM 14)::integer)
FROM public.payout_requests
WHERE invoice_number ~ '^ZRG-[0-9]{8}-[0-9]+$'
GROUP BY 1
ON CONFLICT (day) DO UPDATE
  SET last_n = GREATEST(public.payout_invoice_counters.last_n, EXCLUDED.last_n);

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT id, coalesce(requested_at, now()) AS at
    FROM public.payout_requests
    WHERE invoice_number IS NULL OR btrim(invoice_number) = ''
    ORDER BY requested_at NULLS LAST, id
  LOOP
    UPDATE public.payout_requests
       SET invoice_number = public.next_payout_invoice_number(r.at)
     WHERE id = r.id
       AND (invoice_number IS NULL OR btrim(invoice_number) = '');
  END LOOP;
END $$;

ALTER TABLE public.payout_requests
  ALTER COLUMN invoice_number SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'payout_requests_invoice_number_key'
      AND conrelid = 'public.payout_requests'::regclass
  ) THEN
    ALTER TABLE public.payout_requests
      ADD CONSTRAINT payout_requests_invoice_number_key UNIQUE (invoice_number);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'payout_requests_invoice_number_format'
      AND conrelid = 'public.payout_requests'::regclass
  ) THEN
    ALTER TABLE public.payout_requests
      ADD CONSTRAINT payout_requests_invoice_number_format
      CHECK (invoice_number ~ '^ZRG-[0-9]{8}-[0-9]{4,}$');
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.payout_requests_assign_invoice_number()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Дугаарыг зөвхөн сервер олгоно. Гаднаас ирсэн утгыг үл хэрэгсэнэ.
    NEW.invoice_number := public.next_payout_invoice_number(coalesce(NEW.requested_at, now()));
    RETURN NEW;
  END IF;

  -- Хоосон дугаарыг нөхөхийг зөвшөөрнө (migration дахин ажиллахад).
  IF OLD.invoice_number IS NULL OR btrim(OLD.invoice_number) = '' THEN
    IF NEW.invoice_number IS NULL OR btrim(NEW.invoice_number) = '' THEN
      NEW.invoice_number := public.next_payout_invoice_number(coalesce(NEW.requested_at, now()));
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.invoice_number IS DISTINCT FROM OLD.invoice_number THEN
    RAISE EXCEPTION 'Нэхэмжлэлийн дугаарыг өөрчлөх боломжгүй';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.payout_requests_assign_invoice_number() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS payout_requests_assign_invoice_number ON public.payout_requests;
CREATE TRIGGER payout_requests_assign_invoice_number
  BEFORE INSERT OR UPDATE OF invoice_number ON public.payout_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.payout_requests_assign_invoice_number();

-- Хүсэлт үүсгэх RPC: id-тай хамт нэхэмжлэлийн дугаарыг буцаана.
-- Буцаах төрөл uuid-аас jsonb болж өөрчлөгдөх тул функцийг дахин үүсгэнэ.
DROP FUNCTION IF EXISTS public.request_payout(numeric, jsonb);

CREATE FUNCTION public.request_payout(p_amount numeric, p_bank jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_min numeric;
  w record;
  v_amount numeric := round(coalesce(p_amount, 0));
  v_from_settled numeric;
  v_from_pending numeric;
  v_id uuid;
  v_invoice text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Нэвтэрнэ үү'; END IF;
  SELECT coalesce((SELECT (value #>> '{}')::numeric FROM platform_settings WHERE key = 'payout_min'), 10000) INTO v_min;
  IF v_amount < v_min THEN RAISE EXCEPTION 'Хамгийн бага дүн ₮%', to_char(v_min, 'FM999,999,999'); END IF;
  IF length(trim(coalesce(p_bank->>'bank_name', ''))) = 0
     OR coalesce(p_bank->>'account_number', '') !~ '^[0-9 ]{6,30}$'
     OR length(trim(coalesce(p_bank->>'account_holder', ''))) < 2 THEN
    RAISE EXCEPTION 'Банк, дансны дугаар, эзэмшигчийн нэрийг зөв оруулна уу';
  END IF;
  IF EXISTS (SELECT 1 FROM payout_requests WHERE user_id = v_uid AND status = 'pending') THEN
    RAISE EXCEPTION 'Өмнөх хүсэлт шийдвэрлэгдээгүй байна';
  END IF;

  SELECT * INTO w FROM wallets WHERE user_id = v_uid FOR UPDATE;
  IF NOT FOUND OR (w.pending_balance + w.settled_balance) < v_amount THEN
    RAISE EXCEPTION 'Үлдэгдэл хүрэлцэхгүй байна';
  END IF;

  v_from_settled := LEAST(w.settled_balance, v_amount);
  v_from_pending := v_amount - v_from_settled;
  UPDATE wallets
     SET settled_balance = settled_balance - v_from_settled,
         pending_balance = pending_balance - v_from_pending,
         updated_at = now()
   WHERE user_id = v_uid;

  INSERT INTO payout_requests (user_id, amount, status, bank_info, from_pending, from_settled, held)
  VALUES (v_uid, v_amount, 'pending',
          jsonb_build_object('bank_name', trim(p_bank->>'bank_name'),
                             'account_number', regexp_replace(p_bank->>'account_number', '\s', '', 'g'),
                             'account_holder', trim(p_bank->>'account_holder')),
          v_from_pending, v_from_settled, true)
  RETURNING id, invoice_number INTO v_id, v_invoice;

  INSERT INTO wallet_transactions (user_id, amount, type, description)
  VALUES (v_uid, -v_amount, 'payout', 'Мөнгө татах хүсэлт · ' || trim(p_bank->>'bank_name'));

  RETURN jsonb_build_object('id', v_id, 'invoice_number', v_invoice);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.request_payout(numeric, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_payout(numeric, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
