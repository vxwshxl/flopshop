"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Sheet } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/admin/DataTable";
import { Stat, Amount } from "@/components/admin/kit";
import { OrderStatusBadge } from "@/components/admin/OrderStatusBadge";
import { cn } from "@/lib/utils/cn";
import { formatCurrency, formatDate, formatTime, istDateString } from "@/lib/utils/formatters";
import { getDuesAction, getLowStockAction, getSliceAction } from "@/app/admin/insights-actions";
import { CustomerRanks, HourBars, MoneyMix, TypeSplit } from "./visuals";
import type { DuesDetail, Lens, LowStockRow, SliceDetail } from "./types";

/**
 * Click any card, bar or category on the dashboard and a sheet slides in with
 * the detail behind it. The dashboard stays a server page; only the triggers
 * and this sheet run in the browser, and each sheet asks Postgres for just
 * its own slice.
 */

const Ctx = React.createContext<{ open: (lens: Lens) => void; currency: string }>({ open: () => {}, currency: "₹" });
export const useInsights = () => React.useContext(Ctx);

export function InsightsProvider({ currency, children }: { currency: string; children: React.ReactNode }) {
  const [lens, setLens] = React.useState<Lens | null>(null);
  const value = React.useMemo(() => ({ open: setLens, currency }), [currency]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <InsightSheet lens={lens} currency={currency} onClose={() => setLens(null)} />
    </Ctx.Provider>
  );
}

/** Wrap anything to make it open a lens. Keyboard reachable. */
export function InsightTrigger({ lens, children, className, label }: { lens: Lens; children: React.ReactNode; className?: string; label?: string }) {
  const { open } = useInsights();
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={label}
      onClick={() => open(lens)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open(lens);
        }
      }}
      className={cn("focus-ring cursor-pointer rounded-card", className)}
    >
      {children}
    </div>
  );
}

// ── The sheet ─────────────────────────────────────────────────────────────────

type Loaded = { key: string; slice?: SliceDetail; dues?: DuesDetail; low?: LowStockRow[]; error?: string };

const lensKey = (l: Lens) => JSON.stringify(l);

function InsightSheet({ lens, currency, onClose }: { lens: Lens | null; currency: string; onClose: () => void }) {
  const [loaded, setLoaded] = React.useState<Loaded | null>(null);
  const key = lens ? lensKey(lens) : null;

  React.useEffect(() => {
    if (!lens || !key) return;
    let alive = true;
    const done = (l: Loaded) => alive && setLoaded(l);
    if (lens.kind === "slice")
      getSliceAction({ since: lens.since, until: lens.until, category: lens.category ?? null }).then((r) =>
        done(r.ok ? { key, slice: r.data } : { key, error: r.error })
      );
    else if (lens.kind === "dues") getDuesAction().then((r) => done(r.ok ? { key, dues: r.data } : { key, error: r.error }));
    else getLowStockAction().then((r) => done(r.ok ? { key, low: r.data } : { key, error: r.error }));
    return () => {
      alive = false;
    };
  }, [lens, key]);

  if (!lens) return null;
  const data = loaded?.key === key ? loaded : null;

  const head =
    lens.kind === "slice"
      ? { title: lens.title, description: lens.subtitle }
      : lens.kind === "dues"
        ? { title: "Money to collect", description: "Unpaid and part-paid orders, by customer" }
        : { title: "Running low", description: "At or below each product's minimum, fastest sellers first" };

  const footer =
    lens.kind === "slice" ? (
      lens.ordersHref ? (
        <div className="btn-row">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Link href={lens.ordersHref} onClick={onClose}>
            <Button variant="primary">Open these orders</Button>
          </Link>
        </div>
      ) : undefined
    ) : lens.kind === "dues" ? (
      <div className="btn-row">
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
        <Link href="/admin/orders?pay=unsettled" onClick={onClose}>
          <Button variant="primary">Open unpaid orders</Button>
        </Link>
      </div>
    ) : (
      <div className="btn-row">
        <Link href="/admin/products?stock=low" onClick={onClose}>
          <Button variant="secondary">See in Products</Button>
        </Link>
        <Link href="/admin/purchases/new" onClick={onClose}>
          <Button variant="primary">Restock</Button>
        </Link>
      </div>
    );

  return (
    <Sheet open onClose={onClose} title={head.title} description={head.description} footer={footer}>
      {!data ? (
        <SheetSkeleton />
      ) : data.error ? (
        <p className="py-10 text-center text-sm text-danger">{data.error}</p>
      ) : data.slice ? (
        <SliceBody d={data.slice} currency={currency} category={lens.kind === "slice" && !!lens.category} onNavigate={onClose} />
      ) : data.dues ? (
        <DuesBody d={data.dues} currency={currency} onNavigate={onClose} />
      ) : (
        <LowBody rows={data.low ?? []} currency={currency} onNavigate={onClose} />
      )}
    </Sheet>
  );
}

function SheetSkeleton() {
  return (
    <div className="flex animate-pulse flex-col gap-4" aria-busy>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-[84px] rounded-card bg-surface-2" />
        ))}
      </div>
      <div className="h-24 rounded-card bg-surface-2" />
      <div className="h-64 rounded-card bg-surface-2" />
    </div>
  );
}

function Section({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[13px] font-medium text-fg-2">{title}</h3>
        {aside && <span className="text-xs text-fg-3">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

const money = (n: number, c: string) => formatCurrency(Math.round(Number(n) || 0), c);

function SliceBody({ d, currency, category, onNavigate }: { d: SliceDetail; currency: string; category: boolean; onNavigate: () => void }) {
  const [sort, setSort] = React.useState<"revenue" | "qty" | "profit">("revenue");
  const revenue = Number(d.revenue);
  const margin = revenue ? (Number(d.profit) / revenue) * 100 : 0;
  const products = React.useMemo(() => [...d.products].sort((a, b) => Number(b[sort]) - Number(a[sort])), [d.products, sort]);
  const today = istDateString();

  if (!d.orders) return <p className="py-16 text-center text-sm text-fg-3">No orders here</p>;

  return (
    <div className="flex flex-col gap-7">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={category ? "Sales in category" : "Revenue"} value={money(revenue, currency)} emphasis />
        <Stat label="Profit" value={money(d.profit, currency)} hint={`${Math.round(margin)}% margin`} />
        <Stat label="Orders" value={d.orders} hint={`${d.customers} ${d.customers === 1 ? "customer" : "customers"}`} />
        <Stat label={category ? "Items sold" : "Average order"} value={category ? Number(d.items) : money(revenue / d.orders, currency)} hint={category ? undefined : `${Number(d.items)} items sold`} />
      </div>

      <div className={d.mix ? "grid gap-7 sm:grid-cols-2" : "grid gap-7"}>
        {d.mix && (
          <Section title="How it was paid">
            <MoneyMix mix={d.mix} currency={currency} />
          </Section>
        )}
        <Section title="When orders came in">
          <HourBars hours={d.hours} />
          {!category && <TypeSplit types={d.types} currency={currency} />}
        </Section>
      </div>

      <Section
        title="What sold"
        aside={
          <Segmented
            fill="never"
            size="sm"
            value={sort}
            onChange={setSort}
            options={[
              { value: "revenue", label: "Sales" },
              { value: "qty", label: "Units" },
              { value: "profit", label: "Profit" },
            ]}
          />
        }
      >
        <div className="overflow-hidden rounded-card border border-line">
          <table className="w-full table-fixed text-[13px]">
            <colgroup>
              <col />
              <col className="w-14" />
              <col className="w-24" />
              <col className="hidden w-24 sm:table-column" />
            </colgroup>
            <thead>
              <tr className="border-b border-line bg-surface text-left text-xs text-fg-3">
                <th className="px-3 py-2 font-normal">Product</th>
                <th className="px-3 py-2 text-right font-normal">Units</th>
                <th className="px-3 py-2 text-right font-normal">Sales</th>
                <th className="hidden px-3 py-2 text-right font-normal sm:table-cell">Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {products.map((p) => (
                <tr key={p.id ?? p.name} className="hover:bg-surface-2">
                  <td className="truncate px-3 py-2 text-fg">
                    {p.id ? (
                      <Link href={`/admin/products/${p.id}`} onClick={onNavigate} className="hover:underline" title={p.name}>
                        {p.name}
                      </Link>
                    ) : (
                      p.name
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-fg-2">{Number(p.qty)}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-fg">{money(p.revenue, currency)}</td>
                  <td className={cn("hidden px-3 py-2 text-right font-mono tabular-nums sm:table-cell", Number(p.profit) < 0 ? "text-danger" : "text-fg-2")}>
                    {money(p.profit, currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <div className="grid gap-7 sm:grid-cols-2">
        <Section title="Top customers">
          <CustomerRanks items={d.customers_top} currency={currency} limit={10} />
        </Section>
        <Section title="Orders" aside={d.orders > d.recent.length ? `Latest ${d.recent.length} of ${d.orders}` : undefined}>
          <ul className="flex flex-col">
            {d.recent.map((o) => (
              <li key={o.id}>
                <Link
                  href={`/admin/orders/${o.id}`}
                  onClick={onNavigate}
                  className="focus-ring -mx-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-control px-2 py-2 transition-colors hover:bg-surface-2"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] text-fg">{o.customer_name}</span>
                    <span className="block font-mono text-[11px] text-fg-3">
                      {istDateString(o.created_at) === today ? formatTime(o.created_at) : `${formatDate(o.created_at)}, ${formatTime(o.created_at)}`} · {o.order_number}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1">
                    <Amount value={Number(o.total_amount)} currency={currency} className="text-[13px]" />
                    {o.payment_status !== "paid" ? (
                      <span className="text-[11px] text-warn">{o.payment_status === "partial" ? "Part paid" : "Unpaid"}</span>
                    ) : o.status !== "delivered" ? (
                      <OrderStatusBadge status={o.status} type={o.order_type} />
                    ) : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  );
}

const daysSince = (iso: string) => Math.max(0, Math.floor((Date.parse(istDateString()) - Date.parse(istDateString(iso))) / 86_400_000));

function DuesBody({ d, currency, onNavigate }: { d: DuesDetail; currency: string; onNavigate: () => void }) {
  const [q, setQ] = React.useState("");
  const ages = [
    { label: "This week", value: Number(d.ages.week), cls: "bg-fg-3" },
    { label: "8 to 30 days", value: Number(d.ages.month), cls: "bg-warn/60" },
    { label: "Over 30 days", value: Number(d.ages.older), cls: "bg-danger/70" },
  ];
  const total = ages.reduce((s, a) => s + a.value, 0);
  const people = q ? d.people.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()) || p.room?.toLowerCase().includes(q.toLowerCase())) : d.people;

  return (
    <div className="flex flex-col gap-7">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="To collect" value={money(d.total, currency)} tone="warn" />
        <Stat label="People" value={d.people.length} hint={`${d.orders} orders`} />
        <Stat label="Over 30 days old" value={money(d.ages.older, currency)} tone={Number(d.ages.older) > 0 ? "danger" : undefined} className="col-span-2 sm:col-span-1" />
      </div>

      {total > 0 && (
        <Section title="How old it is">
          <div className="flex h-3 gap-0.5 overflow-hidden rounded-full">
            {ages.map((a) => (a.value > 0 ? <div key={a.label} className={cn("h-full first:rounded-l-full last:rounded-r-full", a.cls)} style={{ width: `${(a.value / total) * 100}%` }} /> : null))}
          </div>
          <div className="grid grid-cols-3 gap-3 text-[13px]">
            {ages.map((a) => (
              <div key={a.label}>
                <p className="flex items-center gap-2 text-fg-3">
                  <span className={cn("size-2 rounded-[2px]", a.cls)} />
                  {a.label}
                </p>
                <p className="mt-0.5 font-mono tabular-nums text-fg">{money(a.value, currency)}</p>
              </div>
            ))}
          </div>
        </Section>
      )}

      <Section title="Who owes" aside={`${d.people.length} people`}>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find a name or room"
          className="focus-ring h-9 w-full rounded-control border border-line bg-surface px-3 text-sm text-fg placeholder:text-fg-3"
        />
        <ul className="flex flex-col divide-y divide-line rounded-card border border-line">
          {people.map((p) => {
            const age = daysSince(p.oldest);
            return (
              <li key={`${p.name}-${p.user_id}`}>
                <Link
                  href={`/admin/orders?pay=unsettled&q=${encodeURIComponent(p.name)}`}
                  onClick={onNavigate}
                  className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-surface-2"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] text-fg">
                      {p.name}
                      {p.room && <span className="ml-2 text-fg-3">{p.room}</span>}
                    </span>
                    <span className="block text-xs text-fg-3">
                      {p.n} {p.n === 1 ? "order" : "orders"} · oldest{" "}
                      <span className={age > 30 ? "text-danger" : age > 7 ? "text-warn" : undefined}>{age === 0 ? "today" : `${age} ${age === 1 ? "day" : "days"} ago`}</span>
                    </span>
                  </span>
                  <span className="font-mono text-[13px] tabular-nums text-warn">{money(p.owed, currency)}</span>
                </Link>
              </li>
            );
          })}
          {people.length === 0 && <li className="px-3 py-6 text-center text-[13px] text-fg-3">{q ? "No match" : "Nobody owes anything"}</li>}
        </ul>
      </Section>

      {d.wallets.length > 0 && (
        <Section title="Wallets below zero" aside={money(d.wallets.reduce((s, w) => s + Number(w.debt), 0), currency)}>
          <ul className="flex flex-col gap-2">
            {d.wallets.map((w, i) => (
              <li key={`${w.name}-${i}`} className="leader text-[13px]">
                <span className="leader-label text-fg-2">{w.name}</span>
                <span className="leader-value text-warn">{money(w.debt, currency)}</span>
              </li>
            ))}
          </ul>
          <Link href="/admin/wallet" onClick={onNavigate} className="inline-flex items-center gap-1 text-[13px] text-fg-3 hover:text-fg">
            Wallets <ArrowUpRight className="size-3.5" />
          </Link>
        </Section>
      )}
    </div>
  );
}

function LowBody({ rows, currency, onNavigate }: { rows: LowStockRow[]; currency: string; onNavigate: () => void }) {
  const [view, setView] = React.useState<"selling" | "out" | "all">("selling");
  const out = rows.filter((r) => Number(r.stock) <= 0).length;
  const selling = rows.filter((r) => Number(r.sold_30d) > 0);
  const shown = (view === "selling" ? selling : view === "out" ? rows.filter((r) => Number(r.stock) <= 0) : rows)
    .slice()
    .sort((a, b) => Number(b.sold_30d) - Number(a.sold_30d) || Number(a.stock) - Number(b.stock) || a.name.localeCompare(b.name));
  const toMinimum = rows.reduce((s, r) => s + Math.max(Number(r.minimum) - Number(r.stock), 0) * Number(r.cost ?? 0), 0);

  return (
    <div className="flex flex-col gap-7">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Running low" value={rows.length} tone={rows.length ? "warn" : undefined} />
        <Stat label="Out of stock" value={out} tone={out ? "danger" : undefined} />
        <Stat label="Cost to reach minimum" value={money(toMinimum, currency)} hint="At each product's cost price" className="col-span-2 sm:col-span-1" />
      </div>

      <Section
        title="Products"
        aside={
          <Segmented
            fill="never"
            size="sm"
            value={view}
            onChange={setView}
            options={[
              { value: "selling", label: "Still selling", count: selling.length },
              { value: "out", label: "Out", count: out },
              { value: "all", label: "All", count: rows.length },
            ]}
          />
        }
      >
        <div className="overflow-hidden rounded-card border border-line">
          <table className="w-full table-fixed text-[13px]">
            <colgroup>
              <col />
              <col className="w-20" />
              <col className="w-20" />
              <col className="hidden w-24 sm:table-column" />
            </colgroup>
            <thead>
              <tr className="border-b border-line bg-surface text-left text-xs text-fg-3">
                <th className="px-3 py-2 font-normal">Product</th>
                <th className="px-3 py-2 text-right font-normal">Left</th>
                <th className="px-3 py-2 text-right font-normal">Sold 30d</th>
                <th className="hidden px-3 py-2 text-right font-normal sm:table-cell">Lasts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {shown.map((r) => {
                const perDay = Number(r.sold_30d) / 30;
                const lasts = Number(r.stock) <= 0 ? "Out" : perDay > 0 ? (() => { const n = Math.max(1, Math.round(Number(r.stock) / perDay)); return `${n} ${n === 1 ? "day" : "days"}`; })() : "—";
                return (
                  <tr key={r.id} className="hover:bg-surface-2">
                    <td className="truncate px-3 py-2">
                      <Link href={`/admin/products/${r.id}`} onClick={onNavigate} className="text-fg hover:underline" title={r.name}>
                        {r.name}
                      </Link>
                    </td>
                    <td className={cn("px-3 py-2 text-right font-mono tabular-nums", Number(r.stock) <= 0 ? "text-danger" : "text-warn")}>
                      {Number(r.stock)}
                      <span className="text-fg-3">/{Number(r.minimum)}</span>
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-fg-2">{Number(r.sold_30d)}</td>
                    <td className={cn("hidden px-3 py-2 text-right font-mono tabular-nums sm:table-cell", lasts === "Out" ? "text-danger" : "text-fg-2")}>{lasts}</td>
                  </tr>
                );
              })}
              {shown.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-3 py-8 text-center text-fg-3">
                    Nothing here
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
