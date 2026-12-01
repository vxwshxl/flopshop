import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { getCurrentSeason, getSettings } from "@/lib/supabase/queries";
import { loadCashBook } from "@/lib/server/cashbook";
import { Page, PageHeader, Panel, Stat, StatGrid, Leader, Receipt, ReceiptRule, Amount, EmptyState } from "@/components/admin/kit";
import { RevenueChart } from "@/components/admin/DashboardCharts";
import { CategoryPie } from "@/components/admin/CategoryPie";
import { DashboardRangeSelect } from "@/components/admin/DashboardRangeSelect";
import { DASHBOARD_RANGES, type DashboardRange } from "@/lib/constants/dashboard";
import { OrderStatusBadge } from "@/components/store/OrderStatusBadge";
import { formatCurrency, formatDate, formatTime, getISTTimeBounds, toISTDate, istDateString } from "@/lib/utils/formatters";
import { rootCategoryId } from "@/lib/utils/categories";
import type { OrderStatus, OrderType } from "@/lib/types";

export const dynamic = "force-dynamic";

/** Only what the figures, the revenue series and the category list read. */
interface DashOrder {
  status: string;
  total_amount: number;
  created_at: string;
  delivery_person_earning: number;
  admin_delivery_earning: number;
  order_items: { total_price: number; product: { category_id: string | null } | null }[];
}

interface RecentOrder {
  id: string;
  order_number: string;
  customer_name: string;
  order_type: OrderType;
  status: OrderStatus;
  total_amount: number;
  created_at: string;
  payment_status: string;
}

export default async function AdminDashboard({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const supabase = await createClient();
  const [sp, settings, season] = await Promise.all([searchParams, getSettings(), getCurrentSeason()]);
  const fallback: DashboardRange = season ? "season" : "month";
  const asked = sp.range ?? "";
  const range: DashboardRange =
    asked in DASHBOARD_RANGES && (asked !== "season" || season) ? (asked as DashboardRange) : fallback;
  const { label: rangeLabel, days: rangeDays, offsetDays } = DASHBOARD_RANGES[range];

  const bounds =
    range === "season" && season
      ? { since: new Date(season.started_at), until: new Date() }
      : getISTTimeBounds(rangeDays, offsetDays ?? 0);
  const sinceISO = bounds.since.toISOString();
  const untilISO = bounds.until.toISOString();
  const currency = settings.currency_symbol ?? "₹";

  const [orders, { data: recentRaw }, { data: products }, { data: categories }, { data: owing }, { data: debts }, book] =
    await Promise.all([
      fetchAllRows<DashOrder>((from, to) =>
        supabase
          .from("orders")
          .select(
            "status, total_amount, created_at, delivery_person_earning, admin_delivery_earning, order_items(total_price, product:products(category_id))"
          )
          .gte("created_at", sinceISO)
          .lt("created_at", untilISO)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to)
      ),
      supabase
        .from("orders")
        .select("id, order_number, customer_name, order_type, status, total_amount, created_at, payment_status")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(8),
      supabase.from("products").select("id, name, current_stock, minimum_stock").eq("is_active", true),
      supabase.from("categories").select("id, name, parent_id"),
      // Money still owed on orders — independent of the range.
      supabase
        .from("orders")
        .select("total_amount, amount_paid")
        .neq("status", "cancelled")
        .in("payment_status", ["pending", "partial"]),
      supabase.from("wallets").select("balance").lt("balance", 0),
      season ? loadCashBook(season.started_at) : Promise.resolve(null),
    ]);

  const productList = (products as { id: string; name: string; current_stock: number; minimum_stock: number }[] | null) ?? [];
  const cats = (categories as { id: string; name: string; parent_id: string | null }[] | null) ?? [];
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  const parentById = new Map(cats.map((c) => [c.id, c.parent_id]));
  const recent = (recentRaw as RecentOrder[] | null) ?? [];

  const live = orders.filter((o) => o.status !== "cancelled");
  const revenue = live.reduce((s, o) => s + Number(o.total_amount), 0);
  const aov = live.length ? revenue / live.length : 0;
  const pending = orders.filter((o) => o.status === "pending").length;
  const outForDelivery = orders.filter((o) => o.status === "out_for_delivery").length;
  const lowStock = productList
    .filter((p) => p.current_stock <= p.minimum_stock)
    .sort((a, b) => a.current_stock - b.current_stock);
  const dues = ((owing as { total_amount: number; amount_paid: number | null }[] | null) ?? []).reduce(
    (s, o) => s + Math.max(Number(o.total_amount) - Number(o.amount_paid ?? 0), 0),
    0
  );
  const walletDebt = ((debts as { balance: number }[] | null) ?? []).reduce((s, w) => s - Number(w.balance), 0);
  const delivery = live.reduce(
    (acc, o) => ({ person: acc.person + Number(o.delivery_person_earning), shop: acc.shop + Number(o.admin_delivery_earning) }),
    { person: 0, shop: 0 }
  );

  // ── Revenue series: days for short ranges, months for long ones ──────────
  const points = live.map((o) => ({ ist: toISTDate(o.created_at), amount: Number(o.total_amount) }));
  let chartStart = bounds.since;
  if (range === "all") {
    if (points.length) {
      const oldest = new Date(points[points.length - 1].ist);
      oldest.setHours(0, 0, 0, 0);
      chartStart = new Date(Date.UTC(oldest.getFullYear(), oldest.getMonth(), oldest.getDate()) - 5.5 * 3600 * 1000);
    } else chartStart = new Date();
  }
  const spanDays = Math.max(1, Math.ceil((bounds.until.getTime() - chartStart.getTime()) / 86_400_000));
  const bucket = new Map<string, { revenue: number; orders: number }>();
  const add = (k: string, amount: number) => {
    const b = bucket.get(k) ?? { revenue: 0, orders: 0 };
    b.revenue += amount;
    b.orders += 1;
    bucket.set(k, b);
  };
  const series: { date: string; revenue: number; orders: number }[] = [];
  if (spanDays > 62) {
    const mk = (d: Date) => `${d.getFullYear()}-${d.getMonth()}`;
    points.forEach((p) => add(mk(p.ist), p.amount));
    const c = toISTDate(chartStart);
    c.setDate(1);
    const end = toISTDate(bounds.until);
    end.setDate(1);
    for (; c <= end; c.setMonth(c.getMonth() + 1))
      series.push({ date: c.toLocaleDateString("en-IN", { month: "short", year: "2-digit" }), revenue: 0, orders: 0, ...bucket.get(mk(c)) });
  } else {
    points.forEach((p) => add(p.ist.toDateString(), p.amount));
    const end = toISTDate(new Date(bounds.until.getTime() - 1));
    for (const d = toISTDate(chartStart); d <= end; d.setDate(d.getDate() + 1))
      series.push({ date: d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" }), revenue: 0, orders: 0, ...bucket.get(d.toDateString()) });
  }

  // ── Sales by top-level category ──────────────────────────────────────────
  const catTotals = new Map<string, number>();
  live.forEach((o) =>
    o.order_items?.forEach((it) => {
      const own = it.product?.category_id;
      const id = own ? rootCategoryId(own, parentById) : "none";
      catTotals.set(id, (catTotals.get(id) ?? 0) + Number(it.total_price));
    })
  );
  const byCategory = [...catTotals.entries()]
    .map(([id, value]) => ({ name: catName.get(id) ?? "Uncategorised", value }))
    .sort((a, b) => b.value - a.value);

  const today = istDateString();

  return (
    <Page>
      <PageHeader
        title="Dashboard"
        description={
          range === "season" && season
            ? `${season.name}, since ${formatDate(season.started_at)}`
            : range === "today" || range === "yesterday"
              ? formatDate(bounds.since)
              : range === "all"
                ? "Everything since the shop opened"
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
          value={lowStock.length}
          hint={`of ${productList.length} active products`}
          tone={lowStock.length ? "danger" : undefined}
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
              {lowStock.slice(0, 8).map((p) => (
                <li key={p.id} className="leader text-sm">
                  <Link href={`/admin/products/${p.id}`} className="leader-label text-fg-2 hover:text-fg">
                    {p.name}
                  </Link>
                  <span className={`leader-value ${p.current_stock <= 0 ? "text-danger" : "text-warn"}`}>
                    {p.current_stock} left
                  </span>
                </li>
              ))}
              {lowStock.length > 8 && (
                <li className="pt-1 text-xs text-fg-3">
                  <Link href="/admin/products?stock=low" className="hover:text-fg">
                    {lowStock.length - 8} more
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
