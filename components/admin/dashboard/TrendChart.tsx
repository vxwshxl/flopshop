"use client";

import * as React from "react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { Segmented } from "@/components/admin/DataTable";
import { CHART, compactNumber } from "@/components/admin/chart-theme";
import { formatCurrency } from "@/lib/utils/formatters";
import { useInsights } from "./Insights";

export interface TrendPoint {
  /** YYYY-MM-DD for days, YYYY-MM for months (IST). */
  key: string;
  label: string;
  revenue: number;
  profit: number;
  orders: number;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The IST bounds, title and Orders link for one bar. */
function bucketLens(p: TrendPoint, bucket: "day" | "month") {
  const [y, m] = p.key.split("-").map(Number);
  if (bucket === "month") {
    const next = m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const name = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
    return {
      kind: "slice" as const,
      title: name,
      subtitle: "The whole month, day by day in Orders",
      since: `${p.key}-01T00:00:00+05:30`,
      until: `${next}-01T00:00:00+05:30`,
      ordersHref: `/admin/orders?from=${p.key}-01&to=${p.key}-${pad(last)}`,
    };
  }
  return dayLens(p.key);
}

/** The detail lens for one IST day, from its YYYY-MM-DD key. */
export function dayLens(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  const nextKey = `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
  const name = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  return {
    kind: "slice" as const,
    title: name,
    subtitle: "Everything sold that day",
    since: `${key}T00:00:00+05:30`,
    until: `${nextKey}T00:00:00+05:30`,
    ordersHref: `/admin/orders?from=${key}&to=${key}`,
  };
}

export function TrendChart({ data, bucket, currency, height = 280 }: { data: TrendPoint[]; bucket: "day" | "month"; currency: string; height?: number }) {
  const { open } = useInsights();
  const [metric, setMetric] = React.useState<"money" | "orders">("money");
  const rows = React.useMemo(
    () =>
      data.map((p) => ({
        ...p,
        // Stacked: profit on top of what the goods cost, so the full bar is revenue.
        cost: Math.max(Number(p.revenue) - Math.max(Number(p.profit), 0), 0),
        gain: Math.max(Number(p.profit), 0),
      })),
    [data]
  );
  const tick = { fill: CHART.axis, fontSize: 11, fontFamily: CHART.font };
  const money = (n: number) => formatCurrency(Math.round(n), currency);

  const onClick = (state: { activeTooltipIndex?: number | string | null } | null) => {
    const i = Number(state?.activeTooltipIndex);
    const p = Number.isInteger(i) ? data[i] : undefined;
    if (p && (p.orders > 0 || p.revenue > 0)) open(bucketLens(p, bucket));
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4 text-xs text-fg-3">
          {metric === "money" ? (
            <>
              <span className="flex items-center gap-1.5">
                <span className="size-2 rounded-[2px] bg-accent" /> Profit
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-2 rounded-[2px] bg-[#45454c]" /> Cost of goods
              </span>
            </>
          ) : (
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-[2px] bg-accent" /> Orders
            </span>
          )}
          <span className="hidden sm:inline">Click a bar for its detail</span>
        </div>
        <Segmented
          size="sm"
          value={metric}
          onChange={setMetric}
          options={[
            { value: "money", label: "Sales" },
            { value: "orders", label: "Orders" },
          ]}
        />
      </div>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={rows} margin={{ top: 8, right: 4, left: -8, bottom: 0 }} onClick={onClick} barCategoryGap={rows.length > 40 ? "12%" : "24%"} maxBarSize={56} style={{ cursor: "pointer" }}>
          <CartesianGrid stroke={CHART.grid} vertical={false} />
          <XAxis dataKey="label" tick={tick} axisLine={false} tickLine={false} minTickGap={16} />
          <YAxis tick={tick} axisLine={false} tickLine={false} tickFormatter={compactNumber} width={44} allowDecimals={false} />
          <Tooltip
            cursor={{ fill: "rgba(255,255,255,0.04)" }}
            content={({ active, payload }) => {
              const p = active && payload?.[0]?.payload as (TrendPoint & { gain: number }) | undefined;
              if (!p) return null;
              const margin = p.revenue ? Math.round((p.profit / p.revenue) * 100) : 0;
              return (
                <div className="min-w-44 rounded-[10px] border border-line-2 bg-surface-2 px-3 py-2.5 text-xs shadow-[0_12px_32px_-12px_rgba(0,0,0,0.7)]">
                  <p className="mb-2 text-fg-3">{bucketLens(p, bucket).title}</p>
                  <div className="flex flex-col gap-1">
                    <Row label="Revenue" value={money(p.revenue)} />
                    <Row label="Profit" value={`${money(p.profit)} · ${margin}%`} accent />
                    <Row label="Orders" value={String(p.orders)} />
                    {p.orders > 0 && <Row label="Average" value={money(p.revenue / p.orders)} />}
                  </div>
                </div>
              );
            }}
          />
          {metric === "money" ? (
            <>
              <Bar dataKey="cost" stackId="m" fill="#45454c" isAnimationActive={false} />
              <Bar dataKey="gain" stackId="m" fill={CHART.accent} radius={[3, 3, 0, 0]} isAnimationActive={false} />
            </>
          ) : (
            <Bar dataKey="orders" fill={CHART.accent} radius={[3, 3, 0, 0]} isAnimationActive={false} />
          )}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function Row({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-fg-3">{label}</span>
      <span className={accent ? "font-mono tabular-nums text-accent" : "font-mono tabular-nums text-fg"}>{value}</span>
    </div>
  );
}
