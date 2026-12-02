import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils/cn";

/**
 * Building blocks every admin screen is made of. They carry the console's
 * spacing and type so pages only decide *what* goes where.
 *
 *   <Page>
 *     <PageHeader title="Orders" description="…" actions={…} />
 *     <StatGrid>…<Stat/>…</StatGrid>
 *     <Panel title="…">…</Panel>
 *   </Page>
 */

export function Page({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("flex flex-col gap-5 sm:gap-6", className)}>{children}</div>;
}

export function PageHeader({
  title,
  description,
  actions,
  back,
  meta,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** Back link shown above the title, e.g. { href: "/admin/orders", label: "Orders" }. */
  back?: { href: string; label: string };
  /** Quiet inline facts after the title, e.g. a count. */
  meta?: React.ReactNode;
}) {
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
      <div className="min-w-0">
        {back && (
          <Link
            href={back.href}
            className="focus-ring mb-2 inline-flex items-center gap-1.5 rounded text-[13px] text-fg-3 transition-colors hover:text-fg"
          >
            <ArrowLeft className="size-3.5" />
            {back.label}
          </Link>
        )}
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="text-[22px] font-medium leading-tight tracking-[-0.01em] text-fg sm:text-2xl">{title}</h1>
          {meta && <span className="text-sm tabular-nums text-fg-3">{meta}</span>}
        </div>
        {description && <p className="mt-1.5 max-w-2xl text-sm text-fg-2">{description}</p>}
      </div>
      {actions && (
        // Phones: the row spans the width, buttons share it equally. Desktop:
        // buttons keep their natural size, and side-by-side ones match widths.
        <div className="btn-row sm:flex sm:w-auto sm:shrink-0 sm:items-center sm:gap-2 sm:[&>*]:w-auto sm:[&>*]:min-w-[9rem]">{actions}</div>
      )}
    </header>
  );
}

/** A titled surface. `flush` drops the body padding (for tables and lists). */
export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
  flush = false,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  flush?: boolean;
}) {
  return (
    <section className={cn("min-w-0 rounded-panel border border-line bg-surface", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pt-4 sm:px-5">
          <div className="min-w-0">
            {title && <h2 className="text-[15px] font-medium text-fg">{title}</h2>}
            {description && <p className="mt-0.5 text-[13px] text-fg-3">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn(flush ? (title || actions ? "pt-3" : "") : "p-4 sm:p-5", !flush && (title || actions) && "pt-3 sm:pt-4", bodyClassName)}>
        {children}
      </div>
    </section>
  );
}

/** Row of compact stats. Pass `cols` for the desktop column count. */
export function StatGrid({ children, cols = 4, className }: { children: React.ReactNode; cols?: 2 | 3 | 4 | 5; className?: string }) {
  const lg = { 2: "lg:grid-cols-2", 3: "lg:grid-cols-3", 4: "lg:grid-cols-4", 5: "lg:grid-cols-5" }[cols];
  return <div className={cn("grid grid-cols-2 gap-3", lg, className)}>{children}</div>;
}

/**
 * A number with its label and what it compares to. Stats are numbers — no
 * icons, no sparklines. `tone` colours the figure only when it means something
 * (money owed, low stock); `emphasis` gives the one figure that matters the accent.
 */
export function Stat({
  label,
  value,
  hint,
  tone,
  emphasis = false,
  href,
  interactive = false,
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: "ok" | "warn" | "danger";
  emphasis?: boolean;
  href?: string;
  /** Hover look for a card wrapped in a click target (e.g. an insight trigger). */
  interactive?: boolean;
  className?: string;
}) {
  const body = (
    <>
      <p className="truncate text-[13px] text-fg-2">{label}</p>
      <p
        className={cn(
          "stat-value mt-2 font-mono font-medium tracking-[-0.01em]",
          emphasis ? "text-accent" : tone === "warn" ? "text-warn" : tone === "danger" ? "text-danger" : tone === "ok" ? "text-ok" : "text-fg"
        )}
      >
        {value}
      </p>
      {hint && <div className="mt-1 truncate text-xs text-fg-3">{hint}</div>}
    </>
  );
  const base = cn(
    "stat-card min-w-0 rounded-card border border-line bg-surface p-4",
    interactive && "h-full cursor-pointer transition-colors hover:border-line-2 hover:bg-surface-2",
    className
  );
  return href ? (
    <Link href={href} className={cn(base, "focus-ring block transition-colors hover:border-line-2 hover:bg-surface-2")}>
      {body}
    </Link>
  ) : (
    <div className={base}>{body}</div>
  );
}

/**
 * How a figure moved against the window before it: "+12% vs previous 7 days".
 * Green up, red down; `invert` flips that for figures where less is better.
 */
export function Delta({ now, prev, label, invert = false }: { now: number; prev: number | null | undefined; label?: string; invert?: boolean }) {
  if (prev == null) return label ? <span>{label}</span> : null;
  if (!prev) return <span>{now ? "New" : "No change"}{label ? ` ${label}` : ""}</span>;
  const pct = ((now - prev) / Math.abs(prev)) * 100;
  const flat = Math.abs(pct) < 0.5;
  const good = invert ? pct < 0 : pct > 0;
  return (
    <span className="whitespace-nowrap">
      <span className={cn("font-mono tabular-nums", flat ? "text-fg-2" : good ? "text-ok" : "text-danger")}>
        {flat ? "±0%" : `${pct > 0 ? "+" : "−"}${Math.abs(pct) >= 10 ? Math.round(Math.abs(pct)) : Math.abs(pct).toFixed(1)}%`}
      </span>
      {label && <span className="ml-1">{label}</span>}
    </span>
  );
}

/**
 * The console's signature: a line from a printed bill. Label, dotted leader,
 * mono figure. Use for money breakdowns.
 */
export function Leader({
  label,
  value,
  strong = false,
  tone,
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  strong?: boolean;
  tone?: "ok" | "warn" | "danger" | "muted";
  className?: string;
}) {
  return (
    <div className={cn("leader text-sm", strong ? "text-fg" : "text-fg-2", className)}>
      <span className="leader-label">{label}</span>
      <span
        className={cn(
          "leader-value",
          strong ? "font-medium text-fg" : "text-fg",
          tone === "ok" && "text-ok",
          tone === "warn" && "text-warn",
          tone === "danger" && "text-danger",
          tone === "muted" && "text-fg-3"
        )}
      >
        {value}
      </span>
    </div>
  );
}

/** Stack of leaders with an optional total under a rule. */
export function Receipt({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("flex flex-col gap-2", className)}>{children}</div>;
}

export function ReceiptRule() {
  return <div className="my-1 border-t border-dashed border-line-2" />;
}

export function EmptyState({
  title,
  description,
  action,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-1.5 px-6 py-12 text-center", className)}>
      <p className="text-sm font-medium text-fg">{title}</p>
      {description && <p className="max-w-sm text-[13px] text-fg-3">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

/** Label + control + hint, for forms. */
export function Field({
  label,
  hint,
  error,
  children,
  className,
  htmlFor,
}: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  htmlFor?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={htmlFor} className="text-[13px] font-medium text-fg-2">
        {label}
      </label>
      {children}
      {error ? <p className="text-xs text-danger">{error}</p> : hint ? <p className="text-xs text-fg-3">{hint}</p> : null}
    </div>
  );
}

/** Two-up key/value list for detail pages. */
export function DefinitionList({ items, className }: { items: { label: React.ReactNode; value: React.ReactNode }[]; className?: string }) {
  return (
    <dl className={cn("grid gap-x-6 gap-y-3 sm:grid-cols-2", className)}>
      {items.map((it, i) => (
        <div key={i} className="min-w-0">
          <dt className="text-xs text-fg-3">{it.label}</dt>
          <dd className="mt-0.5 break-words text-sm text-fg">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * A money figure: mono, tabular, one format everywhere. `signed` shows + / −
 * and colours money in green and money out in the default ink.
 */
export function Amount({
  value,
  currency = "₹",
  signed = false,
  className,
  muted = false,
}: {
  value: number;
  currency?: string;
  signed?: boolean;
  className?: string;
  muted?: boolean;
}) {
  const n = Number(value) || 0;
  const abs = Math.abs(n);
  const text = `${currency}${abs.toLocaleString("en-IN", { minimumFractionDigits: abs % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
  const sign = signed ? (n > 0 ? "+" : n < 0 ? "−" : "") : n < 0 ? "−" : "";
  return (
    <span
      className={cn(
        "whitespace-nowrap font-mono tabular-nums",
        signed && n > 0 && "text-ok",
        muted && "text-fg-3",
        className
      )}
    >
      {sign}
      {text}
    </span>
  );
}
