import Link from "next/link";
import { cn } from "@/lib/utils/cn";
import { formatCurrency } from "@/lib/utils/formatters";
import { sharePct } from "@/components/admin/chart-theme";
import { HUE_CYCLE, HUE_HEX } from "@/components/admin/hues";
import type { MoneyMixData, OrderTypes, TopCustomer, TopProduct } from "./types";

/**
 * Dashboard pieces that only draw what they're given. No hooks, so both the
 * server page and the client detail sheet use them.
 */

const money = (n: number, c: string) => formatCurrency(Math.round(Number(n) || 0), c);

// ── How the money came in: one stacked bar, then a line per part ────────────
const MIX = [
  { key: "cash", label: "Cash", swatch: "bg-accent" },
  { key: "upi", label: "UPI and bank", swatch: "bg-[#4aa3ff]" },
  { key: "wallet", label: "Wallet credit", swatch: "bg-[#2ec4b6]" },
  { key: "owed", label: "Still owed", swatch: "bg-[#ff7a59]" },
] as const;

export function MoneyMix({ mix, currency, className }: { mix: MoneyMixData; currency: string; className?: string }) {
  const total = MIX.reduce((s, m) => s + Number(mix[m.key] || 0), 0);
  if (total <= 0) return <p className="py-6 text-center text-[13px] text-fg-3">No sales in this range</p>;
  return (
    <div className={cn("flex flex-col gap-4", className)}>
      <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full">
        {MIX.map((m) =>
          Number(mix[m.key]) > 0 ? (
            <div key={m.key} className={cn("h-full first:rounded-l-full last:rounded-r-full", m.swatch)} style={{ width: `${(Number(mix[m.key]) / total) * 100}%` }} title={`${m.label}: ${money(mix[m.key], currency)}`} />
          ) : null
        )}
      </div>
      <ul className="flex flex-col gap-2">
        {MIX.filter((m) => Number(mix[m.key]) > 0 || m.key === "cash" || m.key === "upi").map((m) => (
          <li key={m.key} className="leader text-[13px]">
            <span className="leader-label flex items-center gap-2 text-fg-2">
              <span className={cn("size-2 shrink-0 rounded-[2px]", m.swatch)} />
              {m.label}
            </span>
            <span className={cn("leader-value", m.key === "owed" && Number(mix.owed) > 0 && "text-warn")}>
              {money(mix[m.key], currency)}
              <span className="ml-2 inline-block w-11 text-right text-fg-3">{sharePct(Number(mix[m.key]), total)}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ── Pickup vs delivery ────────────────────────────────────────────────────────
export function TypeSplit({ types, currency }: { types: OrderTypes; currency: string }) {
  const pickup = types.pickup ?? { n: 0, revenue: 0 };
  const delivery = types.delivery ?? { n: 0, revenue: 0 };
  const n = pickup.n + delivery.n;
  if (!n) return null;
  const share = (pickup.n / n) * 100;
  return (
    <div className="flex flex-col gap-2 text-[13px]">
      <div className="flex justify-between text-fg-2">
        <span>
          Pickup <span className="font-mono tabular-nums text-fg">{pickup.n}</span>
        </span>
        <span>
          <span className="font-mono tabular-nums text-fg">{delivery.n}</span> Delivery
        </span>
      </div>
      <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full">
        {pickup.n > 0 && <div className="h-full rounded-l-full bg-[#4aa3ff]" style={{ width: `${share}%` }} />}
        {delivery.n > 0 && <div className="h-full flex-1 rounded-r-full bg-[#2ec4b6]" />}
      </div>
      <div className="flex justify-between font-mono text-xs tabular-nums text-fg-3">
        <span>{money(pickup.revenue, currency)}</span>
        <span>{money(delivery.revenue, currency)}</span>
      </div>
    </div>
  );
}

// ── When people order: weekday x hour ─────────────────────────────────────────
export const hourLabel = (h: number) => (h === 0 ? "12 am" : h < 12 ? `${h} am` : h === 12 ? "12 pm" : `${h - 12} pm`);

/** Orders per hour of one slice: 24 thin bars. */
export function HourBars({ hours }: { hours: number[] }) {
  const max = Math.max(0, ...hours);
  if (!max) return <p className="py-4 text-center text-[13px] text-fg-3">No orders</p>;
  const peak = hours.indexOf(max);
  return (
    <div>
      <div className="flex h-20 items-end gap-[3px]">
        {hours.map((n, h) => (
          <div key={h} className="flex h-full flex-1 items-end" title={`${hourLabel(h)}: ${n} ${n === 1 ? "order" : "orders"}`}>
            <div className={cn("w-full rounded-t-[2px]", h === peak ? "bg-accent" : n ? "bg-[#4aa3ff]/70" : "bg-white/[0.05]")} style={{ height: n ? `${Math.max((n / max) * 100, 6)}%` : "3px" }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between font-mono text-[10px] text-fg-3">
        <span>12am</span>
        <span>6am</span>
        <span>12pm</span>
        <span>6pm</span>
        <span>12am</span>
      </div>
    </div>
  );
}

// ── Ranked lists with thin bars ──────────────────────────────────────────────
export function ProductRanks({ items, currency, limit = 8 }: { items: TopProduct[]; currency: string; limit?: number }) {
  if (!items.length) return <p className="py-6 text-center text-[13px] text-fg-3">Nothing sold in this range</p>;
  const max = Math.max(...items.map((p) => Number(p.revenue)));
  return (
    <ol className="flex flex-col gap-3">
      {items.slice(0, limit).map((p, i) => {
        const margin = Number(p.revenue) ? (Number(p.profit) / Number(p.revenue)) * 100 : 0;
        const name = (
          <span className="min-w-0 truncate" title={p.name}>
            {p.name}
          </span>
        );
        return (
          <li key={p.id ?? p.name} className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="flex min-w-0 items-baseline gap-2 text-fg">
                <span className="w-4 shrink-0 font-mono text-xs text-fg-3">{i + 1}</span>
                {p.id ? (
                  <Link href={`/admin/products/${p.id}`} className="focus-ring min-w-0 truncate rounded hover:underline">
                    {p.name}
                  </Link>
                ) : (
                  name
                )}
              </span>
              <span className="shrink-0 font-mono tabular-nums text-fg-2">{money(p.revenue, currency)}</span>
            </div>
            <div className="flex items-center gap-3 pl-6">
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.05]">
                <div className="h-full rounded-full" style={{ width: `${Math.max((Number(p.revenue) / max) * 100, 2)}%`, background: HUE_HEX[HUE_CYCLE[i % HUE_CYCLE.length]] }} />
              </div>
              <span className="w-28 shrink-0 text-right font-mono text-[11px] tabular-nums text-fg-3">
                {Number(p.qty)} sold · {Math.round(margin)}%
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function CustomerRanks({ items, currency, limit = 6 }: { items: TopCustomer[]; currency: string; limit?: number }) {
  if (!items.length) return <p className="py-6 text-center text-[13px] text-fg-3">No customers in this range</p>;
  return (
    <ol className="flex flex-col">
      {items.slice(0, limit).map((c, i) => {
        const href = c.user_id ? `/admin/users/${c.user_id}` : `/admin/orders?q=${encodeURIComponent(c.name)}`;
        return (
          <li key={`${c.name}-${i}`}>
            <Link href={href} className="focus-ring -mx-2 flex items-center gap-3 rounded-control px-2 py-2 transition-colors hover:bg-surface-2">
              <span className={cn("grid size-8 shrink-0 place-items-center rounded-full bg-[var(--h-soft)] text-xs font-semibold text-[var(--h-text)]", `hue-${HUE_CYCLE[(i + 3) % HUE_CYCLE.length]}`)}>
                {c.name.trim().slice(0, 1).toUpperCase() || "?"}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] text-fg">{c.name}</span>
                <span className="block text-xs text-fg-3">
                  {c.n} {c.n === 1 ? "order" : "orders"}
                </span>
              </span>
              <span className={cn("font-mono text-[13px] tabular-nums", i === 0 ? "text-accent" : "text-fg-2")}>{money(c.spent, currency)}</span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
