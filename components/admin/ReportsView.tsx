"use client";

import { useMemo } from "react";
import Link from "next/link";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell } from "recharts";
import { ChevronRight, Download } from "lucide-react";
import { CategoryPie } from "@/components/admin/CategoryPie";
import { CHART, compactNumber, tooltipStyle } from "@/components/admin/chart-theme";
import { Button } from "@/components/ui/button";
import { Panel, Stat, StatGrid, Leader, Receipt, ReceiptRule, Amount } from "@/components/admin/kit";
import { DataTable, DateRange, Segmented, type Column } from "@/components/admin/DataTable";
import { byText, byNum } from "@/lib/hooks/useTableControls";
import { usePersistentState } from "@/lib/hooks/usePersistentState";
import { useUrlParams } from "@/lib/hooks/useUrlParams";
import { formatCurrency, istDateString } from "@/lib/utils/formatters";
import { MethodTransfers } from "@/components/admin/MethodTransfers";
import { CashDriftAlert } from "@/components/admin/CashDriftAlert";
import type { CashDrift } from "@/lib/utils/cash-drift";
import type { MethodTransfer, Product, SettingsMap } from "@/lib/types";

/** What admin_report returns for a range. */
export interface ReportData {
  orders: number;
  revenue: number;
  items: number;
  product_revenue: number;
  cogs: number;
  fee: number;
  partner: number;
  shop: number;
  income: { cash: number; upi: number; bank: number; credit: number; other: number };
  daily: { date: string; revenue: number; orders: number }[];
  cat_rollup: { name: string; value: number }[];
  cat_detail: { name: string; value: number }[];
  products: { name: string; qty: number; revenue: number; cost: number }[];
  purchase_cost: number;
  purchase_lines: number;
  first_day: string | null;
}

const tabs = ["Sales", "Profit", "Inventory"] as const;
type Tab = (typeof tabs)[number];
type StockRow = Pick<Product, "id" | "name" | "current_stock" | "minimum_stock" | "cost_price">;

export function ReportsView({
  report,
  from,
  to,
  seasonStartDay,
  settings,
  bySource,
  split,
  products,
  transfers,
  cashDrift,
}: {
  report: ReportData;
  from: string;
  to: string;
  seasonStartDay: string | null;
  settings: SettingsMap;
  bySource: { cash: number; upi: number; bank: number; other: number };
  split: { id: string; name: string; share_percent: number; amount: number }[];
  products: StockRow[];
  transfers: MethodTransfer[];
  cashDrift: CashDrift;
}) {
  const currency = settings.currency_symbol ?? "₹";
  const url = useUrlParams();
  const [tab, setTab] = usePersistentState<Tab>("admin:reports:tab", "Sales");
  const [incomeView, setIncomeView] = usePersistentState<"paid" | "source">("admin:reports:incomeView", "paid");
  const [catDepth, setCatDepth] = usePersistentState<"rollup" | "detailed">("admin:reports:catDepth", "rollup");

  const n = (v: unknown) => Number(v) || 0;
  const revenue = n(report.revenue);
  const income = {
    cash: n(report.income.cash),
    upi: n(report.income.upi),
    bank: n(report.income.bank),
    credit: n(report.income.credit),
    other: n(report.income.other),
  };
  const shown =
    incomeView === "source"
      ? { cash: income.cash + bySource.cash, upi: income.upi + bySource.upi, credit: 0, bank: income.bank + bySource.bank, other: income.other + bySource.other }
      : income;
  const incomeRows = [
    { name: "Cash", value: shown.cash },
    { name: "UPI", value: shown.upi },
    { name: "Wallet credit", value: shown.credit },
    { name: "Bank transfer", value: shown.bank },
    { name: "Other", value: shown.other },
  ].filter((r) => r.value > 0.004);

  const daily = useMemo(() => report.daily.map((d) => ({ date: d.date.slice(5), revenue: n(d.revenue), orders: n(d.orders) })), [report.daily]);
  const bestDay = daily.reduce((m, d) => Math.max(m, d.revenue), 0);
  const productRows = useMemo(
    () => report.products.map((p) => ({ name: p.name, qty: n(p.qty), revenue: n(p.revenue), cost: n(p.cost), profit: n(p.revenue) - n(p.cost) })),
    [report.products]
  );
  const topProducts = [...productRows].sort((a, b) => b.qty - a.qty).slice(0, 8);
  const grossProfit = n(report.product_revenue) - n(report.cogs);
  const netProfit = grossProfit + n(report.shop);
  const unpaidProfit = split.reduce((s, h) => s + h.amount, 0);
  const stockRows = useMemo(
    () =>
      products.map((p) => ({
        id: p.id,
        name: p.name,
        stock: p.current_stock,
        min: p.minimum_stock,
        cost: n(p.cost_price),
        value: Math.max(p.current_stock, 0) * n(p.cost_price),
      })),
    [products]
  );
  const stockValue = stockRows.reduce((s, p) => s + p.value, 0);
  const lowCount = stockRows.filter((p) => p.stock <= p.min).length;

  function exportCSV() {
    const rows = [["Date", "Orders", "Revenue"], ...report.daily.map((d) => [d.date, String(d.orders), String(d.revenue)])];
    const blob = new Blob([rows.map((r) => r.join(",")).join("\n")], { type: "text/csv" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `flopshop-sales-${from}_to_${to}.csv` });
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const profitCols: Column<(typeof productRows)[number]>[] = [
    { key: "name", header: "Product", sort: byText((p) => p.name), mobile: "title", cell: (p) => <span className="text-fg">{p.name}</span> },
    { key: "qty", header: "Sold", align: "right", sort: byNum((p) => p.qty), defaultDir: "desc", mobile: "meta", mobileLabel: "Sold", cell: (p) => <span className="tabular-nums text-fg-2">{p.qty}</span> },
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
      cell: (p) => <span className={`tabular-nums ${p.stock <= 0 ? "text-danger" : p.stock <= p.min ? "text-warn" : "text-fg"}`}>{p.stock}</span>,
    },
    { key: "min", header: "Minimum", align: "right", sort: byNum((p) => p.min), defaultDir: "desc", hideBelow: "lg", mobile: false, cell: (p) => <span className="tabular-nums text-fg-3">{p.min}</span> },
    { key: "cost", header: "Unit cost", align: "right", sort: byNum((p) => p.cost), defaultDir: "desc", hideBelow: "lg", mobile: false, cell: (p) => <Amount value={p.cost} currency={currency} className="text-fg-2" /> },
    { key: "value", header: "Value", align: "right", sort: byNum((p) => p.value), defaultDir: "desc", mobile: "value", cell: (p) => <Amount value={p.value} currency={currency} /> },
  ];

  const today = istDateString();
  const presets: { label: string; from: string | null }[] = [
    { label: "All time", from: null },
    ...(seasonStartDay ? [{ label: "This season", from: seasonStartDay }] : []),
    { label: "30 days", from: istDateString(new Date(new Date(`${today}T12:00:00+05:30`).getTime() - 29 * 86_400_000)) },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Segmented value={tab} onChange={setTab} options={tabs.map((t) => ({ value: t, label: t }))} />
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex gap-1">
            {presets.map((p) => (
              <Button
                key={p.label}
                size="sm"
                variant={(p.from ?? report.first_day) === from && to === today ? "secondary" : "ghost"}
                onClick={() => url.set({ from: p.from, to: null })}
              >
                {p.label}
              </Button>
            ))}
          </div>
          <DateRange from={from} to={to} onFrom={(v) => url.set({ from: v })} onTo={(v) => url.set({ to: v })} />
        </div>
      </div>

      {tab === "Sales" && (
        <>
          <StatGrid cols={4}>
            <Stat label="Revenue" value={formatCurrency(Math.round(revenue), currency)} hint={`${n(report.orders)} orders`} emphasis />
            <Stat label="Average order" value={formatCurrency(Math.round(n(report.orders) ? revenue / n(report.orders) : 0), currency)} />
            <Stat label="Items sold" value={n(report.items).toLocaleString("en-IN")} />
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
            {daily.length === 0 ? (
              <p className="py-10 text-center text-[13px] text-fg-3">No sales in this range</p>
            ) : (
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={daily} margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
                  <CartesianGrid stroke={CHART.grid} vertical={false} />
                  <XAxis dataKey="date" tick={{ fill: CHART.axis, fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={16} />
                  <YAxis tick={{ fill: CHART.axis, fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={compactNumber} width={44} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "rgba(255,255,255,0.04)" }} formatter={(v) => [formatCurrency(Number(v), currency), "Revenue"]} />
                  <Bar dataKey="revenue" radius={[3, 3, 0, 0]} maxBarSize={28} isAnimationActive={false}>
                    {daily.map((d) => (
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
              {incomeRows.length === 0 ? <p className="py-8 text-center text-[13px] text-fg-3">No income in this range</p> : <CategoryPie data={incomeRows} currency={currency} />}
            </Panel>
            <Panel
              title="Sales by category"
              actions={
                <Segmented
                  size="sm"
                  value={catDepth}
                  onChange={setCatDepth}
                  options={[
                    { value: "rollup", label: "Grouped" },
                    { value: "detailed", label: "Detailed" },
                  ]}
                />
              }
            >
              <CategoryPie data={(catDepth === "rollup" ? report.cat_rollup : report.cat_detail).map((c) => ({ name: c.name, value: n(c.value) }))} currency={currency} />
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
                        <span className="mr-2 text-xs tabular-nums text-fg-3">{i + 1}</span>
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
            <Stat label="Product revenue" value={formatCurrency(Math.round(n(report.product_revenue)), currency)} />
            <Stat label="Cost of goods sold" value={formatCurrency(Math.round(n(report.cogs)), currency)} />
          </StatGrid>
          <div className="grid gap-4 lg:grid-cols-3">
            <Panel title="Profit">
              <Receipt>
                <Leader label="Product revenue" value={<Amount value={n(report.product_revenue)} currency={currency} />} />
                <Leader label="Cost of goods" value={<Amount value={-n(report.cogs)} currency={currency} />} />
                <ReceiptRule />
                <Leader label="Gross profit" value={<Amount value={grossProfit} currency={currency} />} />
                <Leader label="Shop's delivery share" value={<Amount value={n(report.shop)} currency={currency} />} tone={n(report.shop) < 0 ? "danger" : undefined} />
                <ReceiptRule />
                <Leader strong label="Net profit" value={<Amount value={netProfit} currency={currency} />} />
              </Receipt>
            </Panel>
            <Panel title="Delivery">
              <Receipt>
                <Leader label="Fees charged" value={<Amount value={n(report.fee)} currency={currency} />} />
                <Leader label="Paid to partners" value={<Amount value={n(report.partner)} currency={currency} />} />
                <Leader strong label="Shop keeps" value={<Amount value={n(report.shop)} currency={currency} />} />
              </Receipt>
              <p className="mt-4 text-xs text-fg-3">
                Stock bought in this range: <Amount value={n(report.purchase_cost)} currency={currency} className="text-fg-2" /> over {n(report.purchase_lines)} lines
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
                {split.map((sh) => (
                  <Leader key={sh.id} label={`${sh.name} · ${sh.share_percent}%`} value={<Amount value={sh.amount} currency={currency} />} />
                ))}
                <ReceiptRule />
                <Leader strong label="Unpaid profit" value={<Amount value={unpaidProfit} currency={currency} />} />
              </Receipt>
            </Panel>
          </div>
          <DataTable
            rows={productRows}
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
            <Stat label="At or below minimum" value={lowCount} tone={lowCount ? "warn" : undefined} href="/admin/products?stock=low" />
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
