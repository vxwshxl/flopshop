-- ============================================================
-- DASHBOARD INSIGHTS. Idempotent. Run after migration_admin_rpc.sql.
--
-- admin_dashboard grows: profit, the same figures for the previous window
-- (for "vs previous 7 days"), how the money came in, best sellers, top
-- customers and a weekday x hour count. Three drill-down functions back the
-- "click a card or a chart for detail" sheets:
--   admin_insights(since, until, category)  any slice of time, or one category
--   admin_dues_detail()                      who owes, oldest first in each
--   admin_low_stock()                        everything low, with sales speed
-- ============================================================

CREATE OR REPLACE FUNCTION public.admin_dashboard(p_since timestamptz DEFAULT NULL, p_until timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  v_until timestamptz := coalesce(p_until, now() + interval '1 minute');
  v_len interval := CASE WHEN p_since IS NOT NULL THEN v_until - p_since END;
  v_first timestamptz;
  v_bucket text;
  r jsonb;
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  SELECT min(created_at) INTO v_first FROM orders WHERE status <> 'cancelled' AND (p_since IS NULL OR created_at >= p_since);
  v_bucket := CASE WHEN v_until - coalesce(p_since, v_first, now()) > interval '62 days' THEN 'month' ELSE 'day' END;

  WITH o AS (
    SELECT * FROM orders WHERE (p_since IS NULL OR created_at >= p_since) AND created_at < v_until
  ), live AS (
    SELECT o.*,
      order_cash_in(o) AS cash_in, order_upi_in(o) AS upi_in,
      CASE WHEN o.payment_status IN ('pending', 'partial') THEN greatest(o.total_amount - coalesce(o.amount_paid, 0), 0) ELSE 0 END AS owed,
      coalesce(o.user_id::text, lower(trim(o.customer_name))) AS who
    FROM orders o
    WHERE o.status <> 'cancelled' AND (p_since IS NULL OR o.created_at >= p_since) AND o.created_at < v_until
  ), ic AS (
    SELECT i.order_id, sum(i.quantity * coalesce(i.cost_price, 0)) AS cost, sum(i.quantity) AS qty
    FROM order_items i JOIN live l ON l.id = i.order_id GROUP BY 1
  ), lp AS (
    SELECT l.*, l.subtotal - coalesce(ic.cost, 0) + coalesce(l.admin_delivery_earning, 0) AS profit, coalesce(ic.qty, 0) AS qty
    FROM live l LEFT JOIN ic ON ic.order_id = l.id
  ), prev AS (
    -- The window just before, cut at the same point in time (today so far vs
    -- yesterday up to now), so a half-finished day isn't compared to a full one.
    SELECT * FROM orders
    WHERE v_len IS NOT NULL AND status <> 'cancelled'
      AND created_at >= p_since - v_len AND created_at < least(v_until, now()) - v_len
  ), items AS (
    SELECT coalesce(i.product_id::text, i.product_name) AS k, max(i.product_id::text) AS product_id, max(i.product_name) AS name,
           sum(i.quantity) AS qty, sum(i.total_price) AS revenue, sum(i.total_price - i.quantity * coalesce(i.cost_price, 0)) AS profit
    FROM order_items i JOIN live l ON l.id = i.order_id GROUP BY 1
  )
  SELECT jsonb_build_object(
    'bucket', v_bucket,
    'first', v_first,
    'revenue', (SELECT coalesce(sum(total_amount), 0) FROM lp),
    'orders', (SELECT count(*) FROM lp),
    'profit', (SELECT round(coalesce(sum(profit), 0), 2) FROM lp),
    'items', (SELECT coalesce(sum(qty), 0) FROM lp),
    'customers', (SELECT count(DISTINCT who) FROM lp),
    'prev', CASE WHEN v_len IS NULL THEN NULL ELSE jsonb_build_object(
      'revenue', (SELECT coalesce(sum(total_amount), 0) FROM prev),
      'orders', (SELECT count(*) FROM prev),
      'profit', (SELECT round(coalesce(sum(p.subtotal + coalesce(p.admin_delivery_earning, 0)), 0)
                   - coalesce((SELECT sum(i.quantity * coalesce(i.cost_price, 0)) FROM order_items i JOIN prev p2 ON p2.id = i.order_id), 0), 2) FROM prev p),
      'customers', (SELECT count(DISTINCT coalesce(user_id::text, lower(trim(customer_name)))) FROM prev)
    ) END,
    'mix', (SELECT jsonb_build_object(
      'cash', round(coalesce(sum(cash_in), 0), 2),
      'upi', round(coalesce(sum(upi_in), 0), 2),
      'owed', round(coalesce(sum(owed), 0), 2),
      'wallet', round(greatest(coalesce(sum(total_amount - cash_in - upi_in - owed), 0), 0), 2)
    ) FROM lp),
    'types', (SELECT coalesce(jsonb_object_agg(order_type, jsonb_build_object('n', n, 'revenue', rev)), '{}')
              FROM (SELECT order_type, count(*) n, sum(total_amount) rev FROM lp GROUP BY 1) t),
    'pending', (SELECT count(*) FROM o WHERE status = 'pending'),
    'out', (SELECT count(*) FROM o WHERE status = 'out_for_delivery'),
    'partner', (SELECT coalesce(sum(delivery_person_earning), 0) FROM lp),
    'shop', (SELECT coalesce(sum(admin_delivery_earning), 0) FROM lp),
    'series', coalesce((
      SELECT jsonb_agg(jsonb_build_object('t', b, 'revenue', rev, 'orders', n, 'profit', round(pr, 2)) ORDER BY b)
      FROM (SELECT date_trunc(v_bucket, created_at AT TIME ZONE 'Asia/Kolkata')::date AS b, sum(total_amount) rev, count(*) n, sum(profit) pr FROM lp GROUP BY 1) s
    ), '[]'),
    'categories', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', x.cid, 'name', coalesce(c.name, 'Uncategorised'), 'value', x.v) ORDER BY x.v DESC)
      FROM (
        SELECT coalesce(cat.parent_id, cat.id) AS cid, sum(i.total_price) v
        FROM live JOIN order_items i ON i.order_id = live.id
        LEFT JOIN products pr ON pr.id = i.product_id
        LEFT JOIN categories cat ON cat.id = pr.category_id
        GROUP BY 1
      ) x LEFT JOIN categories c ON c.id = x.cid
    ), '[]'),
    'top_products', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', product_id, 'name', name, 'qty', qty, 'revenue', revenue, 'profit', round(profit, 2)) ORDER BY revenue DESC)
      FROM (SELECT * FROM items ORDER BY revenue DESC, name LIMIT 8) t
    ), '[]'),
    'top_customers', coalesce((
      SELECT jsonb_agg(jsonb_build_object('name', name, 'user_id', user_id, 'n', n, 'spent', spent) ORDER BY spent DESC)
      FROM (SELECT who, max(customer_name) AS name, max(user_id::text) AS user_id, count(*) n, sum(total_amount) spent
            FROM lp GROUP BY who ORDER BY spent DESC LIMIT 6) t
    ), '[]'),
    'heat', coalesce((
      SELECT jsonb_agg(jsonb_build_object('d', d, 'h', h, 'n', n, 'rev', rev, 'profit', round(pr, 2), 'days', days))
      FROM (SELECT (extract(isodow FROM created_at AT TIME ZONE 'Asia/Kolkata')::int - 1) d,
                   extract(hour FROM created_at AT TIME ZONE 'Asia/Kolkata')::int h, count(*) n,
                   sum(total_amount) rev, sum(profit) pr, count(DISTINCT ist_day(created_at)) days
            FROM lp GROUP BY 1, 2) t
    ), '[]'),
    'dues', (SELECT coalesce(sum(greatest(total_amount - coalesce(amount_paid, 0), 0)), 0) FROM orders WHERE status <> 'cancelled' AND payment_status IN ('pending', 'partial')),
    'dues_people', (SELECT count(DISTINCT coalesce(user_id::text, lower(trim(customer_name)))) FROM orders WHERE status <> 'cancelled' AND payment_status IN ('pending', 'partial') AND total_amount - coalesce(amount_paid, 0) > 0.005),
    'wallet_debt', (SELECT coalesce(-sum(balance), 0) FROM wallets WHERE balance < 0),
    'active_products', (SELECT count(*) FROM products WHERE is_active),
    'low_count', (SELECT count(*) FROM products WHERE is_active AND current_stock <= minimum_stock),
    'low', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name, 'stock', current_stock) ORDER BY current_stock, name)
      FROM (SELECT id, name, current_stock FROM products WHERE is_active AND current_stock <= minimum_stock ORDER BY current_stock, name LIMIT 6) l
    ), '[]'),
    'recent', coalesce((
      SELECT jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC)
      FROM (SELECT id, order_number, customer_name, order_type, status, total_amount, created_at, payment_status FROM orders ORDER BY created_at DESC, id DESC LIMIT 8) x
    ), '[]')
  ) INTO r;
  RETURN r;
END $$;

-- ── One slice in detail: a day, a month, the whole range, or one category ───
CREATE OR REPLACE FUNCTION public.admin_insights(p_since timestamptz DEFAULT NULL, p_until timestamptz DEFAULT NULL, p_category uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  v_until timestamptz := coalesce(p_until, now() + interval '1 minute');
  r jsonb;
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;

  WITH live AS (
    SELECT o.*,
      order_cash_in(o) AS cash_in, order_upi_in(o) AS upi_in,
      CASE WHEN o.payment_status IN ('pending', 'partial') THEN greatest(o.total_amount - coalesce(o.amount_paid, 0), 0) ELSE 0 END AS owed,
      coalesce(o.user_id::text, lower(trim(o.customer_name))) AS who
    FROM orders o
    WHERE o.status <> 'cancelled' AND (p_since IS NULL OR o.created_at >= p_since) AND o.created_at < v_until
  ), it AS (
    -- Items in scope: every item, or only those in the category (and its children).
    SELECT i.*, l.created_at, l.who
    FROM order_items i JOIN live l ON l.id = i.order_id
    LEFT JOIN products pr ON pr.id = i.product_id
    LEFT JOIN categories cat ON cat.id = pr.category_id
    WHERE p_category IS NULL OR cat.id = p_category OR cat.parent_id = p_category
  ), sc AS (
    SELECT l.* FROM live l WHERE p_category IS NULL OR EXISTS (SELECT 1 FROM it WHERE it.order_id = l.id)
  ), oc AS (
    SELECT order_id, sum(quantity * coalesce(cost_price, 0)) cost FROM it GROUP BY 1
  )
  SELECT jsonb_build_object(
    'revenue', CASE WHEN p_category IS NULL THEN (SELECT coalesce(sum(total_amount), 0) FROM sc) ELSE (SELECT coalesce(sum(total_price), 0) FROM it) END,
    'profit', round(CASE WHEN p_category IS NULL
      THEN (SELECT coalesce(sum(sc.subtotal - coalesce(oc.cost, 0) + coalesce(sc.admin_delivery_earning, 0)), 0) FROM sc LEFT JOIN oc ON oc.order_id = sc.id)
      ELSE (SELECT coalesce(sum(total_price - quantity * coalesce(cost_price, 0)), 0) FROM it) END, 2),
    'orders', (SELECT count(*) FROM sc),
    'items', (SELECT coalesce(sum(quantity), 0) FROM it),
    'customers', (SELECT count(DISTINCT who) FROM sc),
    'mix', CASE WHEN p_category IS NULL THEN (SELECT jsonb_build_object(
      'cash', round(coalesce(sum(cash_in), 0), 2),
      'upi', round(coalesce(sum(upi_in), 0), 2),
      'owed', round(coalesce(sum(owed), 0), 2),
      'wallet', round(greatest(coalesce(sum(total_amount - cash_in - upi_in - owed), 0), 0), 2)
    ) FROM sc) END,
    'types', (SELECT coalesce(jsonb_object_agg(order_type, jsonb_build_object('n', n, 'revenue', rev)), '{}')
              FROM (SELECT order_type, count(*) n, sum(total_amount) rev FROM sc GROUP BY 1) t),
    'hours', (SELECT jsonb_agg(coalesce(n, 0) ORDER BY h)
              FROM generate_series(0, 23) h
              LEFT JOIN (SELECT extract(hour FROM created_at AT TIME ZONE 'Asia/Kolkata')::int hr, count(*) n FROM sc GROUP BY 1) x ON x.hr = h),
    'products', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', product_id, 'name', name, 'qty', qty, 'revenue', revenue, 'profit', round(profit, 2)) ORDER BY revenue DESC)
      FROM (SELECT coalesce(product_id::text, product_name) k, max(product_id::text) product_id, max(product_name) name,
                   sum(quantity) qty, sum(total_price) revenue, sum(total_price - quantity * coalesce(cost_price, 0)) profit
            FROM it GROUP BY 1 ORDER BY revenue DESC LIMIT 25) t
    ), '[]'),
    'customers_top', coalesce((
      SELECT jsonb_agg(jsonb_build_object('name', name, 'user_id', user_id, 'n', n, 'spent', spent) ORDER BY spent DESC)
      FROM (SELECT who, max(customer_name) name, max(user_id::text) user_id, count(*) n, sum(total_amount) spent
            FROM sc GROUP BY who ORDER BY spent DESC LIMIT 10) t
    ), '[]'),
    'recent', coalesce((
      SELECT jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC)
      FROM (SELECT id, order_number, customer_name, order_type, status, total_amount, created_at, payment_status
            FROM sc ORDER BY created_at DESC, id DESC LIMIT 40) x
    ), '[]')
  ) INTO r;
  RETURN r;
END $$;

-- ── Who owes the shop, biggest first ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_dues_detail()
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE r jsonb;
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  WITH owing AS (
    SELECT coalesce(user_id::text, lower(trim(customer_name))) who, customer_name, user_id, customer_room, created_at,
           greatest(total_amount - coalesce(amount_paid, 0), 0) owed
    FROM orders WHERE status <> 'cancelled' AND payment_status IN ('pending', 'partial') AND total_amount - coalesce(amount_paid, 0) > 0.005
  ), people AS (
    SELECT who, max(customer_name) name, max(user_id::text) user_id, max(customer_room) room, count(*) n, sum(owed) owed, min(created_at) oldest
    FROM owing GROUP BY who
  )
  SELECT jsonb_build_object(
    'total', (SELECT coalesce(sum(owed), 0) FROM owing),
    'orders', (SELECT count(*) FROM owing),
    'people', coalesce((SELECT jsonb_agg(to_jsonb(p) - 'who' ORDER BY p.owed DESC) FROM (SELECT * FROM people ORDER BY owed DESC LIMIT 200) p), '[]'),
    'ages', (SELECT jsonb_build_object(
      'week', coalesce(sum(owed) FILTER (WHERE created_at >= now() - interval '7 days'), 0),
      'month', coalesce(sum(owed) FILTER (WHERE created_at < now() - interval '7 days' AND created_at >= now() - interval '30 days'), 0),
      'older', coalesce(sum(owed) FILTER (WHERE created_at < now() - interval '30 days'), 0)
    ) FROM owing),
    'wallets', coalesce((
      SELECT jsonb_agg(jsonb_build_object('name', coalesce(pf.full_name, c.name, 'Wallet'), 'debt', -w.balance) ORDER BY w.balance)
      FROM wallets w LEFT JOIN profiles pf ON pf.id = w.profile_id LEFT JOIN customers c ON c.id = w.customer_id
      WHERE w.balance < 0
    ), '[]')
  ) INTO r;
  RETURN r;
END $$;

-- ── Everything running low, with how fast it sells ───────────────────────────
CREATE OR REPLACE FUNCTION public.admin_low_stock()
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE r jsonb;
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.stock, x.name), '[]') INTO r
  FROM (
    SELECT p.id, p.name, p.current_stock stock, p.minimum_stock minimum, p.cost_price cost,
           coalesce(s.sold, 0) sold_30d, s.last_sold
    FROM products p
    LEFT JOIN (
      SELECT i.product_id, sum(i.quantity) sold, max(o.created_at) last_sold
      FROM order_items i JOIN orders o ON o.id = i.order_id
      WHERE o.status <> 'cancelled' AND o.created_at >= now() - interval '30 days'
      GROUP BY 1
    ) s ON s.product_id = p.id
    WHERE p.is_active AND p.current_stock <= p.minimum_stock
  ) x;
  RETURN r;
END $$;

GRANT EXECUTE ON FUNCTION public.admin_insights(timestamptz, timestamptz, uuid), public.admin_dues_detail(), public.admin_low_stock() TO authenticated;
REVOKE EXECUTE ON FUNCTION public.admin_insights(timestamptz, timestamptz, uuid), public.admin_dues_detail(), public.admin_low_stock() FROM anon, public;

-- ── Run the admin read functions as their owner ──────────────────────────────
-- Each one refuses non-admins on its first line. Under the caller's rights
-- every row also went through row-level security (order_items re-checks its
-- order per row), which made the all-time dashboard ~1s instead of ~80ms.
ALTER FUNCTION public.admin_dashboard(timestamptz, timestamptz) SECURITY DEFINER;
ALTER FUNCTION public.admin_insights(timestamptz, timestamptz, uuid) SECURITY DEFINER;
ALTER FUNCTION public.admin_dues_detail() SECURITY DEFINER;
ALTER FUNCTION public.admin_low_stock() SECURITY DEFINER;
ALTER FUNCTION public.admin_orders_page(jsonb) SECURITY DEFINER;
ALTER FUNCTION public.admin_cashbook(jsonb) SECURITY DEFINER;
ALTER FUNCTION public.admin_shareholder_dues() SECURITY DEFINER;
ALTER FUNCTION public.admin_report(date, date) SECURITY DEFINER;
