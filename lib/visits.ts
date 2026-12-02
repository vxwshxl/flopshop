/**
 * Page impressions (supabase/migration_page_visits.sql), counted the way the
 * NBSS console does: per page per IST day, real browsers and bots apart.
 * Browsers are counted by the page itself (components/PageTracker.tsx ->
 * /api/track), which never fires on a prefetch; bots, which rarely run
 * scripts, by the proxy. A plain fetch with the service key: nothing here
 * throws, and a failed count never slows or breaks a page.
 */

const BOT = /bot|crawl|spider|slurp|scrap|curl|wget|python|httpx|axios|node-fetch|go-http|okhttp|java\/|libwww|httpclient|headless|phantom|puppeteer|playwright|lighthouse|pagespeed|facebookexternalhit|whatsapp|telegram|slack|discord|embedly|preview|monitor|uptime|pingdom|semrush|ahrefs|mj12|dotbot|petal|bytespider|gptbot|chatgpt|claude|anthropic|perplexity|ccbot|cohere|google-extended|applebot|yandex|baidu|duckduck|bingpreview|^$/i;

export const isBot = (ua: string | null | undefined) => BOT.test((ua ?? "").trim());

const ID = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+|[A-Z]{2,5}-\d[\d-]{3,})$/i;

/** "/admin/orders/3f2c…" -> "/admin/orders/:id", so a page is one row however many records it shows. */
export function pageName(pathname: string): string {
  const parts = pathname
    .split("/")
    .filter(Boolean)
    .map((p) => {
      try {
        return ID.test(p) ? ":id" : decodeURIComponent(p).slice(0, 60);
      } catch {
        return p.slice(0, 60);
      }
    });
  return `/${parts.join("/")}`.slice(0, 200);
}

export async function trackVisit(page: string, bot: boolean, newVisitor = false): Promise<void> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!key || !url) return;
  try {
    await fetch(`${url}/rest/v1/rpc/track_visit`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_page: page, p_is_bot: bot, p_new_visitor: newVisitor }),
      cache: "no-store",
    });
  } catch {
    // A missed count is fine; a broken page is not.
  }
}
