"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Search, X } from "lucide-react";
import { DatePicker } from "@/components/ui/date-picker";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { useTableControls, type SortDir } from "@/lib/hooks/useTableControls";
import { useUrlParams } from "@/lib/hooks/useUrlParams";
import { cn } from "@/lib/utils/cn";

/**
 * The one table every admin list uses.
 *
 * Desktop renders a real <table> with sortable headers; below `md` the same
 * rows render as cards, built from the columns' `mobile` roles, so nothing is
 * shrunk or scrolled sideways on a phone. Search, a date range, sorting,
 * pagination and row selection are built in and opt-in.
 */

export type MobileRole = "title" | "subtitle" | "value" | "badge" | "meta" | "actions" | false;

export interface Column<T> {
  key: string;
  header: React.ReactNode;
  cell: (row: T, index: number) => React.ReactNode;
  /** Comparator — makes the header sortable. */
  sort?: (a: T, b: T) => number;
  /** Direction on first click. Numbers and dates usually want "desc". */
  defaultDir?: SortDir;
  align?: "left" | "right" | "center";
  /** Classes for both <th> and <td> (widths, wrapping). */
  className?: string;
  /** Hide this column below a breakpoint (table mode). */
  hideBelow?: "lg" | "xl";
  /** Where this column shows on a phone card. Omit = meta line, false = hidden. */
  mobile?: MobileRole;
  /** Optional label prefix on the mobile meta line. */
  mobileLabel?: string;
  /** Cell holds controls — clicks must not open the row. */
  interactive?: boolean;
  /** false = phone card only, never a table column. */
  desktop?: boolean;
}

export interface DataTableProps<T> {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  search?: { fields: (row: T) => (string | null | undefined)[]; placeholder?: string };
  /** Enables the from/to date filter on this field. */
  dateField?: (row: T) => string | null | undefined;
  initialSort?: string;
  initialDir?: SortDir;
  /** Remember search/sort/page across visits. */
  persistKey?: string;
  /** Rows per page; 0 shows everything. */
  pageSize?: number;
  /** Filter controls shown next to search (segmented controls, selects). */
  filters?: React.ReactNode;
  /** Right side of the toolbar — usually figures for the filtered rows. */
  summary?: (rows: T[]) => React.ReactNode;
  /** Open a row: link target or handler. */
  rowHref?: (row: T) => string;
  onRowClick?: (row: T) => void;
  rowClassName?: (row: T) => string | undefined;
  selection?: { selected: Set<string>; onChange: (next: Set<string>) => void; label?: (row: T) => string };
  /** Bar shown above the rows while something is selected. */
  selectionBar?: (selected: Set<string>) => React.ReactNode;
  empty?: React.ReactNode;
  /** Keep the header pinned and scroll rows inside a viewport-high box (long lists). */
  fill?: boolean;
  /** Visible-rows callback, e.g. to export what's on screen. */
  onVisibleRows?: (rows: T[]) => void;
  className?: string;
  /** Content inside the card above the toolbar (e.g. status tabs). */
  header?: React.ReactNode;
  /** Hide the card border (when nested in a Panel). */
  bare?: boolean;
  /** Starting search/date values (e.g. from the URL); override what was remembered. */
  defaults?: { query?: string | null; from?: string | null; to?: string | null };
  /**
   * Server mode: `rows` is already one filtered, sorted page. Search, dates,
   * sorting and paging write to the URL (q, from, to, sort, dir, page, per)
   * and the page re-renders on the server with the next slice.
   */
  server?: { total: number };
}

const alignClass = { left: "text-left", right: "text-right", center: "text-center" } as const;
const hideClass = { lg: "hidden lg:table-cell", xl: "hidden xl:table-cell" } as const;

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  search,
  dateField,
  initialSort,
  initialDir = "desc",
  persistKey,
  pageSize = 20,
  filters,
  summary,
  rowHref,
  onRowClick,
  rowClassName,
  selection,
  selectionBar,
  empty,
  fill = false,
  onVisibleRows,
  className,
  header,
  bare = false,
  defaults,
  server,
}: DataTableProps<T>) {
  const url = useUrlParams();
  const router = useRouter();
  const sorters = React.useMemo(() => {
    const s: Record<string, (a: T, b: T) => number> = {};
    for (const c of columns) if (c.sort) s[c.key] = c.sort;
    return s;
  }, [columns]);

  const ctl = useTableControls(rows, {
    searchFields: search?.fields,
    dateField,
    sorters,
    initialSort: initialSort ?? Object.keys(sorters)[0],
    initialDir,
    persistKey: persistKey ? `${persistKey}:ctl` : undefined,
  });
  // URL-provided starting filters win over what was remembered, once.
  React.useEffect(() => {
    if (!defaults) return;
    if (defaults.query != null) ctl.setQuery(defaults.query);
    if (defaults.from != null) ctl.setFrom(defaults.from);
    if (defaults.to != null) ctl.setTo(defaults.to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tableCols = columns.filter((c) => c.desktop !== false);
  const paged = pageSize > 0;
  const localPag = usePagination(ctl.rows, pageSize || 1000000, persistKey ? `${persistKey}:pg` : undefined);

  // ── Server mode: the URL is the state ───────────────────────────────────
  const sPer = Number(url.get("per", String(pageSize || 25))) || 25;
  const sPage = Math.max(1, Number(url.get("page", "1")) || 1);
  // The search box owns its text. The URL only catches up after a pause, and
  // when the page comes back with that older value it must not overwrite
  // what was typed meanwhile — that is what used to eat keystrokes. The box
  // only takes the URL value when something else changed it (back button,
  // a link, Clear).
  const urlQ = url.get("q");
  const [typed, setTyped] = React.useState(urlQ);
  const [sent, setSent] = React.useState(urlQ);
  const [seenUrlQ, setSeenUrlQ] = React.useState(urlQ);
  if (server && urlQ !== seenUrlQ) {
    setSeenUrlQ(urlQ);
    if (urlQ !== sent) {
      setTyped(urlQ);
      setSent(urlQ);
    }
  }
  React.useEffect(() => {
    if (!server || typed === sent) return;
    const t = setTimeout(() => {
      setSent(typed);
      url.set({ q: typed });
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed, server]);

  const view = server
    ? {
        query: typed,
        setQuery: setTyped,
        from: url.get("from"),
        to: url.get("to"),
        setFrom: (v: string) => url.set({ from: v }),
        setTo: (v: string) => url.set({ to: v }),
        hasDateFilter: !!(url.get("from") || url.get("to")),
        clearDates: () => url.set({ from: null, to: null }),
        sortKey: url.get("sort", initialSort ?? Object.keys(sorters)[0] ?? ""),
        dir: (url.get("dir", initialDir) as SortDir) ?? initialDir,
        toggleSort: (key: string, defaultDir: SortDir = "asc") => {
          const curKey = url.get("sort", initialSort ?? "");
          const curDir = url.get("dir", initialDir);
          url.set(curKey === key ? { sort: key, dir: curDir === "asc" ? "desc" : "asc" } : { sort: key, dir: defaultDir });
        },
      }
    : ctl;
  const pag = server
    ? {
        page: sPage,
        perPage: sPer,
        total: server.total,
        totalPages: Math.max(1, Math.ceil(server.total / sPer)),
        setPage: (p: number) => url.set({ page: p }),
        setPerPage: (n: number) => url.set({ per: n }),
        pageItems: rows,
      }
    : localPag;
  const visible = server ? rows : paged ? localPag.pageItems : ctl.rows;

  // Report what's visible. Guarded by identity so a parent that stores the
  // rows in state can never start a render loop.
  const lastReported = React.useRef<T[] | null>(null);
  React.useEffect(() => {
    if (!onVisibleRows || lastReported.current === ctl.rows) return;
    lastReported.current = ctl.rows;
    onVisibleRows(ctl.rows);
  }, [ctl.rows, onVisibleRows]);

  // ── Selection ───────────────────────────────────────────────────────────
  const anchor = React.useRef<number | null>(null);
  const headBox = React.useRef<HTMLInputElement>(null);
  const pageIds = visible.map(rowKey);
  const allOnPage = !!selection && pageIds.length > 0 && pageIds.every((id) => selection.selected.has(id));
  const someOnPage = !!selection && pageIds.some((id) => selection.selected.has(id));
  React.useEffect(() => {
    if (headBox.current) headBox.current.indeterminate = someOnPage && !allOnPage;
  }, [someOnPage, allOnPage]);

  function toggleRow(index: number, shift: boolean) {
    if (!selection) return;
    const id = pageIds[index];
    const next = new Set(selection.selected);
    const add = !next.has(id);
    // Shift-click paints the whole run between the last pick and this one.
    const from = shift && anchor.current !== null ? Math.min(anchor.current, index) : index;
    const to = shift && anchor.current !== null ? Math.max(anchor.current, index) : index;
    for (let i = from; i <= to; i++) {
      if (add) next.add(pageIds[i]);
      else next.delete(pageIds[i]);
    }
    anchor.current = index;
    selection.onChange(next);
  }
  function togglePage() {
    if (!selection) return;
    const next = new Set(selection.selected);
    if (allOnPage) pageIds.forEach((id) => next.delete(id));
    else pageIds.forEach((id) => next.add(id));
    anchor.current = null;
    selection.onChange(next);
  }

  const open = (row: T) => {
    if (onRowClick) onRowClick(row);
    else if (rowHref) router.push(rowHref(row));
  };
  const clickable = !!(onRowClick || rowHref);

  const titleCol = columns.find((c) => c.mobile === "title") ?? columns[0];
  const byRole = (role: MobileRole) => columns.filter((c) => c.mobile === role);
  const metaCols = columns.filter((c) => c !== titleCol && (c.mobile === undefined || c.mobile === "meta"));

  const hasToolbar = !!(search || dateField || filters || summary);

  return (
    <div className={cn("flex min-w-0 flex-col", !bare && "rounded-panel border border-line bg-surface", className)}>
      {header}
      {hasToolbar && (
        <div className="flex flex-col gap-2.5 p-3 sm:p-4 lg:flex-row lg:flex-wrap lg:items-center">
          {search && (
            <SearchBox
              value={view.query}
              onChange={view.setQuery}
              placeholder={search.placeholder ?? "Search"}
              className="lg:w-72 xl:w-80"
            />
          )}
          {filters && (
            // Phones: the filters share the row (and wrap when they run out of room). Desktop: natural size.
            <div className="flex min-w-0 flex-wrap items-center gap-2 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:basis-36 [&>[role=tablist]]:basis-full lg:[&>*]:flex-none lg:[&>*]:basis-auto lg:[&>[role=tablist]]:basis-auto">
              {filters}
            </div>
          )}
          {dateField && (
            <DateRange
              from={view.from}
              to={view.to}
              onFrom={view.setFrom}
              onTo={view.setTo}
              onClear={view.hasDateFilter ? view.clearDates : undefined}
            />
          )}
          {summary && (
            <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-fg-3 lg:ml-auto">
              {summary(server ? rows : ctl.rows)}
            </div>
          )}
        </div>
      )}

      {selection && selection.selected.size > 0 && selectionBar && (
        <div className="mx-3 mb-3 flex flex-wrap items-center gap-2 rounded-card border border-accent/25 bg-accent/[0.06] px-3 py-2 text-[13px] sm:mx-4">
          {selectionBar(selection.selected)}
        </div>
      )}

      {/* ── Desktop table ─────────────────────────────────────────────── */}
      <div
        aria-busy={url.pending}
        className={cn(
          "hidden min-w-0 transition-opacity md:block",
          url.pending && "opacity-60",
          hasToolbar ? "border-t border-line" : "",
          fill ? "max-h-[calc(100dvh-15rem)] overflow-auto" : "overflow-x-auto"
        )}
      >
        <table className="w-full border-collapse text-sm">
          <thead className={cn(fill && "sticky top-0 z-10")}>
            <tr className="border-b border-line bg-surface">
              {selection && (
                <th className="w-10 bg-surface py-2.5 pl-4 pr-1">
                  <Checkbox
                    ref={headBox}
                    checked={allOnPage}
                    onChange={togglePage}
                    disabled={pageIds.length === 0}
                    aria-label="Select all rows on this page"
                  />
                </th>
              )}
              {tableCols.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  className={cn(
                    "whitespace-nowrap bg-surface px-3 py-2.5 text-xs font-normal text-fg-3 first:pl-4 last:pr-4",
                    alignClass[c.align ?? "left"],
                    c.hideBelow && hideClass[c.hideBelow],
                    c.className
                  )}
                >
                  {c.sort ? (
                    <button
                      type="button"
                      onClick={() => view.toggleSort(c.key, c.defaultDir ?? "asc")}
                      className={cn(
                        "focus-ring -mx-1 inline-flex items-center gap-1 rounded px-1 transition-colors hover:text-fg",
                        view.sortKey === c.key && "text-fg"
                      )}
                    >
                      {c.header}
                      {view.sortKey === c.key ? (
                        view.dir === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />
                      ) : null}
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr>
                <td colSpan={tableCols.length + (selection ? 1 : 0)}>{empty ?? <DefaultEmpty filtered={rows.length > 0} />}</td>
              </tr>
            )}
            {visible.map((row, i) => {
              const id = rowKey(row);
              const isSel = selection?.selected.has(id);
              return (
                <tr
                  key={id}
                  onClick={clickable ? () => open(row) : undefined}
                  className={cn(
                    "border-b border-line transition-colors last:border-0",
                    clickable && "cursor-pointer hover:bg-surface-2",
                    isSel && "bg-accent/[0.05] hover:bg-accent/[0.08]",
                    rowClassName?.(row)
                  )}
                >
                  {selection && (
                    <td className="py-2.5 pl-4 pr-1 align-middle" onClick={(e) => e.stopPropagation()}>
                      <Checkbox
                        checked={!!isSel}
                        onChange={(e) => toggleRow(i, (e.nativeEvent as MouseEvent).shiftKey === true)}
                        aria-label={selection.label ? `Select ${selection.label(row)}` : "Select row"}
                      />
                    </td>
                  )}
                  {tableCols.map((c) => (
                    <td
                      key={c.key}
                      onClick={c.interactive ? (e) => e.stopPropagation() : undefined}
                      className={cn(
                        "px-3 py-2.5 align-middle text-fg first:pl-4 last:pr-4",
                        alignClass[c.align ?? "left"],
                        c.hideBelow && hideClass[c.hideBelow],
                        c.className
                      )}
                    >
                      {c.cell(row, i)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* ── Phone cards ───────────────────────────────────────────────── */}
      <ul className={cn("flex flex-col transition-opacity md:hidden", hasToolbar && "border-t border-line", url.pending && "opacity-60")}>
        {visible.length === 0 && <li>{empty ?? <DefaultEmpty filtered={rows.length > 0} />}</li>}
        {visible.map((row, i) => {
          const id = rowKey(row);
          const isSel = selection?.selected.has(id);
          const value = byRole("value");
          const subtitle = byRole("subtitle");
          const badges = byRole("badge");
          const actions = byRole("actions");
          return (
            <li
              key={id}
              onClick={clickable ? () => open(row) : undefined}
              className={cn(
                "flex gap-3 border-b border-line px-4 py-3 last:border-0",
                clickable && "cursor-pointer active:bg-surface-2",
                isSel && "bg-accent/[0.05]"
              )}
            >
              {selection && (
                <div className="pt-0.5" onClick={(e) => e.stopPropagation()}>
                  <Checkbox
                    checked={!!isSel}
                    onChange={(e) => toggleRow(i, (e.nativeEvent as MouseEvent).shiftKey === true)}
                    aria-label={selection.label ? `Select ${selection.label(row)}` : "Select row"}
                  />
                </div>
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 text-sm font-medium text-fg">{titleCol.cell(row, i)}</div>
                  {value.length > 0 && (
                    <div className="shrink-0 text-right text-sm text-fg">
                      {value.map((c) => (
                        <div key={c.key}>{c.cell(row, i)}</div>
                      ))}
                    </div>
                  )}
                </div>
                {subtitle.map((c) => (
                  <div key={c.key} className="min-w-0 text-[13px] text-fg-2">
                    {c.cell(row, i)}
                  </div>
                ))}
                {(badges.length > 0 || metaCols.length > 0) && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-fg-3">
                    {badges.map((c) => (
                      <span key={c.key}>{c.cell(row, i)}</span>
                    ))}
                    {metaCols.map((c) => (
                      <span key={c.key} className="inline-flex items-center gap-1">
                        {c.mobileLabel && <span className="text-fg-3">{c.mobileLabel}</span>}
                        <span className="text-fg-2">{c.cell(row, i)}</span>
                      </span>
                    ))}
                  </div>
                )}
                {actions.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    {actions.map((c) => (
                      <React.Fragment key={c.key}>{c.cell(row, i)}</React.Fragment>
                    ))}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {(server ? pag.total > Math.min(sPer, 20) : paged && pag.total > 20) && (
        <div className="border-t border-line px-3 py-2.5 sm:px-4">
          <Pagination
            className="mt-0"
            page={pag.page}
            totalPages={pag.totalPages}
            perPage={pag.perPage}
            total={pag.total}
            onPage={pag.setPage}
            onPerPage={pag.setPerPage}
          />
        </div>
      )}
    </div>
  );
}

function DefaultEmpty({ filtered }: { filtered: boolean }) {
  return (
    <div className="px-6 py-12 text-center">
      <p className="text-sm text-fg">{filtered ? "Nothing matches" : "Nothing here yet"}</p>
      {filtered && <p className="mt-1 text-[13px] text-fg-3">Try another search or clear the filters</p>}
    </div>
  );
}

export const Checkbox = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      type="checkbox"
      className={cn("focus-ring size-4 cursor-pointer rounded accent-[#f5c518] disabled:cursor-default", className)}
      {...props}
    />
  )
);
Checkbox.displayName = "Checkbox";

export function SearchBox({
  value,
  onChange,
  placeholder = "Search",
  className,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
}) {
  return (
    <div className={cn("relative min-w-0 flex-1 lg:flex-none", className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-3" />
      <input
        type="search"
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-9 w-full rounded-control border border-line-2 bg-surface-2 pl-9 pr-8 text-sm text-fg placeholder:text-fg-3 transition-[border-color,box-shadow] hover:border-white/20 focus:border-accent/60 focus:outline-none focus:ring-2 focus:ring-accent/20 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="focus-ring absolute right-1.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded text-fg-3 hover:text-fg"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

export function DateRange({
  from,
  to,
  onFrom,
  onTo,
  onClear,
}: {
  from: string;
  to: string;
  onFrom: (v: string) => void;
  onTo: (v: string) => void;
  onClear?: () => void;
}) {
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <DatePicker value={from} onChange={onFrom} className="w-[8.5rem] min-w-0 flex-1 sm:flex-none" />
      <span className="text-fg-3">–</span>
      <DatePicker value={to} onChange={onTo} className="w-[8.5rem] min-w-0 flex-1 sm:flex-none" />
      {onClear && (
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear dates"
          className="focus-ring grid size-9 shrink-0 place-items-center rounded-control text-fg-3 transition-colors hover:bg-surface-3 hover:text-fg"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

/**
 * Compact segmented control for a handful of filter values. Each option can
 * carry a count, shown in mono after the label.
 */
export function Segmented<V extends string>({
  value,
  onChange,
  options,
  className,
  size = "md",
  fill = "mobile",
}: {
  value: V;
  onChange: (v: V) => void;
  options: { value: V; label: React.ReactNode; count?: number }[];
  className?: string;
  size?: "sm" | "md";
  /**
   * How the control takes the row. "mobile" (default): on phones it spans the
   * full width and its options share it equally; from `sm` up it's compact.
   * "always" spans at every size; "never" stays compact (tight headers).
   */
  fill?: "mobile" | "always" | "never";
}) {
  return (
    <div
      role="tablist"
      className={cn(
        "no-scrollbar max-w-full items-center gap-0.5 overflow-x-auto rounded-control border border-line bg-surface-2 p-0.5",
        fill === "never" ? "inline-flex" : fill === "always" ? "flex w-full" : "flex w-full sm:inline-flex sm:w-auto",
        className
      )}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "focus-ring inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] px-2.5 transition-colors",
              // Equal shares of the row when it spans; they still scroll if they can't fit.
              fill === "always" ? "flex-1 basis-0" : fill === "mobile" && "flex-1 basis-0 sm:flex-none sm:basis-auto",
              size === "sm" ? "h-7 text-xs" : "h-8 text-[13px]",
              active ? "bg-accent font-medium text-accent-ink shadow-[0_4px_14px_-6px_rgba(245,197,24,0.6)]" : "text-fg-2 hover:bg-surface-3 hover:text-fg"
            )}
          >
            {o.label}
            {o.count !== undefined && (
              <span className={cn("font-mono text-[11px] tabular-nums", active ? "text-accent-ink/65" : "text-fg-3")}>{o.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
