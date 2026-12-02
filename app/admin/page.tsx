import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentSeason, getSettings } from "@/lib/supabase/queries";
import { loadCashSummary } from "@/lib/server/cashbook";
import { Page, PageHeader, Panel, Stat, Delta, Leader, Receipt, ReceiptRule, Amount, EmptyState } from "@/components/admin/kit";
import { CategoryPie } from "@/components/admin/CategoryPie";
import { InsightsProvider, InsightTrigger } from "@/components/admin/dashboard/Insights";
import { TrendChart, type TrendPoint } from "@/components/admin/dashboard/TrendChart";
import { CustomerRanks, MoneyMix, ProductRanks, TypeSplit } from "@/components/admin/dashboard/visuals";
import { OrderCalendar } from "@/components/admin/dashboard/OrderCalendar";
import type { CalendarData, Lens, MoneyMixData, OrderTypes, RecentOrder, TopCustomer, TopProduct } from "@/components/admin/dashboard/types";
import { DashboardRangeSelect } from "@/components/admin/DashboardRangeSelect";
import { DASHBOARD_RANGES, type DashboardRange } from "@/lib/constants/dashboard";
import { OrderStatusBadge } from "@/components/admin/OrderStatusBadge";
import { formatCurrency, formatDate, formatTime, getISTTimeBounds, toISTDate, istDateString } from "@/lib/utils/formatters";

export const dynamic = "force-dynamic";

interface DashData {
  bucket: "day" | "month";
  first: string | null;
  revenue: number;
  orders: number;
  profit: number;
  items: number;
  customers: number;
  prev: { revenue: number; orders: number; profit: number; customers: number } | null;
  mix: MoneyMixData;
  types: OrderTypes;
  pending: number;
  out: number;
  partner: number;
  shop: number;
  series: { t: string; revenue: number; orders: number; profit: number }[];
  categories: { id: string | null; name: string; value: number }[];
  top_products: TopProduct[];
  top_customers: TopCustomer[];
  dues: number;
  dues_people: number;
  wallet_debt: number;
  active_products: number;
  low_count: number;
  low: { id: string; name: string; stock: number }[];
  recent: RecentOrder[];
}

/** What "previous" means for each range, for the change under each figure. */
const VS: Record<DashboardRange, string | null> = {
  today: "vs yesterday so far",
  yesterday: "vs the day before",
  week: "vs previous 7 days",
  month: "vs previous 30 days",
  season: "vs the same stretch before",
  "6month": "vs previous 6 months",
  year: "vs previous 12 months",
  all: null,
};

/** Fill the gaps between buckets so the chart doesn't skip empty days or months. */
function fillSeries(d: DashData, start: Date, end: Date): TrendPoint[] {
  const month = d.bucket === "month";
  const byKey = new Map(d.series.map((p) => [p.t.slice(0, month ? 7 : 10), p]));
  const out: TrendPoint[] = [];
  const c = toISTDate(start);
  const stop = toISTDate(end);
  const pad = (n: number) => String(n).padStart(2, "0");
  if (month) c.setDate(1);
  for (; c <= stop; month ? c.setMonth(c.getMonth() + 1) : c.setDate(c.getDate() + 1)) {
    const key = month ? `${c.getFullYear()}-${pad(c.getMonth() + 1)}` : `${c.getFullYear()}-${pad(c.getMonth() + 1)}-${pad(c.getDate())}`;
    const p = byKey.get(key);
    out.push({
      key,
      label: month ? c.toLocaleDateString("en-IN", { month: "short", year: "2-digit" }) : c.toLocaleDateString("en-IN", { day: "2-digit", month: "short" }),
      revenue: Number(p?.revenue ?? 0),
      profit: Number(p?.profit ?? 0),
      orders: Number(p?.orders ?? 0),
    });
  }
  return out;
}

export default async function AdminDashboard({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const supabase = await createClient();
  const [sp, settings, season] = await Promise.all([searchParams, getSettings(), getCurrentSeason()]);
  const fallback: DashboardRange = "all";
  const asked = sp.range ?? "";
  const range: DashboardRange =
    asked in DASHBOARD_RANGES && (asked !== "season" || season) ? (asked as DashboardRange) : fallback;
  const { label: rangeLabel, days: rangeDays, offsetDays } = DASHBOARD_RANGES[range];
  const bounds =
    range === "all"
      ? null
      : range === "season" && season
        ? { since: new Date(season.started_at), until: new Date() }
        : getISTTimeBounds(rangeDays, offsetDays ?? 0);
  const currency = settings.currency_symbol ?? "₹";
  const money = (n: number) => formatCurrency(Math.round(n), currency);

  const today = istDateString();
  const yearAgo = new Date(Date.parse(today) - 364 * 86_400_000).toISOString().slice(0, 10);
  const [{ data, error }, book, { data: calendarData }] = await Promise.all([
    supabase.rpc("admin_dashboard", { p_since: bounds?.since.toISOString() ?? null, p_until: bounds?.until.toISOString() ?? null }),
    season ? loadCashSummary(season.started_at) : Promise.resolve(null),
    // The calendar always shows the last year, whatever the range above.
    supabase.rpc("admin_daily", { p_from: yearAgo, p_to: null }),
  ]);
  const calendar = (calendarData as CalendarData | null) ?? { first: null, days: [] };
  if (error) throw new Error(error.message);
  const d = data as DashData;
  const revenue = Number(d.revenue);
  const profit = Number(d.profit);
  const orders = Number(d.orders);
  const margin = revenue ? Math.round((profit / revenue) * 100) : 0;
  const aov = orders ? revenue / orders : 0;
  const prev = d.prev ? { revenue: Number(d.prev.revenue), orders: Number(d.prev.orders), profit: Number(d.prev.profit) } : null;
  const vs = VS[range] ?? undefined;
  const start = bounds?.since ?? (d.first ? new Date(d.first) : new Date());
  const series = fillSeries(d, start, bounds?.until ?? new Date());
  const best = series.reduce<TrendPoint | null>((b, p) => (p.revenue > (b?.revenue ?? 0) ? p : b), null);
  const dues = Number(d.dues);
  const walletDebt = Number(d.wallet_debt);
  const pending = Number(d.pending);
  const outForDelivery = Number(d.out);
  const delivery = { person: Number(d.partner), shop: Number(d.shop) };

  const description = !bounds
    ? d.first
      ? `Everything since ${formatDate(d.first)}`
      : "Everything so far"
    : range === "season" && season
      ? `${season.name}, since ${formatDate(season.started_at)}`
      : range === "today" || range === "yesterday"
        ? formatDate(bounds.since)
        : `${formatDate(bounds.since)} to today`;

  // The whole range, as one clickable slice.
  const sinceISO = bounds?.since.toISOString() ?? null;
  const untilISO = bounds?.until.toISOString() ?? null;
  const fromDay = bounds ? istDateString(bounds.since) : null;
  const toDay = bounds ? (range === "yesterday" ? istDateString(bounds.since) : today) : null;
  const wholeRange: Lens = {
    kind: "slice",
    title: rangeLabel,
    subtitle: description,
    since: sinceISO,
    until: untilISO,
    ordersHref: fromDay ? `/admin/orders?from=${fromDay}&to=${toDay}` : "/admin/orders",
  };

  return (
    <InsightsProvider currency={currency}>
      <Page>
        <PageHeader title="Dashboard" description={description} actions={<DashboardRangeSelect value={range} hasSeason={!!season} fallback={fallback} />} />

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <InsightTrigger lens={wholeRange} label="Revenue detail" className="col-span-2 lg:col-span-1">
            <Stat interactive emphasis label="Revenue" value={money(revenue)} hint={vs ? <Delta now={revenue} prev={prev?.revenue} label={vs} /> : `${orders} orders`} />
          </InsightTrigger>
          <InsightTrigger lens={wholeRange} label="Profit detail">
            <Stat interactive label="Profit" value={money(profit)} hint={vs ? <Delta now={profit} prev={prev?.profit} label={`· ${margin}% margin`} /> : `${margin}% margin`} />
          </InsightTrigger>
          <InsightTrigger lens={wholeRange} label="Orders detail">
            <Stat interactive label="Orders" value={orders} hint={vs ? <Delta now={orders} prev={prev?.orders} label={vs} /> : `${money(aov)} average`} />
          </InsightTrigger>
          <InsightTrigger lens={{ kind: "dues" }} label="Money to collect">
            <Stat
              interactive
              label="To collect"
              value={money(dues)}
              tone={dues > 0 ? "warn" : undefined}
              hint={`${Number(d.dues_people)} people${walletDebt > 0 ? ` · ${money(walletDebt)} wallet debt` : ""}`}
            />
          </InsightTrigger>
          <InsightTrigger lens={{ kind: "low" }} label="Running low">
            <Stat interactive label="Running low" value={d.low_count} tone={d.low_count ? "danger" : undefined} hint={`of ${d.active_products} active products`} />
          </InsightTrigger>
        </div>

        <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Panel
            title="Sales"
            description={
              orders
                ? `${money(revenue)} from ${orders} orders, ${Number(d.customers)} customers, ${money(aov)} average${best && series.length > 1 ? ` · best ${d.bucket === "month" ? "month" : "day"} ${best.label}` : ""}`
                : undefined
            }
            actions={
              pending + outForDelivery > 0 ? (
                <span className="text-[13px] text-fg-2">
                  {pending > 0 && <span className="text-warn">{pending} pending</span>}
                  {pending > 0 && outForDelivery > 0 && " · "}
                  {outForDelivery > 0 && `${outForDelivery} out for delivery`}
                </span>
              ) : undefined
            }
          >
            {orders ? (
              <TrendChart data={series} bucket={d.bucket} currency={currency} />
            ) : (
              <EmptyState title="No sales in this range" description="Pick a longer range to see the trend" />
            )}
          </Panel>

          <Panel
            title="Money on hand"
            description={season ? `Since ${season.name} began` : undefined}
            actions={
              <Link href="/admin/cashbook" className="focus-ring inline-flex items-center gap-1 rounded text-[13px] text-fg-3 hover:text-fg">
                Cash book <ArrowUpRight className="size-3.5" />
              </Link>
            }
          >
            {book ? (
              <Receipt>
                <Leader label="Cash in drawer" value={<Amount value={book.summary.balance.cash} currency={currency} />} />
                <Leader label="UPI and bank" value={<Amount value={book.summary.balance.upi} currency={currency} />} />
                <ReceiptRule />
                <Leader strong label="Together" value={<Amount value={book.summary.balance.cash + book.summary.balance.upi} currency={currency} className="text-accent" />} />
                <div className="mt-3 grid grid-cols-2 gap-3 border-t border-line pt-4 text-[13px]">
                  <div>
                    <p className="text-fg-3">In this season</p>
                    <Amount value={book.summary.totalIn.cash + book.summary.totalIn.upi} currency={currency} className="text-fg" />
                  </div>
                  <div>
                    <p className="text-fg-3">Out this season</p>
                    <Amount value={book.summary.totalOut.cash + book.summary.totalOut.upi} currency={currency} className="text-fg" />
                  </div>
                </div>
                {book.summary.untagged.count > 0 && (
                  <p className="mt-2 text-xs text-warn">
                    {book.summary.untagged.count} {book.summary.untagged.count === 1 ? "entry needs" : "entries need"} a cash or UPI tag
                  </p>
                )}
              </Receipt>
            ) : (
              <EmptyState
                className="py-6"
                title="Not tracking cash yet"
                description="Start a season in Settings with the cash and UPI you hold, and this shows what should be in the drawer and the account"
                action={
                  <Link href="/admin/settings#season" className="focus-ring rounded text-[13px] text-accent hover:underline">
                    Start a season
                  </Link>
                }
              />
            )}
          </Panel>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Panel title="How it was paid" description={rangeLabel}>
            <div className="flex flex-col gap-5">
              <MoneyMix mix={d.mix} currency={currency} />
              <div className="border-t border-line pt-4">
                <TypeSplit types={d.types} currency={currency} />
              </div>
              {(delivery.person !== 0 || delivery.shop !== 0) && (
                <Receipt className="border-t border-line pt-4">
                  <Leader label="Paid to delivery partners" value={<Amount value={delivery.person} currency={currency} />} />
                  <Leader label="Delivery kept by the shop" value={<Amount value={delivery.shop} currency={currency} />} tone={delivery.shop < 0 ? "danger" : undefined} />
                </Receipt>
              )}
            </div>
          </Panel>

          <Panel
            title="Best sellers"
            description="By sales, with units and margin"
            actions={
              <InsightTrigger lens={wholeRange} label="All products sold" className="inline-flex items-center gap-1 rounded text-[13px] text-fg-3 hover:text-fg">
                All <ArrowUpRight className="size-3.5" />
              </InsightTrigger>
            }
          >
            <ProductRanks items={d.top_products} currency={currency} limit={6} />
          </Panel>

          <Panel title="Top customers" description={rangeLabel} className="md:col-span-2 xl:col-span-1">
            <CustomerRanks items={d.top_customers} currency={currency} />
          </Panel>
        </div>

        <OrderCalendar data={calendar} today={today} currency={currency} />

        <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Panel
            title="Latest orders"
            flush
            actions={
              <Link href="/admin/orders" className="focus-ring inline-flex items-center gap-1 rounded text-[13px] text-fg-3 hover:text-fg">
                All orders <ArrowUpRight className="size-3.5" />
              </Link>
            }
          >
            {d.recent.length === 0 ? (
              <EmptyState title="No orders yet" />
            ) : (
              <ul className="mt-1 divide-y divide-line border-t border-line">
                {d.recent.map((o) => (
                  <li key={o.id}>
                    <Link
                      href={`/admin/orders/${o.id}`}
                      className="focus-ring grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-2.5 transition-colors hover:bg-surface-2 sm:grid-cols-[7.5rem_minmax(0,1fr)_7rem_6rem_6rem] sm:px-5"
                    >
                      <span className="font-mono text-[13px] text-fg-2">
                        {istDateString(o.created_at) === today ? formatTime(o.created_at) : new Date(o.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}
                        <span className="ml-2 text-fg-3 sm:hidden">{o.order_number}</span>
                      </span>
                      <span className="order-3 min-w-0 truncate text-sm text-fg sm:order-none">
                        {o.customer_name}
                        <span className="ml-2 hidden text-xs text-fg-3 sm:inline">{o.order_number}</span>
                      </span>
                      <span className="order-4 sm:order-none">
                        <OrderStatusBadge status={o.status} type={o.order_type} />
                      </span>
                      <span className="hidden text-xs sm:block">
                        {o.payment_status === "paid" ? <span className="text-fg-3">Paid</span> : <span className="text-warn">{o.payment_status === "partial" ? "Part paid" : "Unpaid"}</span>}
                      </span>
                      <span className="text-right text-sm">
                        <Amount value={Number(o.total_amount)} currency={currency} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <div className="flex min-w-0 flex-col gap-4">
          <Panel title="Sales by category" description="Click one for its best sellers">
            <CategoryPie
              data={d.categories.map((c) => ({ id: c.id, name: c.name, value: Number(c.value) }))}
              currency={currency}
              drill={{ since: sinceISO, until: untilISO, label: description }}
            />
          </Panel>
          <Panel
            title="Running low"
            description={d.low.length ? "Emptiest first" : undefined}
            actions={
              d.low_count > 0 ? (
                <InsightTrigger lens={{ kind: "low" }} label="All low stock" className="inline-flex items-center gap-1 rounded text-[13px] text-fg-3 hover:text-fg">
                  All {d.low_count} <ArrowUpRight className="size-3.5" />
                </InsightTrigger>
              ) : undefined
            }
          >
            {d.low.length === 0 ? (
              <p className="py-4 text-[13px] text-fg-3">Everything is above its minimum</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {d.low.map((p) => (
                  <li key={p.id} className="leader text-sm">
                    <Link href={`/admin/products/${p.id}`} className="leader-label text-fg-2 hover:text-fg">
                      {p.name}
                    </Link>
                    <span className={`leader-value ${p.stock <= 0 ? "text-danger" : "text-warn"}`}>{p.stock <= 0 ? "Out" : `${p.stock} left`}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          </div>
        </div>
      </Page>
    </InsightsProvider>
  );
}
