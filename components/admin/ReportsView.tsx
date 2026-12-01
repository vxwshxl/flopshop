"use client";

import { useCallback, useMemo, useState } from "react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell } from "recharts";
import Link from "next/link";
import { Download, ChevronRight } from "lucide-react";
import { CategoryPie } from "@/components/admin/CategoryPie";
import { CHART, compactNumber, tooltipStyle } from "@/components/admin/chart-theme";
import { Button } from "@/components/ui/button";
import { Panel, Stat, StatGrid, Leader, Receipt, ReceiptRule, Amount } from "@/components/admin/kit";
import { DataTable, DateRange, Segmented, type Column } from "@/components/admin/DataTable";
import { byText, byNum } from "@/lib/hooks/useTableControls";
import { formatCurrency, istDateString, paymentSplit } from "@/lib/utils/formatters";
import { distributeProfit } from "@/lib/utils/shareholders";
import { rootCategoryId } from "@/lib/utils/categories";
import { usePersistentState } from "@/lib/hooks/usePersistentState";
import type { CreditSources } from "@/lib/utils/income";
import { NO_CASH_DRIFT, type CashDrift } from "@/lib/utils/cash-drift";
import { MethodTransfers } from "@/components/admin/MethodTransfers";
import { CashDriftAlert } from "@/components/admin/CashDriftAlert";
import type { Category, MethodTransfer, Product, Purchase, SettingsMap, Shareholder } from "@/lib/types";

interface ReportOrder {
  id: string;
  status: string;
  order_type: "pickup" | "delivery";
  created_at: string;
  subtotal: number;
  total_amount: number;
  delivery_fee: number;
  delivery_person_earning: number;
  admin_delivery_earning: number;
  payment_method: string;
  paid_cash: number;
  paid_upi: number;
  order_items: {
    quantity: number;
    total_price: number;
    product_name: string;
    cost_price: number;
    product: { category_id: string | null } | null;
  }[];
}

const tabs = ["Sales", "Profit", "Inventory"] as const;
type Tab = (typeof tabs)[number];



export function ReportsView({
  orders,
  products,
  purchases,
  categories,
  settings,
  shareholders = [],
  cutoffById = {},
  carryById = {},
  transfers = [],
  creditSources = { byOrder: {}, fallback: { cash: 0, upi: 0, bank: 0, other: 1 } },
  cashDrift = NO_CASH_DRIFT,
  seasonStartDay = null,
}: {
  orders: ReportOrder[];
  products: Product[];
  purchases: Purchase[];
  categories: Category[];
  settings: SettingsMap;
  /** Active shareholder roster, used to break down the profit pool. */
  shareholders?: Shareholder[];
  /** Each shareholder's last settlement cutoff (id → ISO), for outstanding profit. */
  cutoffById?: Record<string, string | null>;
  /** Change each holder's last settlement left unpaid (id → amount), added on top. */
  carryById?: Record<string, number>;
  /** Manual income reclassifications between payment methods. */
  transfers?: MethodTransfer[];
  /** Funding mix behind each credit-paid order, for the "by source" view. */
  creditSources?: CreditSources;
  /** Cash paid out against UPI/bank-funded credit that no Income Transfer covers yet. */
  cashDrift?: CashDrift;
  /** Current season's first day (IST) — the default start of the range. */
  seasonStartDay?: string | null;
}) {
  const currency = settings.currency_symbol ?? "₹";
  const [tab, setTab] = useState<Tab>("Sales");
  // "paid" shows wallet spend as its own bucket (what the till saw); "source"
  // re-attributes it to the cash/UPI that funded the wallet in the first place.
  const [incomeView, setIncomeView] = usePersistentState<"paid" | "source">(
    "admin:reports:incomeView",
    "paid"
  );

  // Default the range to start at the very first sale on record (so it always
  // covers all history), falling back to 29 days ago when there are no orders.
  const [from, setFrom] = useState(() => {
    if (seasonStartDay) return seasonStartDay;
    let earliest = "";
    for (const o of orders) {
      const day = istDateString(o.created_at);
      if (!earliest || day < earliest) earliest = day;
    }
    if (earliest) return earliest;
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return istDateString(d);
  });
  // End the range at "today" in IST so the latest sales are always included.
  const [to, setTo] = useState(istDateString());

  const catName = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories]
  );
  const parentById = useMemo(
    () => new Map(categories.map((c) => [c.id, c.parent_id])),
    [categories]
  );
  /**
   * Sub-categories (Chips, Bread, Chocolates) roll up into their parent by
   * default, so "Sales by Category" reads as a handful of real lines instead of
   * splintering Snacks across four slices. Switch to Detailed to see the
   * sub-categories on their own.
   */
  const [catDepth, setCatDepth] = useState<"rollup" | "detailed">("rollup");
  const hasChildren = useMemo(() => categories.some((c) => c.parent_id), [categories]);

  const inRange = useCallback(
    (d: string) => {
      const day = istDateString(d);
      return day >= from && day <= to;
    },
    [from, to]
  );

  const validOrders = useMemo(
    () => orders.filter((o) => o.status !== "cancelled" && inRange(o.created_at)),
    [orders, inRange]
  );
  const rangePurchases = useMemo(
    () => purchases.filter((p) => inRange(p.purchase_date)),
    [purchases, inRange]
  );

  // ---- Sales metrics ----
  const totalRevenue = validOrders.reduce((s, o) => s + Number(o.total_amount), 0);
  const totalItems = validOrders.reduce(
    (s, o) => s + o.order_items.reduce((a, it) => a + it.quantity, 0),
    0
  );
  const aov = validOrders.length ? totalRevenue / validOrders.length : 0;

  // Income by payment method — split orders contribute to both cash & UPI, then
  // manual transfers (within range) reclassify amounts between methods.
  //
  // `bySource` is the same total, except wallet spend is pushed back onto the
  // cash/UPI that funded that wallet. Top-ups are never booked as income when
  // they happen (only when spent), so this reclassifies rather than double-counts.
  const { income, incomeBySource } = useMemo(() => {
    const paid = { cash: 0, upi: 0, bank: 0, credit: 0, other: 0 };
    const source = { cash: 0, upi: 0, bank: 0, credit: 0, other: 0 };

    for (const o of validOrders) {
      const s = paymentSplit(o);
      for (const acc of [paid, source]) {
        acc.cash += s.cash;
        acc.upi += s.upi;
        acc.bank += s.bank;
        acc.other += s.other;
      }
      paid.credit += s.credit;
      if (s.credit > 0) {
        const mix = creditSources.byOrder[o.id] ?? creditSources.fallback;
        source.cash += s.credit * mix.cash;
        source.upi += s.credit * mix.upi;
        source.bank += s.credit * mix.bank;
        source.other += s.credit * mix.other;
      }
    }

    for (const t of transfers) {
      if (!inRange(t.date)) continue;
      for (const leg of t.legs ?? []) {
        if (leg.method in paid) {
          paid[leg.method] += Number(leg.delta);
          source[leg.method] += Number(leg.delta);
        }
      }
    }
    return { income: paid, incomeBySource: source };
  }, [validOrders, transfers, inRange, creditSources]);

  const shownIncome = incomeView === "source" ? incomeBySource : income;

  const dailySeries = useMemo(() => {
    const map = new Map<string, { revenue: number; orders: number }>();
    validOrders.forEach((o) => {
      const key = istDateString(o.created_at);
      const e = map.get(key) ?? { revenue: 0, orders: 0 };
      e.revenue += Number(o.total_amount);
      e.orders += 1;
      map.set(key, e);
    });
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => ({ date: date.slice(5), ...v }));
  }, [validOrders]);

  const productAgg = useMemo(() => {
    const map = new Map<string, { name: string; qty: number; revenue: number; cost: number }>();
    validOrders.forEach((o) =>
      o.order_items.forEach((it) => {
        const e = map.get(it.product_name) ?? { name: it.product_name, qty: 0, revenue: 0, cost: 0 };
        e.qty += it.quantity;
        e.revenue += Number(it.total_price);
        e.cost += it.quantity * Number(it.cost_price ?? 0);
        map.set(it.product_name, e);
      })
    );
    return Array.from(map.values());
  }, [validOrders]);

  const topProducts = [...productAgg].sort((a, b) => b.qty - a.qty).slice(0, 8);

  const categoryAgg = useMemo(() => {
    const map = new Map<string, number>();
    validOrders.forEach((o) =>
      o.order_items.forEach((it) => {
        const own = it.product?.category_id ?? "other";
        // Attribution stays one-per-line (a line is counted once), so revenue
        // never double-counts however many categories the product also sits in.
        const id = catDepth === "rollup" && own !== "other" ? rootCategoryId(own, parentById) : own;
        map.set(id, (map.get(id) ?? 0) + Number(it.total_price));
      })
    );
    return Array.from(map.entries())
      .map(([id, value]) => ({ name: catName.get(id) ?? "Other", value }))
      .sort((a, b) => b.value - a.value);
  }, [validOrders, catName, parentById, catDepth]);

  // ---- Profit metrics ----
  const productRevenue = validOrders.reduce((s, o) => s + Number(o.subtotal), 0);
  const cogs = productAgg.reduce((s, p) => s + p.cost, 0);
  const grossProfit = productRevenue - cogs;
  const purchaseCost = rangePurchases.reduce((s, p) => s + Number(p.total_cost), 0);
  const deliveryTotals = validOrders.reduce(
    (acc, o) => {
      acc.fee += Number(o.delivery_fee);
      acc.person += Number(o.delivery_person_earning);
      acc.admin += Number(o.admin_delivery_earning);
      return acc;
    },
    { fee: 0, person: 0, admin: 0 }
  );
  // Shareholder profit pool — item margin + the shop's delivery share, owned in
  // full by the shareholders. After a settlement, only orders created since its
  // cutoff count, so the card reflects the OUTSTANDING (unsettled) balance.
  const profitSplit = distributeProfit(validOrders, shareholders, cutoffById, carryById);
  const profitPool = profitSplit.reduce((s, d) => s + d.amount, 0);
  const netProfit = grossProfit + deliveryTotals.admin;

  // Profit/Loss per product — searchable, sortable, paginated.
  const profitRows = useMemo(
    () => productAgg.map((p) => ({ ...p, profit: p.revenue - p.cost })),
    [productAgg]
  );

  // ---- Inventory ----
  const stockValue = products.reduce((s, p) => s + p.current_stock * Number(p.cost_price), 0);
  const lowStock = products.filter((p) => p.current_stock <= p.minimum_stock);

  // Current stock levels — searchable, sortable, paginated.
  const stockRows = useMemo(
    () =>
      products.map((p) => ({
        id: p.id,
        name: p.name,
        stock: p.current_stock,
        min: p.minimum_stock,
        cost: Number(p.cost_price),
        value: p.current_stock * Number(p.cost_price),
      })),
    [products]
  );

  function exportCSV() {
    const rows = [
      ["Date", "Orders", "Revenue"],
      ...dailySeries.map((d) => [d.date, String(d.orders), String(d.revenue)]),
    ];
    const csv = rows.map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `flopshop-sales-${from}_to_${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const bestDay = dailySeries.reduce((m, d) => Math.max(m, d.revenue), 0);
  const incomeRows = [
    { name: "Cash", value: shownIncome.cash },
    { name: "UPI", value: shownIncome.upi },
    { name: "Wallet credit", value: shownIncome.credit },
    { name: "Bank transfer", value: shownIncome.bank },
    { name: "Other", value: shownIncome.other },
  ].filter((r) => r.value > 0.004);

  const profitCols: Column<(typeof profitRows)[number]>[] = [
    { key: "name", header: "Product", sort: byText((p) => p.name), mobile: "title", cell: (p) => <span className="text-fg">{p.name}</span> },
    { key: "qty", header: "Sold", align: "right", sort: byNum((p) => p.qty), defaultDir: "desc", mobile: "meta", mobileLabel: "Sold", cell: (p) => <span className="font-mono text-fg-2">{p.qty}</span> },
    { key: "revenue", header: "Revenue", align: "right", sort: byNum((p) => p.revenue), defaultDir: "desc", mobile: "meta", mobileLabel: "Revenue", cell: (p) => <Amount value={p.revenue} currency={currency} className="text-fg-2" /> },
    { key: "cost", header: "Cost", align: "right", sort: byNum((p) => p.cost), defaultDir: "desc", hideBelow: "lg", mobile: false, cell: (p) => <Amount value={p.cost} currency={currency} className="text-fg-3" /> },
    {
      key: "profit",
      header: "Profit",
      align: "right",
      sort: byNum((p) => p.profit),
      defaultDir: "desc",
      mobile: "value",
      cell: (p) => <Amount value={p.profit} currency={currency} className={p.profit < 0 ? "text-danger" : "text-fg"} />,
    },
  ];
  const stockCols: Column<(typeof stockRows)[number]>[] = [
    { key: "name", header: "Product", sort: byText((p) => p.name), mobile: "title", cell: (p) => <span className="text-fg">{p.name}</span> },
    {
      key: "stock",
      header: "Stock",
      align: "right",
      sort: byNum((p) => p.stock),
      defaultDir: "desc",
      mobile: "meta",
      mobileLabel: "Stock",
      cell: (p) => <span className={`font-mono ${p.stock <= 0 ? "text-danger" : p.stock <= p.min ? "text-warn" : "text-fg"}`}>{p.stock}</span>,
    },
    { key: "min", header: "Minimum", align: "right", sort: byNum((p) => p.min), defaultDir: "desc", hideBelow: "lg", mobile: false, cell: (p) => <span className="font-mono text-fg-3">{p.min}</span> },
    { key: "cost", header: "Unit cost", align: "right", sort: byNum((p) => p.cost), defaultDir: "desc", hideBelow: "lg", mobile: false, cell: (p) => <Amount value={p.cost} currency={currency} className="text-fg-2" /> },
    { key: "value", header: "Value", align: "right", sort: byNum((p) => p.value), defaultDir: "desc", mobile: "value", cell: (p) => <Amount value={p.value} currency={currency} /> },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Segmented value={tab} onChange={setTab} options={tabs.map((t) => ({ value: t, label: t }))} />
        <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
      </div>

      {tab === "Sales" && (
        <>
          <StatGrid cols={4}>
            <Stat label="Revenue" value={formatCurrency(Math.round(totalRevenue), currency)} hint={`${validOrders.length} orders`} emphasis />
            <Stat label="Average order" value={formatCurrency(Math.round(aov), currency)} />
            <Stat label="Items sold" value={totalItems.toLocaleString("en-IN")} />
            <Stat label="Cash and UPI in" value={formatCurrency(Math.round(income.cash + income.upi), currency)} hint={`${formatCurrency(Math.round(income.credit), currency)} paid from wallets`} />
          </StatGrid>

          <CashDriftAlert drift={cashDrift} currency={currency} />

          <Panel
            title="Daily sales"
            description={bestDay > 0 ? `Best day ${formatCurrency(bestDay, currency)}` : undefined}
            actions={
              <Button size="sm" variant="outline" onClick={exportCSV}>
                <Download /> CSV
              </Button>
            }
          >
            {dailySeries.length === 0 ? (
              <p className="py-10 text-center text-[13px] text-fg-3">No sales in this range</p>
            ) : (
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={dailySeries} margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
                  <CartesianGrid stroke={CHART.grid} vertical={false} />
                  <XAxis dataKey="date" tick={{ fill: CHART.axis, fontSize: 11, fontFamily: CHART.font }} axisLine={false} tickLine={false} minTickGap={16} />
                  <YAxis tick={{ fill: CHART.axis, fontSize: 11, fontFamily: CHART.font }} axisLine={false} tickLine={false} tickFormatter={compactNumber} width={44} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "rgba(255,255,255,0.04)" }} formatter={(v) => [formatCurrency(Number(v), currency), "Revenue"]} />
                  <Bar dataKey="revenue" radius={[3, 3, 0, 0]} maxBarSize={28}>
                    {dailySeries.map((d) => (
                      <Cell key={d.date} fill={d.revenue === bestDay ? CHART.accent : "#4a4a51"} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </Panel>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel
              title="Income by method"
              description={incomeView === "source" ? "Wallet spend counted against the cash or UPI that funded it" : "As each order was paid"}
              actions={
                <Segmented
                  size="sm"
                  value={incomeView}
                  onChange={setIncomeView}
                  options={[
                    { value: "paid", label: "As paid" },
                    { value: "source", label: "By source" },
                  ]}
                />
              }
            >
              {incomeRows.length === 0 ? (
                <p className="py-8 text-center text-[13px] text-fg-3">No income in this range</p>
              ) : (
                <CategoryPie data={incomeRows} currency={currency} />
              )}
            </Panel>
            <Panel
              title="Sales by category"
              actions={
                hasChildren ? (
                  <Segmented
                    size="sm"
                    value={catDepth}
                    onChange={setCatDepth}
                    options={[
                      { value: "rollup", label: "Grouped" },
                      { value: "detailed", label: "Detailed" },
                    ]}
                  />
                ) : undefined
              }
            >
              <CategoryPie data={categoryAgg} currency={currency} />
            </Panel>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Best sellers" description="By units sold">
              {topProducts.length === 0 ? (
                <p className="py-8 text-center text-[13px] text-fg-3">No sales in this range</p>
              ) : (
                <ol className="flex flex-col gap-2">
                  {topProducts.map((p, i) => (
                    <li key={p.name} className="leader text-sm text-fg-2">
                      <span className="leader-label">
                        <span className="mr-2 font-mono text-xs text-fg-3">{i + 1}</span>
                        {p.name}
                      </span>
                      <span className="leader-value text-fg">
                        {p.qty} <span className="text-fg-3">· {formatCurrency(p.revenue, currency)}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </Panel>
            <MethodTransfers transfers={transfers} currency={currency} />
          </div>
        </>
      )}

      {tab === "Profit" && (
        <>
          <StatGrid cols={4}>
            <Stat label="Net profit" value={formatCurrency(Math.round(netProfit), currency)} hint="Item margin plus the shop's delivery share" emphasis />
            <Stat label="Gross profit" value={formatCurrency(Math.round(grossProfit), currency)} hint="Product revenue minus cost" />
            <Stat label="Product revenue" value={formatCurrency(Math.round(productRevenue), currency)} />
            <Stat label="Cost of goods sold" value={formatCurrency(Math.round(cogs), currency)} />
          </StatGrid>

          <div className="grid gap-4 lg:grid-cols-3">
            <Panel title="Profit">
              <Receipt>
                <Leader label="Product revenue" value={<Amount value={productRevenue} currency={currency} />} />
                <Leader label="Cost of goods" value={<Amount value={-cogs} currency={currency} />} />
                <ReceiptRule />
                <Leader label="Gross profit" value={<Amount value={grossProfit} currency={currency} />} />
                <Leader label="Shop's delivery share" value={<Amount value={deliveryTotals.admin} currency={currency} />} tone={deliveryTotals.admin < 0 ? "danger" : undefined} />
                <ReceiptRule />
                <Leader strong label="Net profit" value={<Amount value={netProfit} currency={currency} />} />
              </Receipt>
            </Panel>
            <Panel title="Delivery">
              <Receipt>
                <Leader label="Fees charged" value={<Amount value={deliveryTotals.fee} currency={currency} />} />
                <Leader label="Paid to partners" value={<Amount value={deliveryTotals.person} currency={currency} />} />
                <Leader strong label="Shop keeps" value={<Amount value={deliveryTotals.admin} currency={currency} />} />
              </Receipt>
              <p className="mt-4 text-xs text-fg-3">
                Stock bought in this range: <Amount value={purchaseCost} currency={currency} className="text-fg-2" /> over {rangePurchases.length} lines
              </p>
            </Panel>
            <Panel
              title="Owed to shareholders"
              actions={
                <Link href="/admin/shareholders" className="inline-flex items-center gap-1 text-[13px] text-fg-3 hover:text-fg">
                  Pay out <ChevronRight className="size-3.5" />
                </Link>
              }
            >
              <Receipt>
                {profitSplit.map((sh) => (
                  <Leader key={sh.id} label={`${sh.name} · ${Number(sh.share_percent)}%`} value={<Amount value={sh.amount} currency={currency} />} />
                ))}
                <ReceiptRule />
                <Leader strong label="Unpaid profit" value={<Amount value={profitPool} currency={currency} />} />
              </Receipt>
            </Panel>
          </div>

          <DataTable
            rows={profitRows}
            columns={profitCols}
            rowKey={(p) => p.name}
            persistKey="admin:reports:profit"
            initialSort="profit"
            initialDir="desc"
            search={{ fields: (p) => [p.name], placeholder: "Search products" }}
            header={<div className="px-4 pt-4 text-[15px] font-medium text-fg sm:px-5">Profit by product</div>}
          />
        </>
      )}

      {tab === "Inventory" && (
        <>
          <StatGrid cols={3}>
            <Stat label="Stock value" value={formatCurrency(Math.round(stockValue), currency)} hint="At cost" emphasis />
            <Stat label="Products" value={products.length} />
            <Stat label="At or below minimum" value={lowStock.length} tone={lowStock.length ? "warn" : undefined} href="/admin/products?stock=low" />
          </StatGrid>
          <DataTable
            rows={stockRows}
            columns={stockCols}
            rowKey={(p) => p.id}
            rowHref={(p) => `/admin/products/${p.id}`}
            persistKey="admin:reports:stock"
            initialSort="value"
            initialDir="desc"
            search={{ fields: (p) => [p.name], placeholder: "Search products" }}
            header={<div className="px-4 pt-4 text-[15px] font-medium text-fg sm:px-5">Stock levels</div>}
          />
        </>
      )}
    </div>
  );
}
