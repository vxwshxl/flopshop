"use client";

import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { formatCurrency } from "@/lib/utils/formatters";
import { CHART, compactNumber, tooltipStyle } from "@/components/admin/chart-theme";

/** The dashboard's main chart: revenue over the range, one accent line. */
export function RevenueChart({
  data,
  currency = "₹",
  height = 260,
}: {
  data: { date: string; revenue: number; orders: number }[];
  currency?: string;
  height?: number;
}) {
  const tick = { fill: CHART.axis, fontSize: 11, fontFamily: CHART.font };
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
        <CartesianGrid stroke={CHART.grid} vertical={false} />
        <XAxis dataKey="date" tick={tick} axisLine={false} tickLine={false} minTickGap={24} />
        <YAxis tick={tick} axisLine={false} tickLine={false} tickFormatter={compactNumber} width={44} />
        <Tooltip
          contentStyle={tooltipStyle}
          cursor={{ stroke: "rgba(255,255,255,0.18)" }}
          formatter={(v, name) => [name === "revenue" ? formatCurrency(Number(v), currency) : String(v), name === "revenue" ? "Revenue" : "Orders"]}
          labelStyle={{ color: "#a2a2ab", marginBottom: 4 }}
        />
        <Area
          type="monotone"
          dataKey="revenue"
          stroke={CHART.accent}
          strokeWidth={2}
          fill={CHART.accent}
          fillOpacity={0.07}
          dot={data.length === 1 ? { r: 3, fill: CHART.accent } : false}
          activeDot={{ r: 3.5, fill: CHART.accent, stroke: "#131315", strokeWidth: 2 }}
          name="revenue"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
