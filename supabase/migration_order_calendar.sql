-- ============================================================
-- ORDER CALENDAR. Idempotent. Run after migration_dashboard_insights.sql.
--
-- One row per IST day that had orders: count, revenue and profit. Backs the
-- dashboard's GitHub-style calendar (last 365 days) and its "All" view
-- (p_from NULL = since the first order). Days with no orders are left out;
-- the page draws them as empty squares.
-- ============================================================

CREATE OR REPLACE FUNCTION public.admin_daily(p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r jsonb;
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  WITH live AS (
    SELECT o.id, ist_day(o.created_at) AS d, o.total_amount, o.subtotal, o.admin_delivery_earning
    FROM orders o
    WHERE o.status <> 'cancelled'
      AND (p_from IS NULL OR o.created_at >= (p_from::timestamp AT TIME ZONE 'Asia/Kolkata'))
      AND (p_to IS NULL OR o.created_at < ((p_to + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'))
  ), ic AS (
    SELECT i.order_id, sum(i.quantity * coalesce(i.cost_price, 0)) AS cost
    FROM order_items i JOIN live l ON l.id = i.order_id GROUP BY 1
  ), days AS (
    SELECT l.d, count(*) AS n, sum(l.total_amount) AS rev,
           sum(l.subtotal - coalesce(ic.cost, 0) + coalesce(l.admin_delivery_earning, 0)) AS pr
    FROM live l LEFT JOIN ic ON ic.order_id = l.id GROUP BY 1
  )
  SELECT jsonb_build_object(
    'first', (SELECT ist_day(min(created_at)) FROM orders WHERE status <> 'cancelled'),
    'days', coalesce((SELECT jsonb_agg(jsonb_build_object('t', d, 'n', n, 'rev', rev, 'profit', round(pr, 2)) ORDER BY d) FROM days), '[]')
  ) INTO r;
  RETURN r;
END $$;

GRANT EXECUTE ON FUNCTION public.admin_daily(date, date) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.admin_daily(date, date) FROM anon, public;
