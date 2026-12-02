-- ============================================================
-- ADMIN READ FUNCTIONS. Idempotent.
--
-- Admin pages used to download whole tables (2,600+ orders with their items)
-- and add them up in the browser. These functions do the counting inside
-- Postgres and return only what a screen shows: totals, a chart series, one
-- page of rows. All run as the caller (RLS applies) and refuse non-admins.
-- ============================================================

-- Indexes the admin queries lean on. order_items had none on order_id, so
-- every "orders with their items" read scanned the whole items table.
CREATE INDEX IF NOT EXISTS idx_order_items_order ON public.order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product ON public.order_items(product_id);
CREATE INDEX IF NOT EXISTS idx_orders_created ON public.orders(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_orders_user ON public.orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_delivery_person ON public.orders(delivery_person_id);
CREATE INDEX IF NOT EXISTS idx_orders_owing ON public.orders(payment_status) WHERE payment_status <> 'paid';
CREATE INDEX IF NOT EXISTS idx_purchases_date ON public.purchases(purchase_date DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_txns_created ON public.wallet_transactions(created_at);
CREATE INDEX IF NOT EXISTS idx_shareholder_settlements_holder ON public.shareholder_settlements(shareholder_id, settled_through DESC);

CREATE OR REPLACE FUNCTION public.ist_day(ts timestamptz) RETURNS date
LANGUAGE sql IMMUTABLE AS $$ SELECT (ts AT TIME ZONE 'Asia/Kolkata')::date $$;

-- ── How much cash / UPI an order actually brought in ─────────────────────────
-- Mirrors paymentSplit() in lib/utils/formatters.ts: split and wallet-credit
-- orders use paid_cash / paid_upi, single-method orders count in full, bank
-- transfers sit with UPI. Part-paid orders count in proportion; unpaid, none.
CREATE OR REPLACE FUNCTION public.order_cash_in(o public.orders) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN o.status = 'cancelled' OR o.payment_status = 'pending' OR o.total_amount <= 0 THEN 0 ELSE
    (CASE lower(trim(o.payment_method))
       WHEN 'split' THEN coalesce(o.paid_cash, 0)
       WHEN 'credit' THEN coalesce(o.paid_cash, 0)
       WHEN 'cash' THEN o.total_amount
       ELSE 0 END)
    * (CASE WHEN o.payment_status = 'partial' THEN least(greatest(coalesce(o.amount_paid, 0) / o.total_amount, 0), 1) ELSE 1 END)
  END
$$;

CREATE OR REPLACE FUNCTION public.order_upi_in(o public.orders) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN o.status = 'cancelled' OR o.payment_status = 'pending' OR o.total_amount <= 0 THEN 0 ELSE
    (CASE lower(trim(o.payment_method))
       WHEN 'split' THEN coalesce(o.paid_upi, 0)
       WHEN 'credit' THEN coalesce(o.paid_upi, 0)
       WHEN 'upi' THEN o.total_amount
       WHEN 'bank transfer' THEN o.total_amount
       ELSE 0 END)
    * (CASE WHEN o.payment_status = 'partial' THEN least(greatest(coalesce(o.amount_paid, 0) / o.total_amount, 0), 1) ELSE 1 END)
  END
$$;

-- Profit one order adds to the shareholder pool: item margin + shop delivery share.
CREATE OR REPLACE FUNCTION public.order_profit(o public.orders) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT o.subtotal
       - coalesce((SELECT sum(i.quantity * coalesce(i.cost_price, 0)) FROM public.order_items i WHERE i.order_id = o.id), 0)
       + coalesce(o.admin_delivery_earning, 0)
$$;

-- ── Dashboard ────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_dashboard(p_since timestamptz DEFAULT NULL, p_until timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  v_until timestamptz := coalesce(p_until, now() + interval '1 minute');
  v_first timestamptz;
  v_bucket text;
  r jsonb;
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  SELECT min(created_at) INTO v_first FROM orders WHERE status <> 'cancelled' AND (p_since IS NULL OR created_at >= p_since);
  v_bucket := CASE WHEN v_until - coalesce(p_since, v_first, now()) > interval '62 days' THEN 'month' ELSE 'day' END;

  WITH o AS (
    SELECT * FROM orders WHERE (p_since IS NULL OR created_at >= p_since) AND created_at < v_until
  ), live AS (SELECT * FROM o WHERE status <> 'cancelled')
  SELECT jsonb_build_object(
    'bucket', v_bucket,
    'first', v_first,
    'revenue', (SELECT coalesce(sum(total_amount), 0) FROM live),
    'orders', (SELECT count(*) FROM live),
    'pending', (SELECT count(*) FROM o WHERE status = 'pending'),
    'out', (SELECT count(*) FROM o WHERE status = 'out_for_delivery'),
    'partner', (SELECT coalesce(sum(delivery_person_earning), 0) FROM live),
    'shop', (SELECT coalesce(sum(admin_delivery_earning), 0) FROM live),
    'series', coalesce((
      SELECT jsonb_agg(jsonb_build_object('t', b, 'revenue', rev, 'orders', n) ORDER BY b)
      FROM (SELECT date_trunc(v_bucket, created_at AT TIME ZONE 'Asia/Kolkata')::date AS b, sum(total_amount) rev, count(*) n FROM live GROUP BY 1) s
    ), '[]'),
    'categories', coalesce((
      SELECT jsonb_agg(jsonb_build_object('name', coalesce(c.name, 'Uncategorised'), 'value', x.v) ORDER BY x.v DESC)
      FROM (
        SELECT coalesce(cat.parent_id, cat.id) AS cid, sum(i.total_price) v
        FROM live JOIN order_items i ON i.order_id = live.id
        LEFT JOIN products pr ON pr.id = i.product_id
        LEFT JOIN categories cat ON cat.id = pr.category_id
        GROUP BY 1
      ) x LEFT JOIN categories c ON c.id = x.cid
    ), '[]'),
    'dues', (SELECT coalesce(sum(greatest(total_amount - coalesce(amount_paid, 0), 0)), 0) FROM orders WHERE status <> 'cancelled' AND payment_status IN ('pending', 'partial')),
    'wallet_debt', (SELECT coalesce(-sum(balance), 0) FROM wallets WHERE balance < 0),
    'active_products', (SELECT count(*) FROM products WHERE is_active),
    'low_count', (SELECT count(*) FROM products WHERE is_active AND current_stock <= minimum_stock),
    'low', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name, 'stock', current_stock) ORDER BY current_stock, name)
      FROM (SELECT id, name, current_stock FROM products WHERE is_active AND current_stock <= minimum_stock ORDER BY current_stock, name LIMIT 8) l
    ), '[]'),
    'recent', coalesce((
      SELECT jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC)
      FROM (SELECT id, order_number, customer_name, order_type, status, total_amount, created_at, payment_status FROM orders ORDER BY created_at DESC, id DESC LIMIT 8) x
    ), '[]')
  ) INTO r;
  RETURN r;
END $$;

-- ── Orders list: filter, sort and page in the database ───────────────────────
CREATE OR REPLACE FUNCTION public.admin_orders_page(p jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  v_q text := nullif(trim(p->>'q'), '');
  v_status text := coalesce(nullif(p->>'status', ''), 'all');
  v_pay text := coalesce(nullif(p->>'pay', ''), 'all');
  v_from date := nullif(p->>'from', '')::date;
  v_to date := nullif(p->>'to', '')::date;
  v_sort text := coalesce(nullif(p->>'sort', ''), 'date');
  v_asc boolean := (p->>'dir') = 'asc';
  v_limit int := least(greatest(coalesce((p->>'limit')::int, 25), 1), 500);
  v_offset int := greatest(coalesce((p->>'offset')::int, 0), 0);
  v_user uuid := nullif(p->>'user_id', '')::uuid;
  r jsonb;
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;

  WITH base AS (
    SELECT o.*,
      lower(trim(o.payment_method)) AS pm,
      CASE WHEN o.payment_status = 'paid' OR o.status = 'cancelled' THEN 0
           ELSE greatest(o.total_amount - coalesce(o.amount_paid, 0), 0) END AS owed
    FROM orders o
    WHERE (v_from IS NULL OR ist_day(o.created_at) >= v_from)
      AND (v_to IS NULL OR ist_day(o.created_at) <= v_to)
      AND (v_user IS NULL OR o.user_id = v_user)
      AND (v_q IS NULL
        OR o.order_number ILIKE '%' || v_q || '%'
        OR o.customer_name ILIKE '%' || v_q || '%'
        OR o.invoice_number ILIKE '%' || v_q || '%'
        OR o.customer_phone ILIKE '%' || v_q || '%'
        OR EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id AND i.product_name ILIKE '%' || v_q || '%'))
  ), by_pay AS (
    SELECT * FROM base WHERE CASE v_pay
      WHEN 'unsettled' THEN owed > 0.005
      WHEN 'unpaid' THEN owed > 0.005 AND payment_status = 'pending'
      WHEN 'short' THEN owed > 0.005 AND payment_status = 'partial'
      WHEN 'paid' THEN payment_status = 'paid'
      WHEN 'cash' THEN pm = 'cash'
      WHEN 'upi' THEN pm = 'upi'
      WHEN 'split' THEN pm = 'split'
      WHEN 'credit' THEN pm = 'credit'
      WHEN 'bank' THEN pm = 'bank transfer'
      WHEN 'other' THEN pm NOT IN ('cash', 'upi', 'split', 'credit', 'bank transfer')
      ELSE true END
  ), f AS (
    SELECT * FROM by_pay WHERE v_status = 'all' OR status = v_status
  ), page AS (
    SELECT * FROM f
    ORDER BY
      CASE WHEN v_sort = 'total' AND v_asc THEN total_amount END ASC NULLS LAST,
      CASE WHEN v_sort = 'total' AND NOT v_asc THEN total_amount END DESC NULLS LAST,
      CASE WHEN v_sort = 'customer' AND v_asc THEN lower(customer_name) END ASC NULLS LAST,
      CASE WHEN v_sort = 'customer' AND NOT v_asc THEN lower(customer_name) END DESC NULLS LAST,
      CASE WHEN v_asc THEN created_at END ASC,
      created_at DESC, id DESC
    LIMIT v_limit OFFSET v_offset
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM f),
    'revenue', (SELECT coalesce(sum(total_amount), 0) FROM f WHERE status <> 'cancelled'),
    'owed', (SELECT coalesce(sum(owed), 0) FROM f),
    'all', (SELECT count(*) FROM by_pay),
    'counts', (SELECT coalesce(jsonb_object_agg(status, n), '{}') FROM (SELECT status, count(*) n FROM by_pay GROUP BY status) c),
    'rows', coalesce((
      SELECT jsonb_agg(
        (to_jsonb(pg.*) - 'pm' - 'owed') || jsonb_build_object(
          'order_items', coalesce((SELECT jsonb_agg(to_jsonb(i.*) ORDER BY i.product_name) FROM order_items i WHERE i.order_id = pg.id), '[]'),
          'delivery_person', (SELECT jsonb_build_object('id', pp.id, 'full_name', pp.full_name) FROM profiles pp WHERE pp.id = pg.delivery_person_id)
        )
        ORDER BY
          CASE WHEN v_sort = 'total' AND v_asc THEN pg.total_amount END ASC NULLS LAST,
          CASE WHEN v_sort = 'total' AND NOT v_asc THEN pg.total_amount END DESC NULLS LAST,
          CASE WHEN v_sort = 'customer' AND v_asc THEN lower(pg.customer_name) END ASC NULLS LAST,
          CASE WHEN v_sort = 'customer' AND NOT v_asc THEN lower(pg.customer_name) END DESC NULLS LAST,
          CASE WHEN v_asc THEN pg.created_at END ASC,
          pg.created_at DESC, pg.id DESC)
      FROM page pg
    ), '[]')
  ) INTO r;
  RETURN r;
END $$;

-- ── Cash book: every movement of real money, from its source record ──────────
CREATE OR REPLACE VIEW public.admin_cash_flows WITH (security_invoker = true) AS
WITH sales AS (
  SELECT ist_day(o.created_at) AS d, max(o.created_at) AS at, count(*) AS n,
         sum(order_cash_in(o)) AS cash, sum(order_upi_in(o)) AS upi
  FROM orders o
  WHERE o.status <> 'cancelled' AND o.payment_status <> 'pending'
  GROUP BY 1
), batch AS (
  SELECT b.*, coalesce((SELECT sum(total_cost) FROM purchases p WHERE p.batch_id = b.id), 0) AS total,
         (SELECT count(*) FROM purchases p WHERE p.batch_id = b.id) AS items
  FROM purchase_batches b
), wtx AS (
  SELECT t.*, coalesce(pf.full_name, c.name, 'Wallet') AS who
  FROM wallet_transactions t
  JOIN wallets w ON w.id = t.wallet_id
  LEFT JOIN profiles pf ON pf.id = w.profile_id
  LEFT JOIN customers c ON c.id = w.customer_id
)
SELECT 'sale-cash-' || d AS id, d AS date, at, 'cash'::text AS account, round(cash, 2) AS amount, 'sale'::text AS source,
       'Sales'::text AS label, n || CASE WHEN n = 1 THEN ' order' ELSE ' orders' END AS detail, '/admin/orders?from=' || d || '&to=' || d AS href,
       NULL::uuid AS entry_id, NULL::text AS tag_table, NULL::uuid AS tag_id, NULL::text AS note
FROM sales WHERE cash > 0.004
UNION ALL
SELECT 'sale-upi-' || d, d, at, 'upi', round(upi, 2), 'sale', 'Sales', n || CASE WHEN n = 1 THEN ' order' ELSE ' orders' END,
       '/admin/orders?from=' || d || '&to=' || d, NULL, NULL, NULL, NULL
FROM sales WHERE upi > 0.004
UNION ALL
-- Money into wallets: top-ups by method, change left at the door (always cash).
SELECT 'w-' || t.id, ist_day(t.created_at), t.created_at,
       CASE WHEN t.type = 'change' OR t.method = 'cash' THEN 'cash' ELSE 'upi' END,
       t.amount, 'topup', CASE WHEN t.type = 'change' THEN 'Change kept in wallet' ELSE 'Wallet top-up' END, t.who,
       '/admin/wallet', NULL, NULL, NULL, t.note
FROM wtx t WHERE t.amount > 0 AND (t.type = 'change' OR t.method IN ('cash', 'upi', 'bank'))
UNION ALL
-- Cash or UPI paid out of wallets.
SELECT 'w-' || t.id, ist_day(t.created_at), t.created_at, CASE WHEN t.method = 'cash' THEN 'cash' ELSE 'upi' END,
       t.amount, 'wallet_out', 'Wallet cash-out', t.who, '/admin/wallet', NULL, NULL, NULL, t.note
FROM wtx t WHERE t.amount < 0 AND t.method IN ('cash', 'upi', 'bank')
UNION ALL
-- Restock trips.
SELECT 'pb-' || b.id || CASE WHEN b.method = 'split' THEN '-c' ELSE '' END, b.purchase_date, b.created_at,
       CASE WHEN b.method = 'upi' THEN 'upi' ELSE 'cash' END,
       -round(CASE WHEN b.method = 'split' THEN least(b.paid_cash, b.total) ELSE b.total END, 2),
       'purchase', 'Purchase', coalesce(b.supplier, 'No supplier') || ' · ' || b.items || CASE WHEN b.items = 1 THEN ' item' ELSE ' items' END,
       '/admin/purchases?batch=' || b.id, NULL, NULL, NULL, b.notes
FROM batch b WHERE b.total > 0 AND (b.method <> 'split' OR b.paid_cash > 0)
UNION ALL
SELECT 'pb-' || b.id || '-u', b.purchase_date, b.created_at, 'upi', -round(b.total - least(b.paid_cash, b.total), 2),
       'purchase', 'Purchase', coalesce(b.supplier, 'No supplier') || ' · ' || b.items || CASE WHEN b.items = 1 THEN ' item' ELSE ' items' END,
       '/admin/purchases?batch=' || b.id, NULL, NULL, NULL, b.notes
FROM batch b WHERE b.method = 'split' AND b.total - least(b.paid_cash, b.total) > 0
UNION ALL
-- Older single purchases: their own method, or "not tagged".
SELECT 'p-' || p.id, p.purchase_date, p.created_at, p.payment_method, -p.total_cost, 'purchase', 'Purchase',
       p.product_name || coalesce(' · ' || p.supplier, ''), '/admin/purchases', NULL,
       CASE WHEN p.payment_method IS NULL THEN 'purchase' END, CASE WHEN p.payment_method IS NULL THEN p.id END, p.notes
FROM purchases p WHERE p.batch_id IS NULL
UNION ALL
SELECT 'wd-' || w.id, w.date, w.created_at, w.method, -w.amount, 'withdrawal', 'Withdrawal', w.purpose, '/admin/withdrawals', NULL, NULL, NULL, w.note
FROM withdrawals w
UNION ALL
SELECT 'sh-' || s.id, ist_day(s.created_at), s.created_at, s.method, -s.amount, 'profit_share', 'Profit share', s.name, '/admin/shareholders', NULL,
       CASE WHEN s.method IS NULL THEN 'shareholder_settlement' END, CASE WHEN s.method IS NULL THEN s.id END, s.note
FROM shareholder_settlements s WHERE s.amount > 0
UNION ALL
SELECT 'dv-' || d.id || '-c', ist_day(d.created_at), d.created_at, 'cash', -d.paid_cash, 'developer', 'Developer payout', NULL, '/admin/shareholders', NULL, NULL, NULL, d.note
FROM developer_settlements d WHERE coalesce(d.paid_cash, 0) > 0
UNION ALL
SELECT 'dv-' || d.id || '-u', ist_day(d.created_at), d.created_at, 'upi', -d.paid_upi, 'developer', 'Developer payout', NULL, '/admin/shareholders', NULL, NULL, NULL, d.note
FROM developer_settlements d WHERE coalesce(d.paid_upi, 0) > 0
UNION ALL
SELECT 'dv-' || d.id, ist_day(d.created_at), d.created_at,
       CASE lower(coalesce(d.method, '')) WHEN 'cash' THEN 'cash' WHEN 'upi' THEN 'upi' WHEN 'bank' THEN 'upi' END,
       -d.amount, 'developer', 'Developer payout', NULL, '/admin/shareholders', NULL, NULL, NULL, d.note
FROM developer_settlements d WHERE coalesce(d.paid_cash, 0) = 0 AND coalesce(d.paid_upi, 0) = 0 AND d.amount > 0
UNION ALL
SELECT 'mt-' || l.id, t.date, t.created_at, CASE WHEN l.method = 'cash' THEN 'cash' ELSE 'upi' END, l.delta, 'transfer', 'Income transfer',
       t.note, '/admin/reports', NULL, NULL, NULL, NULL
FROM method_transfers t JOIN method_transfer_legs l ON l.transfer_id = t.id
WHERE l.method IN ('cash', 'upi', 'bank') AND l.delta <> 0
UNION ALL
SELECT 'ce-' || e.id, e.entry_date, e.created_at, e.account, e.amount, e.kind,
       CASE e.kind WHEN 'opening' THEN 'Opening balance' WHEN 'expense' THEN 'Expense' WHEN 'income' THEN 'Other income'
                   WHEN 'transfer' THEN 'Cash ↔ UPI' ELSE 'Correction' END,
       e.note, NULL, e.id, NULL, NULL, e.note
FROM cash_entries e;

CREATE OR REPLACE FUNCTION public.admin_cashbook(p jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  v_since date := nullif(p->>'since', '')::date;
  v_account text := coalesce(nullif(p->>'account', ''), 'all');
  v_source text := coalesce(nullif(p->>'source', ''), 'all');
  v_q text := nullif(trim(p->>'q'), '');
  v_from date := nullif(p->>'from', '')::date;
  v_to date := nullif(p->>'to', '')::date;
  v_asc boolean := (p->>'dir') = 'asc';
  v_sort text := coalesce(nullif(p->>'sort', ''), 'date');
  v_limit int := least(greatest(coalesce((p->>'limit')::int, 50), 1), 500);
  v_offset int := greatest(coalesce((p->>'offset')::int, 0), 0);
  r jsonb;
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  WITH scoped AS (
    SELECT f.*, CASE WHEN f.account IS NULL THEN NULL ELSE
      round(sum(f.amount) OVER (PARTITION BY f.account ORDER BY f.date, f.at, f.id ROWS UNBOUNDED PRECEDING), 2) END AS running
    FROM admin_cash_flows f WHERE v_since IS NULL OR f.date >= v_since
  ), filtered AS (
    SELECT * FROM scoped
    WHERE (v_account = 'all' OR (v_account = 'untagged' AND account IS NULL) OR account = v_account)
      AND (v_source = 'all' OR source = v_source)
      AND (v_from IS NULL OR date >= v_from) AND (v_to IS NULL OR date <= v_to)
      AND (v_q IS NULL OR label ILIKE '%' || v_q || '%' OR detail ILIKE '%' || v_q || '%' OR note ILIKE '%' || v_q || '%')
  )
  SELECT jsonb_build_object(
    'balance', jsonb_build_object(
      'cash', (SELECT coalesce(round(sum(amount), 2), 0) FROM scoped WHERE account = 'cash'),
      'upi', (SELECT coalesce(round(sum(amount), 2), 0) FROM scoped WHERE account = 'upi')),
    'in', jsonb_build_object(
      'cash', (SELECT coalesce(round(sum(amount), 2), 0) FROM scoped WHERE account = 'cash' AND amount > 0),
      'upi', (SELECT coalesce(round(sum(amount), 2), 0) FROM scoped WHERE account = 'upi' AND amount > 0)),
    'out', jsonb_build_object(
      'cash', (SELECT coalesce(round(-sum(amount), 2), 0) FROM scoped WHERE account = 'cash' AND amount < 0),
      'upi', (SELECT coalesce(round(-sum(amount), 2), 0) FROM scoped WHERE account = 'upi' AND amount < 0)),
    'by_source', (SELECT coalesce(jsonb_object_agg(account || ':' || source, s), '{}') FROM
                   (SELECT account, source, round(sum(amount), 2) s FROM scoped WHERE account IS NOT NULL GROUP BY 1, 2) x),
    'untagged', jsonb_build_object('count', (SELECT count(*) FROM scoped WHERE account IS NULL),
                                   'amount', (SELECT coalesce(round(sum(amount), 2), 0) FROM scoped WHERE account IS NULL)),
    'counts', jsonb_build_object(
      'all', (SELECT count(*) FROM scoped),
      'cash', (SELECT count(*) FROM scoped WHERE account = 'cash'),
      'upi', (SELECT count(*) FROM scoped WHERE account = 'upi'),
      'untagged', (SELECT count(*) FROM scoped WHERE account IS NULL)),
    'sources', (SELECT coalesce(jsonb_agg(DISTINCT source), '[]') FROM scoped),
    'total', (SELECT count(*) FROM filtered),
    'net', (SELECT coalesce(round(sum(amount), 2), 0) FROM filtered),
    'rows', coalesce((
      SELECT jsonb_agg(to_jsonb(x)) FROM (
        SELECT * FROM filtered
        ORDER BY
          CASE WHEN v_sort = 'amount' AND v_asc THEN amount END ASC NULLS LAST,
          CASE WHEN v_sort = 'amount' AND NOT v_asc THEN amount END DESC NULLS LAST,
          CASE WHEN v_asc THEN date END ASC, CASE WHEN v_asc THEN at END ASC,
          date DESC, at DESC, id DESC
        LIMIT v_limit OFFSET v_offset
      ) x
    ), '[]')
  ) INTO r;
  RETURN r;
END $$;

-- ── Shareholder dues ─────────────────────────────────────────────────────────
-- Profit counts from the later of a holder's last payout and the season start
-- (carry-over from before the season was paid with that season), floored by
-- their own profit_from day. Same rule as the TypeScript it replaces.
CREATE OR REPLACE FUNCTION public.admin_shareholder_dues()
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  v_season timestamptz := (SELECT max(started_at) FROM seasons);
  r jsonb;
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  WITH ic AS (
    SELECT order_id, sum(quantity * coalesce(cost_price, 0)) AS c FROM order_items GROUP BY 1
  ), prof AS (
    SELECT o.created_at, o.subtotal - coalesce(ic.c, 0) + coalesce(o.admin_delivery_earning, 0) AS profit
    FROM orders o LEFT JOIN ic ON ic.order_id = o.id WHERE o.status <> 'cancelled'
  ), last AS (
    SELECT DISTINCT ON (shareholder_id) shareholder_id, settled_through, carry_forward
    FROM shareholder_settlements ORDER BY shareholder_id, settled_through DESC
  ), h AS (
    SELECT sh.id, sh.share_percent, sh.profit_from,
      CASE WHEN v_season IS NOT NULL AND (l.settled_through IS NULL OR v_season > l.settled_through) THEN v_season ELSE l.settled_through END AS since,
      CASE WHEN v_season IS NOT NULL AND (l.settled_through IS NULL OR v_season > l.settled_through) THEN 0 ELSE coalesce(l.carry_forward, 0) END AS carry
    FROM shareholders sh LEFT JOIN last l ON l.shareholder_id = sh.id
  ), b AS (
    SELECT h.*, coalesce((SELECT sum(profit) FROM prof
      WHERE (h.since IS NULL OR prof.created_at > h.since)
        AND (h.profit_from IS NULL OR ist_day(prof.created_at) >= h.profit_from)), 0) AS base
    FROM h
  )
  SELECT jsonb_build_object(
    'season', v_season,
    'pool', (SELECT coalesce(round(sum(profit), 2), 0) FROM prof WHERE v_season IS NULL OR created_at > v_season),
    'holders', coalesce(jsonb_object_agg(b.id, jsonb_build_object(
      'since', b.since,
      'base', round(b.base, 2),
      'share', round(b.base * b.share_percent / 100, 2),
      'carry', round(b.carry, 2),
      'amount', round(b.base * b.share_percent / 100, 2) + round(b.carry, 2)
    )), '{}')
  ) INTO r FROM b;
  RETURN r;
END $$;

-- ── Reports for a date range ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_report(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE r jsonb;
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  WITH o AS (
    SELECT * FROM orders WHERE status <> 'cancelled' AND ist_day(created_at) BETWEEN p_from AND p_to
  ), it AS (
    SELECT i.*, cat.id AS cat_id, coalesce(cat.parent_id, cat.id) AS root_id
    FROM o JOIN order_items i ON i.order_id = o.id
    LEFT JOIN products pr ON pr.id = i.product_id
    LEFT JOIN categories cat ON cat.id = pr.category_id
  ), split AS (
    SELECT
      sum(CASE WHEN pm IN ('split', 'credit') THEN coalesce(paid_cash, 0) WHEN pm = 'cash' THEN total_amount ELSE 0 END) AS cash,
      sum(CASE WHEN pm IN ('split', 'credit') THEN coalesce(paid_upi, 0) WHEN pm = 'upi' THEN total_amount ELSE 0 END) AS upi,
      sum(CASE WHEN pm = 'bank transfer' THEN total_amount ELSE 0 END) AS bank,
      sum(CASE WHEN pm = 'credit' THEN greatest(total_amount - coalesce(paid_cash, 0) - coalesce(paid_upi, 0), 0) ELSE 0 END) AS credit,
      sum(CASE WHEN pm = 'split' THEN greatest(total_amount - coalesce(paid_cash, 0) - coalesce(paid_upi, 0), 0)
               WHEN pm IN ('cash', 'upi', 'credit', 'bank transfer') THEN 0 ELSE total_amount END) AS other
    FROM (SELECT o.*, lower(trim(payment_method)) AS pm FROM o) x
  ), legs AS (
    SELECT l.method, sum(l.delta) d FROM method_transfers t JOIN method_transfer_legs l ON l.transfer_id = t.id
    WHERE t.date BETWEEN p_from AND p_to GROUP BY 1
  )
  SELECT jsonb_build_object(
    'orders', (SELECT count(*) FROM o),
    'revenue', (SELECT coalesce(sum(total_amount), 0) FROM o),
    'items', (SELECT coalesce(sum(quantity), 0) FROM it),
    'product_revenue', (SELECT coalesce(sum(subtotal), 0) FROM o),
    'cogs', (SELECT coalesce(sum(quantity * coalesce(cost_price, 0)), 0) FROM it),
    'fee', (SELECT coalesce(sum(delivery_fee), 0) FROM o),
    'partner', (SELECT coalesce(sum(delivery_person_earning), 0) FROM o),
    'shop', (SELECT coalesce(sum(admin_delivery_earning), 0) FROM o),
    'income', (SELECT jsonb_build_object(
        'cash', coalesce(s.cash, 0) + coalesce((SELECT d FROM legs WHERE method = 'cash'), 0),
        'upi', coalesce(s.upi, 0) + coalesce((SELECT d FROM legs WHERE method = 'upi'), 0),
        'bank', coalesce(s.bank, 0) + coalesce((SELECT d FROM legs WHERE method = 'bank'), 0),
        'credit', coalesce(s.credit, 0) + coalesce((SELECT d FROM legs WHERE method = 'credit'), 0),
        'other', coalesce(s.other, 0) + coalesce((SELECT d FROM legs WHERE method = 'other'), 0)) FROM split s),
    'daily', coalesce((SELECT jsonb_agg(jsonb_build_object('date', d, 'revenue', rev, 'orders', n) ORDER BY d)
        FROM (SELECT ist_day(created_at) d, sum(total_amount) rev, count(*) n FROM o GROUP BY 1) x), '[]'),
    'cat_rollup', coalesce((SELECT jsonb_agg(jsonb_build_object('name', coalesce(c.name, 'Uncategorised'), 'value', v) ORDER BY v DESC)
        FROM (SELECT root_id, sum(total_price) v FROM it GROUP BY 1) x LEFT JOIN categories c ON c.id = x.root_id), '[]'),
    'cat_detail', coalesce((SELECT jsonb_agg(jsonb_build_object('name', coalesce(c.name, 'Uncategorised'), 'value', v) ORDER BY v DESC)
        FROM (SELECT cat_id, sum(total_price) v FROM it GROUP BY 1) x LEFT JOIN categories c ON c.id = x.cat_id), '[]'),
    'products', coalesce((SELECT jsonb_agg(jsonb_build_object('name', product_name, 'qty', q, 'revenue', rev, 'cost', cost))
        FROM (SELECT product_name, sum(quantity) q, sum(total_price) rev, sum(quantity * coalesce(cost_price, 0)) cost FROM it GROUP BY 1) x), '[]'),
    'purchase_cost', (SELECT coalesce(sum(total_cost), 0) FROM purchases WHERE purchase_date BETWEEN p_from AND p_to),
    'purchase_lines', (SELECT count(*) FROM purchases WHERE purchase_date BETWEEN p_from AND p_to),
    'first_day', (SELECT min(ist_day(created_at)) FROM orders)
  ) INTO r;
  RETURN r;
END $$;

GRANT EXECUTE ON FUNCTION public.admin_dashboard(timestamptz, timestamptz), public.admin_orders_page(jsonb),
  public.admin_cashbook(jsonb), public.admin_shareholder_dues(), public.admin_report(date, date) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.admin_dashboard(timestamptz, timestamptz), public.admin_orders_page(jsonb),
  public.admin_cashbook(jsonb), public.admin_shareholder_dues(), public.admin_report(date, date) FROM anon;
