-- ============================================================
-- EARNINGS FEED. Idempotent.
--
-- Month by month: the shop's revenue (what customers paid for orders), its net profit (item margin plus the shop's delivery
-- share, as the Shareholders page counts it) and the developer shareholder's
-- cut of it (share_percent of the profit from their profit_from date). Served
-- by /api/earnings to veeshal.me's earnings board. Only the service role may
-- call it; the route checks a bearer token first.
-- ============================================================

CREATE OR REPLACE FUNCTION public.earnings_months()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH dev AS (
    SELECT share_percent, coalesce(profit_from, '2000-01-01'::date) AS from_day
    FROM shareholders WHERE type = 'developer' AND is_active ORDER BY sort_order, created_at LIMIT 1
  ), ic AS (
    SELECT order_id, sum(quantity * coalesce(cost_price, 0)) AS c FROM order_items GROUP BY 1
  ), prof AS (
    SELECT ist_day(o.created_at) AS d, o.total_amount AS sales, o.subtotal - coalesce(ic.c, 0) + coalesce(o.admin_delivery_earning, 0) AS profit
    FROM orders o LEFT JOIN ic ON ic.order_id = o.id WHERE o.status <> 'cancelled'
  ), m AS (
    SELECT to_char(date_trunc('month', d), 'YYYY-MM') AS month,
           sum(profit) AS gross,
           sum(sales) AS revenue,
           coalesce(sum(profit) FILTER (WHERE d >= (SELECT from_day FROM dev)), 0) * coalesce((SELECT share_percent FROM dev), 0) / 100 AS earned
    FROM prof GROUP BY 1
  )
  SELECT jsonb_build_object(
    'share_percent', (SELECT share_percent FROM dev),
    'months', coalesce((SELECT jsonb_agg(jsonb_build_object('month', month, 'earned', round(earned, 2), 'gross', round(gross, 2), 'revenue', round(revenue, 2)) ORDER BY month) FROM m), '[]')
  );
$$;
REVOKE ALL ON FUNCTION public.earnings_months() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.earnings_months() TO service_role;
NOTIFY pgrst, 'reload schema';
