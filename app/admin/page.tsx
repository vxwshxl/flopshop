import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentSeason, getSettings } from "@/lib/supabase/queries";
import { loadCashSummary } from "@/lib/server/cashbook";
import { Page, PageHeader, Panel, Stat, StatGrid, Leader, Receipt, ReceiptRule, Amount, EmptyState } from "@/components/admin/kit";
import { RevenueChart } from "@/components/admin/DashboardCharts";
import { CategoryPie } from "@/components/admin/CategoryPie";
import { DashboardRangeSelect } from "@/components/admin/DashboardRangeSelect";
import { DASHBOARD_RANGES, type DashboardRange } from "@/lib/constants/dashboard";
import { OrderStatusBadge } from "@/components/store/OrderStatusBadge";
import { formatCurrency, formatDate, formatTime, getISTTimeBounds, toISTDate, istDateString } from "@/lib/utils/formatters";
import type { OrderStatus, OrderType } from "@/lib/types";

export const dynamic = "force-dynamic";

interface DashData {
  bucket: "day" | "month";
  first: string | null;
  revenue: number;
  orders: number;
  pending: number;
  out: number;
  partner: number;
  shop: number;
  series: { t: string; revenue: number; orders: number }[];
  categories: { name: string; value: number }[];
  dues: number;
  wallet_debt: number;
  active_products: number;
  low_count: number;
  low: { id: string; name: string; stock: number }[];
  recent: { id: string; order_number: string; customer_name: string; order_type: OrderType; status: OrderStatus; total_amount: number; created_at: string; payment_status: string }[];
}

/** Fill the gaps between buckets so the line doesn't skip empty days or months. */
function fillSeries(d: DashData, start: Date, end: Date) {
  const byKey = new Map(d.series.map((p) => [p.t.slice(0, d.bucket === "month" ? 7 : 10), p]));
  const out: { date: string; revenue: number; orders: number }[] = [];
  const c = toISTDate(start);
  const stop = toISTDate(end);
  if (d.bucket === "month") {
    c.setDate(1);
    for (; c <= stop; c.setMonth(c.getMonth() + 1)) {
      const key = `${c.getFullYear()}-${String(c.getMonth() + 1).padStart(2, "0")}`;
      const p = byKey.get(key);
      out.push({ date: c.toLocaleDateString("en-IN", { month: "short", year: "2-digit" }), revenue: Number(p?.revenue ?? 0), orders: Number(p?.orders ?? 0) });
    }
  } else {
    for (; c <= stop; c.setDate(c.getDate() + 1)) {
      const key = `${c.getFullYear()}-${String(c.getMonth() + 1).padStart(2, "0")}-${String(c.getDate()).padStart(2, "0")}`;
      const p = byKey.get(key);
      out.push({ date: c.toLocaleDateString("en-IN", { day: "2-digit", month: "short" }), revenue: Number(p?.revenue ?? 0), orders: Number(p?.orders ?? 0) });
    }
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

  const [{ data, error }, book] = await Promise.all([
    supabase.rpc("admin_dashboard", { p_since: bounds?.since.toISOString() ?? null, p_until: bounds?.until.toISOString() ?? null }),
    season ? loadCashSummary(season.started_at) : Promise.resolve(null),
  ]);
  if (error) throw new Error(error.message);
  const d = data as DashData;
  const revenue = Number(d.revenue);
  const aov = d.orders ? revenue / d.orders : 0;
  const start = bounds?.since ?? (d.first ? new Date(d.first) : new Date());
  const series = fillSeries(d, start, bounds?.until ?? new Date());
  const delivery = { person: Number(d.partner), shop: Number(d.shop) };
  const lowStock = d.low;
  const byCategory = d.categories.map((c) => ({ name: c.name, value: Number(c.value) }));
  const recent = d.recent;
  const dues = Number(d.dues);
  const walletDebt = Number(d.wallet_debt);
  const live = { length: Number(d.orders) };
  const pending = Number(d.pending);
  const outForDelivery = Number(d.out);

  const today = istDateString();

  return (
    <Page>
      <PageHeader
        title="Dashboard"
        description={
          !bounds
            ? d.first
              ? `Everything since ${formatDate(d.first)}`
              : "Everything so far"
            : range === "season" && season
              ? `${season.name}, since ${formatDate(season.started_at)}`
              : range === "today" || range === "yesterday"
                ? formatDate(bounds.since)
                : `${formatDate(bounds.since)} to today`
        }
        actions={<DashboardRangeSelect value={range} hasSeason={!!season} fallback={fallback} />}
      />

      <StatGrid cols={4}>
        <Stat label="Revenue" value={formatCurrency(Math.round(revenue), currency)} hint={`${live.length} orders`} emphasis />
        <Stat label="Average order" value={formatCurrency(Math.round(aov), currency)} hint={rangeLabel} />
        <Stat
          label="To collect"
          value={formatCurrency(Math.round(dues), currency)}
          hint={walletDebt > 0 ? `+ ${formatCurrency(Math.round(walletDebt), currency)} wallet debt` : "Unpaid and part-paid orders"}
          tone={dues > 0 ? "warn" : undefined}
          href="/admin/orders?pay=unsettled"
        />
        <Stat
          label="Low stock"
          value={d.low_count}
          hint={`of ${d.active_products} active products`}
          tone={d.low_count ? "danger" : undefined}
          href="/admin/products?stock=low"
        />
      </StatGrid>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel
          title="Revenue"
          description={`${formatCurrency(Math.round(revenue), currency)} across ${live.length} orders`}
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
          {live.length ? (
            <RevenueChart data={series} currency={currency} />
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
          {recent.length === 0 ? (
            <EmptyState title="No orders yet" />
          ) : (
            <ul className="mt-1 divide-y divide-line border-t border-line">
              {recent.map((o) => (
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

        <Panel title="Sales by category" description={rangeLabel}>
          <CategoryPie data={byCategory} currency={currency} />
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Running low"
          description={lowStock.length ? "At or below each product's minimum" : undefined}
          actions={
            lowStock.length > 0 ? (
              <Link href="/admin/purchases/new" className="focus-ring inline-flex items-center gap-1 rounded text-[13px] text-fg-3 hover:text-fg">
                Restock <ArrowUpRight className="size-3.5" />
              </Link>
            ) : undefined
          }
        >
          {lowStock.length === 0 ? (
            <p className="py-4 text-[13px] text-fg-3">Everything is above its minimum</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {lowStock.map((p) => (
                <li key={p.id} className="leader text-sm">
                  <Link href={`/admin/products/${p.id}`} className="leader-label text-fg-2 hover:text-fg">
                    {p.name}
                  </Link>
                  <span className={`leader-value ${p.stock <= 0 ? "text-danger" : "text-warn"}`}>
                    {p.stock} left
                  </span>
                </li>
              ))}
              {d.low_count > 8 && (
                <li className="pt-1 text-xs text-fg-3">
                  <Link href="/admin/products?stock=low" className="hover:text-fg">
                    {d.low_count - 8} more
                  </Link>
                </li>
              )}
            </ul>
          )}
        </Panel>

        <Panel title="Delivery earnings" description={rangeLabel}>
          <Receipt>
            <Leader label="Paid to delivery partners" value={<Amount value={delivery.person} currency={currency} />} />
            <Leader
              label="Kept by the shop"
              value={<Amount value={delivery.shop} currency={currency} />}
              tone={delivery.shop < 0 ? "danger" : undefined}
            />
            {delivery.shop < 0 && (
              <p className="text-xs text-fg-3">Negative while free delivery runs: the shop still pays the partner&apos;s share</p>
            )}
          </Receipt>
        </Panel>
      </div>
    </Page>
  );
}
