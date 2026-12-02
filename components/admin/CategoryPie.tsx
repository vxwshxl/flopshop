import { formatCurrency } from "@/lib/utils/formatters";
import { sharePct } from "@/components/admin/chart-theme";
import { HUE_CYCLE, HUE_HEX } from "@/components/admin/hues";
import { InsightTrigger } from "@/components/admin/dashboard/Insights";

/**
 * Share of sales by category, as a ranked list with thin bars. The leader gets
 * the accent; the rest sit in neutral grey, so the eye lands on what sells.
 * (Kept under its old name — Reports and the dashboard both import it.)
 */
export function CategoryPie({
  data,
  currency = "₹",
  empty = "No sales in this range",
  limit = 8,
  drill,
}: {
  data: { id?: string | null; name: string; value: number }[];
  currency?: string;
  empty?: string;
  limit?: number;
  /** On the dashboard: each row opens that category's detail for this range. */
  drill?: { since: string | null; until: string | null; label: string };
}) {
  if (!data.length) return <p className="py-10 text-center text-[13px] text-fg-3">{empty}</p>;
  const total = data.reduce((s, d) => s + d.value, 0);
  const max = Math.max(...data.map((d) => d.value));
  const rows = data.slice(0, limit);
  const rest = data.slice(limit).reduce((s, d) => s + d.value, 0);

  return (
    <ul className={drill ? "flex flex-col gap-1" : "flex flex-col gap-3"}>
      {rows.map((d, i) => {
        const row = (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate text-fg" title={d.name}>
              {d.name}
            </span>
            <span className="shrink-0 font-mono tabular-nums text-fg-2">
              {formatCurrency(Math.round(d.value), currency)}
              <span className="ml-2 inline-block w-10 text-right text-fg-3">{sharePct(d.value, total)}</span>
            </span>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-white/[0.05]">
            <div
              className="h-full rounded-full"
              style={{ width: `${Math.max((d.value / max) * 100, 2)}%`, background: HUE_HEX[HUE_CYCLE[i % HUE_CYCLE.length]] }}
            />
          </div>
        </div>
        );
        return (
          <li key={d.name}>
            {drill && d.id ? (
              <InsightTrigger
                className="-mx-2 rounded-control px-2 py-1 transition-colors hover:bg-surface-2"
                label={`${d.name} detail`}
                lens={{ kind: "slice", title: d.name, subtitle: drill.label, since: drill.since, until: drill.until, category: d.id }}
              >
                {row}
              </InsightTrigger>
            ) : (
              row
            )}
          </li>
        );
      })}
      {rest > 0 && (
        <li className="flex justify-between text-xs text-fg-3">
          <span>{data.length - limit} more</span>
          <span className="font-mono tabular-nums">{formatCurrency(Math.round(rest), currency)}</span>
        </li>
      )}
    </ul>
  );
}
