-- ============================================================
-- CASH BOOK + SEASONS + MULTI-PRODUCT PURCHASES. Idempotent.
--
-- 1. purchase_batches: one restock trip — date, supplier, and how it was paid
--    (cash / UPI / split). Every purchase row from the new form belongs to one.
--    Older single rows have no batch and show as "not tagged" in the cash book
--    until someone tags them.
-- 2. shareholder_settlements.method: whether a profit share left as cash or UPI.
-- 3. cash_entries: the hand-entered side of the cash book — opening balances,
--    expenses, other income, cash↔UPI moves and corrections. Signed amounts:
--    + money in, − money out.
-- 4. seasons: a fresh start for stock and the books. Starting one snapshots
--    every product's stock, sets it to zero and books the counted opening cash
--    and UPI. Nothing is deleted: orders, purchases and wallets stay, and the
--    dashboard, reports and cash book simply count from the season's start.
-- ============================================================

-- 1 ── Purchase batches ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.purchase_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_date DATE NOT NULL DEFAULT CURRENT_DATE,
  supplier TEXT,
  method TEXT NOT NULL DEFAULT 'cash' CHECK (method IN ('cash', 'upi', 'split')),
  -- Only read for split batches: cash share; the rest of the batch total is UPI.
  paid_cash DECIMAL(10,2) NOT NULL DEFAULT 0,
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_purchase_batches_date ON public.purchase_batches(purchase_date DESC);

ALTER TABLE public.purchases ADD COLUMN IF NOT EXISTS batch_id UUID REFERENCES public.purchase_batches(id) ON DELETE SET NULL;
-- For rows bought outside a batch (legacy) once someone tags them.
ALTER TABLE public.purchases ADD COLUMN IF NOT EXISTS payment_method TEXT CHECK (payment_method IN ('cash', 'upi'));
CREATE INDEX IF NOT EXISTS idx_purchases_batch ON public.purchases(batch_id);

ALTER TABLE public.purchase_batches ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admin manage purchase batches" ON public.purchase_batches;
CREATE POLICY "Admin manage purchase batches" ON public.purchase_batches FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- 2 ── Profit shares: cash or UPI ───────────────────────────────────────────
ALTER TABLE public.shareholder_settlements ADD COLUMN IF NOT EXISTS method TEXT CHECK (method IN ('cash', 'upi'));

-- 3 ── Manual cash book entries ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.cash_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  account TEXT NOT NULL CHECK (account IN ('cash', 'upi')),
  amount DECIMAL(10,2) NOT NULL CHECK (amount <> 0),
  kind TEXT NOT NULL CHECK (kind IN ('opening', 'expense', 'income', 'transfer', 'adjustment')),
  note TEXT,
  -- Links the two legs of a cash↔UPI move.
  transfer_group UUID,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cash_entries_date ON public.cash_entries(entry_date DESC);

ALTER TABLE public.cash_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admin manage cash entries" ON public.cash_entries;
CREATE POLICY "Admin manage cash entries" ON public.cash_entries FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- 4 ── Seasons ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.seasons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- [{ "id": product id, "name": …, "stock": n }] as it stood before the reset.
  stock_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  opening_cash DECIMAL(10,2) NOT NULL DEFAULT 0,
  opening_upi DECIMAL(10,2) NOT NULL DEFAULT 0,
  note TEXT,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_seasons_started ON public.seasons(started_at DESC);

ALTER TABLE public.seasons ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admin manage seasons" ON public.seasons;
CREATE POLICY "Admin manage seasons" ON public.seasons FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE OR REPLACE FUNCTION public.start_new_season(
  p_name TEXT,
  p_opening_cash NUMERIC DEFAULT 0,
  p_opening_upi NUMERIC DEFAULT 0,
  p_note TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id UUID;
  v_snapshot JSONB;
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only admins can start a season';
  END IF;
  IF coalesce(trim(p_name), '') = '' THEN
    RAISE EXCEPTION 'Name the season';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'stock', current_stock) ORDER BY name), '[]'::jsonb)
    INTO v_snapshot
    FROM public.products
   WHERE current_stock <> 0;

  INSERT INTO public.seasons (name, stock_snapshot, opening_cash, opening_upi, note, created_by)
  VALUES (trim(p_name), v_snapshot, coalesce(p_opening_cash, 0), coalesce(p_opening_upi, 0), p_note, auth.uid())
  RETURNING id INTO v_id;

  UPDATE public.products SET current_stock = 0, updated_at = NOW() WHERE current_stock <> 0;

  IF coalesce(p_opening_cash, 0) <> 0 THEN
    INSERT INTO public.cash_entries (entry_date, account, amount, kind, note, created_by)
    VALUES (v_today, 'cash', p_opening_cash, 'opening', 'Opening balance · ' || trim(p_name), auth.uid());
  END IF;
  IF coalesce(p_opening_upi, 0) <> 0 THEN
    INSERT INTO public.cash_entries (entry_date, account, amount, kind, note, created_by)
    VALUES (v_today, 'upi', p_opening_upi, 'opening', 'Opening balance · ' || trim(p_name), auth.uid());
  END IF;

  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.start_new_season(TEXT, NUMERIC, NUMERIC, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_new_season(TEXT, NUMERIC, NUMERIC, TEXT) TO authenticated;

-- Realtime for the new tables (pages refresh when another admin edits).
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['purchase_batches', 'cash_entries', 'seasons'] LOOP
    BEGIN EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    EXCEPTION WHEN duplicate_object THEN NULL; END;
    EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', t);
  END LOOP; END $$;
