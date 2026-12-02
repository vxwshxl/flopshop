import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Page, PageHeader, Panel, Stat, StatGrid, EmptyState } from "@/components/admin/kit";
import { ImpressionsChart } from "@/components/admin/ImpressionsChart";
import { cn } from "@/lib/utils/cn";
import { HUE_CYCLE, HUE_HEX } from "@/components/admin/hues";
import { formatDate, istDateString } from "@/lib/utils/formatters";

export const dynamic = "force-dynamic";

const RANGES = [
  { key: "today", label: "Today", days: 1 },
  { key: "7d", label: "7 days", days: 7 },
  { key: "30d", label: "30 days", days: 30 },
  { key: "all", label: "All time", days: 0 },
] as const;

const AREAS = [
  { key: "all", label: "Everywhere" },
  { key: "store", label: "Store" },
  { key: "admin", label: "Admin" },
  { key: "delivery", label: "Delivery" },
] as const;

interface Impressions {
  users: number;
  bots: number;
  first: string | null;
  views: number;
  visitors: number;
  pages: { page: string; users: number; bots: number; last: string }[];
  days: { d: string; users: number; bots: number }[];
}

const fmt = (n: number) => Number(n).toLocaleString("en-IN");
const DAY_MS = 86_400_000;
const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * Which pages people open, as the NBSS console counts them: per page per day,
 * browsers and bots apart. Added up by Postgres (admin_impressions); the
 * range and area live in the URL.
 */
export default async function ImpressionsPage({ searchParams }: { searchParams: Promise<{ range?: string; area?: string }> }) {
  const sp = await searchParams;
  const range = RANGES.find((r) => r.key === sp.range) ?? RANGES[3];
  const area = AREAS.find((a) => a.key === sp.area) ?? AREAS[0];
  const today = istDateString();
  const from = range.days ? dayKey(Date.parse(today) - (range.days - 1) * DAY_MS) : null;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_impressions", { p_from: from, p_area: area.key === "all" ? null : area.key });
  if (error) throw new Error(error.message);
  const d = data as Impressions;
  const users = Number(d.users);
  const bots = Number(d.bots);
  const top = Math.max(1, ...d.pages.map((p) => Number(p.users) + Number(p.bots)));

  // Every day in the range gets a bar, even a quiet one.
  const start = from ?? d.first ?? today;
  const byDay = new Map(d.days.map((x) => [x.d, x]));
  const series = [];
  for (let t = Date.parse(start); t <= Date.parse(today); t += DAY_MS) {
    const k = dayKey(t);
    const x = byDay.get(k);
    const date = new Date(t);
    series.push({
      label: date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "UTC" }),
      title: date.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }),
      users: Number(x?.users ?? 0),
      bots: Number(x?.bots ?? 0),
    });
  }

  const href = (patch: { range?: string; area?: string }) => {
    const q = new URLSearchParams();
    const r = patch.range ?? range.key;
    const a = patch.area ?? area.key;
    if (r !== "all") q.set("range", r);
    if (a !== "all") q.set("area", a);
    const s = q.toString();
    return s ? `/admin/impressions?${s}` : "/admin/impressions";
  };

  return (
    <Page>
      <PageHeader
        title="Impressions"
        description={d.first ? `Which pages people open. Counting since ${formatDate(d.first)}` : "Which pages people open. Counting starts with the next visit"}
      />

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <Tabs items={RANGES.map((r) => ({ key: r.key, label: r.label, href: href({ range: r.key }) }))} active={range.key} />
        <Tabs items={AREAS.map((a) => ({ key: a.key, label: a.label, href: href({ area: a.key }) }))} active={area.key} />
      </div>

      <StatGrid cols={4}>
        <Stat label="Page views" value={fmt(users)} hint={`People, ${range.label.toLowerCase()}`} emphasis />
        <Stat label="Bots" value={fmt(bots)} hint="Crawlers and link previews" />
        <Stat label="Pages seen" value={fmt(d.pages.length)} hint={area.label === "Everywhere" ? "Across the whole site" : `In ${area.label.toLowerCase()}`} />
        <Stat label="All time" value={fmt(Number(d.views))} hint={`${fmt(Number(d.visitors))} ${Number(d.visitors) === 1 ? "browser" : "browsers"}, each counted once`} />
      </StatGrid>

      <Panel title="By day" description="People in yellow, bots in violet">
        {users + bots === 0 ? <EmptyState title="No views in this range yet" /> : <ImpressionsChart data={series} />}
      </Panel>

      <Panel title="By page" description={`${d.pages.length} ${d.pages.length === 1 ? "page" : "pages"}, most viewed first`} flush>
        {d.pages.length === 0 ? (
          <EmptyState title="No views in this range yet" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-y border-line text-left text-xs text-fg-3">
                  <th className="w-10 px-4 py-2 font-normal sm:px-5">#</th>
                  <th className="px-2 py-2 font-normal">Page</th>
                  <th className="px-3 py-2 text-right font-normal">People</th>
                  <th className="px-3 py-2 text-right font-normal">Bots</th>
                  <th className="hidden px-3 py-2 text-right font-normal sm:table-cell">Last view</th>
                  <th className="px-4 py-2 text-right font-normal sm:px-5">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {d.pages.map((p, i) => {
                  const total = Number(p.users) + Number(p.bots);
                  const linkable = !p.page.includes(":id");
                  return (
                    <tr key={p.page} className="hover:bg-surface-2">
                      <td className="px-4 py-2.5 font-mono text-fg-3 sm:px-5">{i + 1}</td>
                      <td className="min-w-48 px-2 py-2.5">
                        {linkable ? (
                          <Link href={p.page} className="block truncate text-fg hover:underline" title={p.page}>
                            {p.page}
                          </Link>
                        ) : (
                          <span className="block truncate text-fg" title={p.page}>
                            {p.page}
                          </span>
                        )}
                        <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/[0.05]">
                          <div className="h-full rounded-full" style={{ width: `${Math.max((total / top) * 100, 2)}%`, background: HUE_HEX[HUE_CYCLE[i % HUE_CYCLE.length]] }} />
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-fg">{fmt(Number(p.users))}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-fg-3">{fmt(Number(p.bots))}</td>
                      <td className="hidden px-3 py-2.5 text-right text-fg-3 sm:table-cell">{formatDate(p.last)}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-medium tabular-nums text-fg sm:px-5">{fmt(total)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </Page>
  );
}

function Tabs({ items, active }: { items: { key: string; label: string; href: string }[]; active: string }) {
  return (
    <nav className="no-scrollbar flex w-full max-w-full items-center gap-0.5 overflow-x-auto rounded-control border border-line bg-surface-2 p-0.5 sm:inline-flex sm:w-auto">
      {items.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          scroll={false}
          aria-current={t.key === active ? "page" : undefined}
          className={cn(
            "focus-ring flex-1 basis-0 whitespace-nowrap rounded-[6px] px-3 py-1.5 text-center text-[13px] transition-colors sm:flex-none sm:basis-auto",
            t.key === active ? "bg-accent font-medium text-accent-ink" : "text-fg-2 hover:bg-surface-3 hover:text-fg"
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
