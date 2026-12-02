"use client";

import * as React from "react";
import { cn } from "@/lib/utils/cn";
import { formatCurrency } from "@/lib/utils/formatters";
import { sharePct } from "@/components/admin/chart-theme";
import { hourLabel } from "./visuals";

export interface HeatCell {
  d: number;
  h: number;
  n: number;
  rev?: number;
  profit?: number;
  days?: number;
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
/** GitHub-style steps: empty, then four shades of the accent. */
const LEVELS = ["bg-white/[0.05]", "bg-accent/25", "bg-accent/45", "bg-accent/70", "bg-accent"];

/**
 * Orders by weekday and hour, drawn like a contribution graph. Hovering (or
 * tapping) a square shows its figures at once: no native-title delay.
 */
export function HourHeatmap({ heat, currency }: { heat: HeatCell[]; currency: string }) {
  const { grid, level, max, summary } = React.useMemo(() => {
    const grid: HeatCell[][] = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => ({ d, h, n: 0, rev: 0, profit: 0, days: 0 })));
    for (const c of heat) {
      if (c.d < 0 || c.d > 6 || c.h < 0 || c.h > 23) continue;
      const g = grid[c.d][c.h];
      g.n += Number(c.n);
      g.rev = Number(g.rev) + Number(c.rev ?? 0);
      g.profit = Number(g.profit) + Number(c.profit ?? 0);
      g.days = Number(g.days) + Number(c.days ?? 0);
    }
    // Quartiles of the non-empty squares set the four shades, as GitHub does.
    const filled = grid.flat().map((c) => c.n).filter((n) => n > 0).sort((a, b) => a - b);
    const q = (p: number) => filled[Math.min(filled.length - 1, Math.floor(p * filled.length))] ?? 0;
    const cuts = [q(0.25), q(0.5), q(0.75)];
    const level = (n: number) => (n <= 0 ? 0 : n <= cuts[0] ? 1 : n <= cuts[1] ? 2 : n <= cuts[2] ? 3 : 4);

    const byHour = Array.from({ length: 24 }, (_, h) => grid.reduce((s, row) => s + row[h].n, 0));
    let peak = 0;
    for (let h = 1; h < 24; h++) if (byHour[h] + byHour[(h + 1) % 24] > byHour[peak] + byHour[(peak + 1) % 24]) peak = h;
    const byDay = grid.map((row) => row.reduce((s, c) => s + c.n, 0));
    const total = byDay.reduce((s, n) => s + n, 0);
    return {
      grid,
      level,
      max: filled[filled.length - 1] ?? 0,
      summary: { peak, rush: byHour[peak] + byHour[(peak + 1) % 24], topDay: byDay.indexOf(Math.max(...byDay)), total },
    };
  }, [heat]);

  const [hover, setHover] = React.useState<{ d: number; h: number; x: number; y: number; align: "left" | "center" | "right" } | null>(null);
  // The card is placed for where the square was; drop it when the page moves.
  React.useEffect(() => {
    if (!hover) return;
    const clear = () => setHover(null);
    window.addEventListener("scroll", clear, { capture: true, passive: true });
    return () => window.removeEventListener("scroll", clear, { capture: true });
  }, [hover]);

  if (!max) return <p className="py-6 text-center text-[13px] text-fg-3">No orders in this range</p>;

  const onOver = (e: React.PointerEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-cell]");
    if (!el) return;
    const d = Number(el.dataset.d);
    const h = Number(el.dataset.h);
    if (hover?.d === d && hover?.h === h) return;
    // Fixed to the viewport, so the scrolling grid can't clip the card.
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    setHover({ d, h, x, y: r.top, align: x < 120 ? "left" : x > window.innerWidth - 120 ? "right" : "center" });
  };

  const cell = hover ? grid[hover.d][hover.h] : null;
  const money = (n: number) => formatCurrency(Math.round(n), currency);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-[13px] text-fg-2">
        Busiest between <span className="text-fg">{hourLabel(summary.peak)}</span> and <span className="text-fg">{hourLabel((summary.peak + 2) % 24)}</span>, with{" "}
        <span className="font-mono tabular-nums text-fg">{sharePct(summary.rush, summary.total)}</span> of orders. {DAYS[summary.topDay]} is the busiest day
      </p>

      <div className="overflow-x-auto">
        <div className="min-w-[30rem]" onPointerLeave={() => setHover(null)}>
          <div className="grid grid-cols-[2.25rem_repeat(24,minmax(0,1fr))] gap-[3px]" onPointerOver={onOver}>
            {grid.map((row, d) => (
              <React.Fragment key={d}>
                <span className="self-center pr-1 text-[11px] leading-none text-fg-3">{DAYS[d]}</span>
                {row.map((c) => (
                  <span
                    key={c.h}
                    data-cell
                    data-d={d}
                    data-h={c.h}
                    className={cn(
                      "h-5 rounded-[3px] outline-offset-1 sm:h-6",
                      LEVELS[level(c.n)],
                      hover?.d === d && hover?.h === c.h && "outline outline-1 outline-fg"
                    )}
                  />
                ))}
              </React.Fragment>
            ))}
            <span />
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} className="pt-1 text-center font-mono text-[10px] text-fg-3">
                {h % 6 === 0 ? hourLabel(h).replace(" ", "") : ""}
              </span>
            ))}
          </div>

          {cell && hover && (
            <div
              className="pointer-events-none fixed z-[80] w-52 rounded-[10px] border border-line-2 bg-surface-2 px-3 py-2.5 text-xs shadow-[0_12px_32px_-12px_rgba(0,0,0,0.9)]"
              style={{
                left: hover.x,
                top: hover.y - 8,
                transform: `translate(${hover.align === "left" ? "-12%" : hover.align === "right" ? "-88%" : "-50%"}, -100%)`,
              }}
            >
              <p className="mb-2 text-fg-3">
                {DAY_NAMES[cell.d]}, {hourLabel(cell.h)} to {hourLabel((cell.h + 1) % 24)}
              </p>
              {cell.n === 0 ? (
                <p className="text-fg-2">No orders</p>
              ) : (
                <div className="flex flex-col gap-1">
                  <Row label="Orders" value={`${cell.n}${cell.days ? ` on ${cell.days} ${cell.days === 1 ? "day" : "days"}` : ""}`} />
                  <Row label="Revenue" value={money(Number(cell.rev))} />
                  <Row label="Profit" value={`${money(Number(cell.profit))} · ${cell.rev ? Math.round((Number(cell.profit) / Number(cell.rev)) * 100) : 0}%`} accent />
                  <Row label="Average" value={money(Number(cell.rev) / cell.n)} />
                  <Row label="Share" value={sharePct(cell.n, summary.total)} />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-end gap-1.5 text-[11px] text-fg-3">
        Less
        {LEVELS.map((l) => (
          <span key={l} className={cn("size-3 rounded-[3px]", l)} />
        ))}
        More
      </div>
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
