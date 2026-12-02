"use client";

import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { CHART, compactNumber } from "@/components/admin/chart-theme";

/** Page views per day: people in the accent, bots stacked above in grey. */
export function ImpressionsChart({ data }: { data: { label: string; title: string; users: number; bots: number }[] }) {
  const tick = { fill: CHART.axis, fontSize: 11, fontFamily: CHART.font };
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ top: 8, right: 4, left: -8, bottom: 0 }} barCategoryGap={data.length > 40 ? "12%" : "24%"} maxBarSize={44}>
        <CartesianGrid stroke={CHART.grid} vertical={false} />
        <XAxis dataKey="label" tick={tick} axisLine={false} tickLine={false} minTickGap={16} />
        <YAxis tick={tick} axisLine={false} tickLine={false} tickFormatter={compactNumber} width={40} allowDecimals={false} />
        <Tooltip
          cursor={{ fill: "rgba(255,255,255,0.04)" }}
          isAnimationActive={false}
          content={({ active, payload }) => {
            const p = active && (payload?.[0]?.payload as { title: string; users: number; bots: number } | undefined);
            if (!p) return null;
            return (
              <div className="min-w-40 rounded-[10px] border border-line-2 bg-surface-2 px-3 py-2.5 text-xs shadow-[0_12px_32px_-12px_rgba(0,0,0,0.9)]">
                <p className="mb-2 text-fg-3">{p.title}</p>
                <div className="flex justify-between gap-4">
                  <span className="text-fg-3">People</span>
                  <span className="font-mono tabular-nums text-accent">{p.users}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-fg-3">Bots</span>
                  <span className="font-mono tabular-nums text-fg">{p.bots}</span>
                </div>
              </div>
            );
          }}
        />
        <Bar dataKey="users" stackId="v" fill={CHART.accent} isAnimationActive={false} />
        <Bar dataKey="bots" stackId="v" fill="#45454c" radius={[3, 3, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
