-- ============================================================
-- PAGE IMPRESSIONS. Idempotent.
--
-- One row per page per IST day, real browsers and bots counted apart (as the
-- NBSS console does). Browsers are counted by the page itself
-- (components/PageTracker.tsx -> /api/track), which never fires on a
-- prefetch; bots, which rarely run scripts, by the proxy. Both go through
-- track_visit() with the service key. site_counters keeps all-time totals:
-- 'views' (every real page view) and 'visitors' (each browser once).
-- Admin -> Impressions reads them through admin_impressions().
-- ============================================================

CREATE TABLE IF NOT EXISTS public.page_visits (
  page_name    text NOT NULL,
  visit_date   date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date,
  user_count   integer NOT NULL DEFAULT 0,
  bot_count    integer NOT NULL DEFAULT 0,
  last_updated timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (page_name, visit_date)
);
CREATE INDEX IF NOT EXISTS page_visits_date ON public.page_visits (visit_date);

CREATE TABLE IF NOT EXISTS public.site_counters (
  key   text PRIMARY KEY,
  value bigint NOT NULL DEFAULT 0
);
INSERT INTO public.site_counters (key, value) VALUES ('views', 0), ('visitors', 0) ON CONFLICT DO NOTHING;

ALTER TABLE public.page_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_counters ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "admins read page visits" ON public.page_visits;
CREATE POLICY "admins read page visits" ON public.page_visits FOR SELECT TO authenticated USING (is_admin());
DROP POLICY IF EXISTS "admins read site counters" ON public.site_counters;
CREATE POLICY "admins read site counters" ON public.site_counters FOR SELECT TO authenticated USING (is_admin());

CREATE OR REPLACE FUNCTION public.track_visit(p_page text, p_is_bot boolean, p_new_visitor boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO page_visits (page_name, visit_date, user_count, bot_count)
  VALUES (left(p_page, 200), (now() AT TIME ZONE 'Asia/Kolkata')::date,
          CASE WHEN p_is_bot THEN 0 ELSE 1 END, CASE WHEN p_is_bot THEN 1 ELSE 0 END)
  ON CONFLICT (page_name, visit_date) DO UPDATE
    SET user_count = page_visits.user_count + CASE WHEN p_is_bot THEN 0 ELSE 1 END,
        bot_count = page_visits.bot_count + CASE WHEN p_is_bot THEN 1 ELSE 0 END,
        last_updated = now();
  IF NOT p_is_bot THEN
    UPDATE site_counters SET value = value + 1 WHERE key = 'views';
    IF p_new_visitor THEN UPDATE site_counters SET value = value + 1 WHERE key = 'visitors'; END IF;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.track_visit(text, boolean, boolean) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.track_visit(text, boolean, boolean) TO service_role;

-- Everything the Impressions page shows for a range (p_from NULL = all time),
-- optionally one area: 'store', 'admin' or 'delivery'.
DROP FUNCTION IF EXISTS public.admin_impressions(date);
CREATE OR REPLACE FUNCTION public.admin_impressions(p_from date DEFAULT NULL, p_area text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r jsonb;
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  WITH v AS (
    SELECT * FROM page_visits
    WHERE (p_from IS NULL OR visit_date >= p_from)
      AND CASE p_area
        WHEN 'admin' THEN page_name LIKE '/admin%'
        WHEN 'delivery' THEN page_name LIKE '/delivery%'
        WHEN 'store' THEN page_name NOT LIKE '/admin%' AND page_name NOT LIKE '/delivery%'
        ELSE true END
  )
  SELECT jsonb_build_object(
    'users', (SELECT coalesce(sum(user_count), 0) FROM v),
    'bots', (SELECT coalesce(sum(bot_count), 0) FROM v),
    'first', (SELECT min(visit_date) FROM page_visits),
    'views', (SELECT value FROM site_counters WHERE key = 'views'),
    'visitors', (SELECT value FROM site_counters WHERE key = 'visitors'),
    'pages', coalesce((
      SELECT jsonb_agg(jsonb_build_object('page', page_name, 'users', u, 'bots', b, 'last', last) ORDER BY u + b DESC, page_name)
      FROM (SELECT page_name, sum(user_count) u, sum(bot_count) b, max(last_updated) last FROM v GROUP BY 1) p
    ), '[]'),
    'days', coalesce((
      SELECT jsonb_agg(jsonb_build_object('d', visit_date, 'users', u, 'bots', b) ORDER BY visit_date)
      FROM (SELECT visit_date, sum(user_count) u, sum(bot_count) b FROM v GROUP BY 1) d
    ), '[]')
  ) INTO r;
  RETURN r;
END $$;
GRANT EXECUTE ON FUNCTION public.admin_impressions(date, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.admin_impressions(date, text) FROM anon, public;

NOTIFY pgrst, 'reload schema';
