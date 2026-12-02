/**
 * One visual language for every admin chart: a muted grid, mono axis labels,
 * one accent for the series that matters and neutral steps for the rest.
 */

export const CHART = {
  accent: "#f5c518",
  grid: "rgba(255,255,255,0.06)",
  axis: "#6e6e77",
  neutral: ["#8a8a93", "#6e6e77", "#55555d", "#45454c", "#38383e"],
  font: "var(--font-geist-sans)",
};

export const tooltipStyle = {
  backgroundColor: "#1a1a1d",
  border: "1px solid rgba(255,255,255,0.14)",
  borderRadius: 10,
  fontSize: 12,
  color: "#ececee",
  boxShadow: "0 12px 32px -12px rgba(0,0,0,0.7)",
};

/** Series colours when a chart really must tell several apart: one leads, the rest stay quiet. */
export const PIE_COLORS = [CHART.accent, "#a2a2ab", "#7a7a83", "#5c5c64", "#48484f", "#3a3a40"];

/** Indian-notation axis ticks: 60000 -> 60k, 121128 -> 1.2L. */
export const compactNumber = (n: number) => {
  const trim = (v: number) => (Number.isInteger(v) ? `${v}` : v.toFixed(1).replace(/\.0$/, ""));
  if (n >= 100_000) return `${trim(Math.round(n / 10_000) / 10)}L`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${trim(Math.round(n / 100) / 10)}k`;
  return `${n}`;
};

/** Share of a total, rounded so small slices never collapse to a bare "0%". */
export const sharePct = (value: number, total: number) => {
  if (!total) return "0%";
  const p = (value / total) * 100;
  return `${p >= 10 ? Math.round(p) : p.toFixed(1)}%`;
};
