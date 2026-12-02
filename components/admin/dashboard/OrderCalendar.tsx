"use client";

import * as React from "react";
import { ArrowUpRight } from "lucide-react";
import { Panel } from "@/components/admin/kit";
import { Sheet } from "@/components/ui/modal";
import { cn } from "@/lib/utils/cn";
import { formatCurrency, formatDate } from "@/lib/utils/formatters";
import { getAllDaysAction } from "@/app/admin/insights-actions";
import { useInsights } from "./Insights";
import { dayLens } from "./TrendChart";
import type { CalendarData, CalendarDay } from "./types";

/**
 * Every day the shop has been open, one square each, like a GitHub
 * contribution graph. It starts on the first day with an order, grows a square
 * a day, and once it spans a year the oldest days roll off; "All" keeps the
 * whole history, a year per row. Hover a square for the day's figures, click
 * it for the day's detail.
 */

const DAY_MS = 86_400_000;
const PITCH = 15; // 12px square + 3px gap
const LEVELS = ["bg-white/[0.06]", "bg-accent/25", "bg-accent/45", "bg-accent/70", "bg-accent"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const toMs = (k: string) => {
  const [y, m, d] = k.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};
const toKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const longDate = (k: string) =>
  new Date(toMs(k)).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** GitHub's shading: quartiles of the busy days. */
function levelsFor(days: Iterable<CalendarDay>) {
  const counts = [...days].map((d) => Number(d.n)).filter((n) => n > 0).sort((a, b) => a - b);
  const q = (p: number) => counts[Math.min(counts.length - 1, Math.floor(p * counts.length))] ?? 0;
  const [a, b, c] = [q(0.25), q(0.5), q(0.75)];
  return (n: number) => (n <= 0 ? 0 : n <= a ? 1 : n <= b ? 2 : n <= c ? 3 : 4);
}

function streaks(byDay: Map<string, CalendarDay>, from: string, to: string) {
  let longest = 0;
  let run = 0;
  for (let t = toMs(from); t <= toMs(to); t += DAY_MS) {
    run = byDay.has(toKey(t)) ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  // Today without orders yet doesn't break the current streak.
  let t = toMs(to);
  if (!byDay.has(toKey(t))) t -= DAY_MS;
  let current = 0;
  for (; t >= toMs(from) && byDay.has(toKey(t)); t -= DAY_MS) current++;
  return { longest, current };
}

// ── The grid ─────────────────────────────────────────────────────────────────

function CalendarGrid({
  byDay,
  from,
  to,
  level,
  currency,
  onPick,
  scrollToEnd = true,
}: {
  byDay: Map<string, CalendarDay>;
  from: string;
  to: string;
  level: (n: number) => number;
  currency: string;
  onPick: (key: string) => void;
  scrollToEnd?: boolean;
}) {
  const { cells, months, weeks } = React.useMemo(() => {
    const start = toMs(from);
    const gridStart = start - new Date(start).getUTCDay() * DAY_MS; // the Sunday on or before
    const end = toMs(to);
    const cells: (string | null)[] = [];
    for (let t = gridStart; t <= end; t += DAY_MS) cells.push(t < start ? null : toKey(t));
    const weeks = Math.ceil(cells.length / 7);
    // A month label over the first week that starts in it, never closer than 3 weeks apart.
    const months: { w: number; label: string }[] = [];
    let last = -1;
    for (let w = 0; w < weeks; w++) {
      const m = new Date(Math.max(gridStart + w * 7 * DAY_MS, start)).getUTCMonth();
      if (m === last) continue;
      const prev = months[months.length - 1];
      if (prev && w - prev.w < 3) {
        if (prev.w === 0) months.pop();
        else continue;
      }
      months.push({ w, label: MONTHS[m] });
      last = m;
    }
    return { cells, months, weeks };
  }, [from, to]);

  const scroller = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    if (scrollToEnd && scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, [scrollToEnd, weeks]);

  const [hover, setHover] = React.useState<{ key: string; x: number; y: number; align: "left" | "center" | "right" } | null>(null);
  React.useEffect(() => {
    if (!hover) return;
    const clear = () => setHover(null);
    window.addEventListener("scroll", clear, { capture: true, passive: true });
    return () => window.removeEventListener("scroll", clear, { capture: true });
  }, [hover]);

  const target = (e: React.SyntheticEvent) => (e.target as HTMLElement).closest<HTMLElement>("[data-k]");
  const onOver = (e: React.PointerEvent) => {
    const el = target(e);
    if (!el || el.dataset.k === hover?.key) return;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    setHover({ key: el.dataset.k!, x, y: r.top, align: x < 120 ? "left" : x > window.innerWidth - 120 ? "right" : "center" });
  };
  const onClick = (e: React.MouseEvent) => {
    const k = target(e)?.dataset.k;
    if (k && byDay.has(k)) {
      setHover(null);
      onPick(k);
    }
  };

  const day = hover ? byDay.get(hover.key) : undefined;
  const money = (n: number) => formatCurrency(Math.round(n), currency);

  return (
    <div ref={scroller} className="no-scrollbar max-w-full overflow-x-auto">
      <div className="flex w-max gap-2" onPointerLeave={() => setHover(null)}>
        <div className="grid grid-rows-[repeat(7,12px)] gap-[3px] pt-[18px] text-[10px] leading-[12px] text-fg-3">
          {["", "Mon", "", "Wed", "", "Fri", ""].map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        <div>
          <div className="relative h-[18px] text-[10px] text-fg-3" style={{ width: weeks * PITCH }}>
            {months.map((m) => (
              <span key={m.w} className="absolute top-0" style={{ left: m.w * PITCH }}>
                {m.label}
              </span>
            ))}
          </div>
          <div className="grid grid-flow-col grid-rows-[repeat(7,12px)] auto-cols-[12px] gap-[3px]" onPointerOver={onOver} onClick={onClick}>
            {cells.map((k, i) =>
              k ? (
                <span
                  key={k}
                  data-k={k}
                  className={cn(
                    "rounded-[2px]",
                    LEVELS[level(Number(byDay.get(k)?.n ?? 0))],
                    byDay.has(k) && "cursor-pointer",
                    hover?.key === k && "outline outline-1 outline-offset-1 outline-fg"
                  )}
                />
              ) : (
                <span key={`x${i}`} />
              )
            )}
          </div>
        </div>
      </div>

      {hover && (
        <div
          className="pointer-events-none fixed z-[120] w-56 rounded-[10px] border border-line-2 bg-surface-2 px-3 py-2.5 text-xs shadow-[0_12px_32px_-12px_rgba(0,0,0,0.9)]"
          style={{
            left: hover.x,
            top: hover.y - 8,
            transform: `translate(${hover.align === "left" ? "-12%" : hover.align === "right" ? "-88%" : "-50%"}, -100%)`,
          }}
        >
          <p className={cn("text-fg-3", day && "mb-2")}>{longDate(hover.key)}</p>
          {!day ? (
            <p className="mt-1 text-fg-2">No orders</p>
          ) : (
            <div className="flex flex-col gap-1">
              <Row label="Orders" value={String(day.n)} />
              <Row label="Revenue" value={money(Number(day.rev))} />
              <Row label="Profit" value={`${money(Number(day.profit))} · ${day.rev ? Math.round((Number(day.profit) / Number(day.rev)) * 100) : 0}%`} accent />
              <Row label="Average" value={money(Number(day.rev) / Number(day.n))} />
              <p className="mt-1 text-[11px] text-fg-3">Click for the day&apos;s detail</p>
            </div>
          )}
        </div>
      )}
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

function Legend() {
  return (
    <div className="flex items-center gap-1 text-[11px] text-fg-3">
      Less
      {LEVELS.map((l) => (
        <span key={l} className={cn("size-3 rounded-[2px]", l)} />
      ))}
      More
    </div>
  );
}

// ── Dashboard panel: the last 365 days ───────────────────────────────────────

export function OrderCalendar({ data, today, currency }: { data: CalendarData; today: string; currency: string }) {
  const { open } = useInsights();
  const [all, setAll] = React.useState(false);
  const yearAgo = toKey(toMs(today) - 364 * DAY_MS);
  const from = data.first && data.first > yearAgo ? data.first : yearAgo;

  const view = React.useMemo(() => {
    const byDay = new Map(data.days.filter((d) => d.t >= from && d.t <= today).map((d) => [d.t, d]));
    const list = [...byDay.values()];
    const orders = list.reduce((s, d) => s + Number(d.n), 0);
    const revenue = list.reduce((s, d) => s + Number(d.rev), 0);
    const best = list.reduce<CalendarDay | null>((b, d) => (!b || Number(d.rev) > Number(b.rev) ? d : b), null);
    const span = Math.round((toMs(today) - toMs(from)) / DAY_MS) + 1;
    return { byDay, level: levelsFor(list), orders, revenue, best, active: list.length, span, ...streaks(byDay, from, today) };
  }, [data.days, from, today]);

  const money = (n: number) => formatCurrency(Math.round(n), currency);
  const pick = (k: string) => open(dayLens(k));

  return (
    <Panel
      title="Order activity"
      description={
        from === yearAgo
          ? `${view.orders.toLocaleString("en-IN")} orders in the last year`
          : `${view.orders.toLocaleString("en-IN")} orders since the shop opened on ${formatDate(from)}`
      }
      actions={
        <button
          type="button"
          onClick={() => setAll(true)}
          className="focus-ring inline-flex items-center gap-1 rounded text-[13px] text-fg-3 hover:text-fg"
        >
          All <ArrowUpRight className="size-3.5" />
        </button>
      }
    >
      <div className="flex flex-wrap items-start gap-x-10 gap-y-5">
        <div className="flex min-w-0 max-w-full flex-col gap-3">
          <CalendarGrid byDay={view.byDay} from={from} to={today} level={view.level} currency={currency} onPick={pick} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-[11px] text-fg-3">Click a square for that day</span>
            <Legend />
          </div>
        </div>

        <dl className="grid min-w-[16rem] flex-1 grid-cols-2 gap-x-6 gap-y-4 text-[13px] sm:grid-cols-3 2xl:grid-cols-2">
          <Fact label="Days with orders" value={`${view.active} of ${view.span}`} />
          <Fact label="Current streak" value={`${view.current} ${view.current === 1 ? "day" : "days"}`} accent={view.current > 0} />
          <Fact label="Longest streak" value={`${view.longest} ${view.longest === 1 ? "day" : "days"}`} />
          <Fact label="Revenue" value={money(view.revenue)} />
          <Fact label="Per open day" value={view.active ? `${Math.round(view.orders / view.active)} orders` : "—"} />
          {view.best && (
            <button type="button" onClick={() => pick(view.best!.t)} className="focus-ring -m-1 rounded p-1 text-left hover:bg-surface-2">
              <dt className="text-fg-3">Best day</dt>
              <dd className="mt-0.5 font-mono tabular-nums text-fg">{money(Number(view.best.rev))}</dd>
              <dd className="text-xs text-fg-3">{formatDate(view.best.t)}</dd>
            </button>
          )}
        </dl>
      </div>

      <AllDays open={all} onClose={() => setAll(false)} today={today} currency={currency} onPick={(k) => { setAll(false); pick(k); }} />
    </Panel>
  );
}

function Fact({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div>
      <dt className="text-fg-3">{label}</dt>
      <dd className={cn("mt-0.5 font-mono tabular-nums", accent ? "text-accent" : "text-fg")}>{value}</dd>
    </div>
  );
}

// ── "All": every year since the first order ─────────────────────────────────

function AllDays({ open, onClose, today, currency, onPick }: { open: boolean; onClose: () => void; today: string; currency: string; onPick: (k: string) => void }) {
  const [data, setData] = React.useState<CalendarData | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open || data) return;
    let alive = true;
    getAllDaysAction().then((r) => {
      if (!alive) return;
      if (r.ok) setData(r.data);
      else setError(r.error);
    });
    return () => {
      alive = false;
    };
  }, [open, data]);

  const years = React.useMemo(() => {
    if (!data?.first) return [];
    const byDay = new Map(data.days.map((d) => [d.t, d]));
    const level = levelsFor(data.days);
    const out = [];
    for (let y = Number(today.slice(0, 4)); y >= Number(data.first.slice(0, 4)); y--) {
      const from = `${y}-01-01` < data.first ? data.first : `${y}-01-01`;
      const to = `${y}-12-31` > today ? today : `${y}-12-31`;
      const list = data.days.filter((d) => d.t >= from && d.t <= to);
      out.push({
        y,
        from,
        to,
        orders: list.reduce((s, d) => s + Number(d.n), 0),
        revenue: list.reduce((s, d) => s + Number(d.rev), 0),
        profit: list.reduce((s, d) => s + Number(d.profit), 0),
        active: list.length,
      });
    }
    return out.map((o) => ({ ...o, byDay, level }));
  }, [data, today]);

  return (
    <Sheet open={open} onClose={onClose} title="All order activity" description={data?.first ? `Every day since ${formatDate(data.first)}` : undefined} className="max-w-5xl">
      {error ? (
        <p className="py-10 text-center text-sm text-danger">{error}</p>
      ) : !data ? (
        <div className="flex animate-pulse flex-col gap-4">
          <div className="h-5 w-48 rounded bg-surface-2" />
          <div className="h-32 rounded-card bg-surface-2" />
        </div>
      ) : years.length === 0 ? (
        <p className="py-10 text-center text-sm text-fg-3">No orders yet</p>
      ) : (
        <div className="flex flex-col gap-8">
          {years.map((yr) => (
            <section key={yr.y} className="flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="text-[15px] font-medium text-fg">{yr.y}</h3>
                <p className="text-[13px] text-fg-3">
                  <span className="font-mono tabular-nums text-fg">{yr.orders.toLocaleString("en-IN")}</span> orders on {yr.active} days ·{" "}
                  <span className="font-mono tabular-nums text-fg">{formatCurrency(Math.round(yr.revenue), currency)}</span> revenue ·{" "}
                  <span className="font-mono tabular-nums text-accent">{formatCurrency(Math.round(yr.profit), currency)}</span> profit
                </p>
              </div>
              <CalendarGrid byDay={yr.byDay} from={yr.from} to={yr.to} level={yr.level} currency={currency} onPick={onPick} scrollToEnd={false} />
            </section>
          ))}
          <Legend />
        </div>
      )}
    </Sheet>
  );
}
