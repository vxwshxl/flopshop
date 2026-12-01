"use client";

import { useMemo } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { usePersistentState } from "@/lib/hooks/usePersistentState";

export const PAGE_SIZES = [20, 50, 100, 500];

/**
 * Client-side pagination over an in-memory list. Page auto-clamps when the list
 * shrinks (e.g. filtering), and changing page size jumps back to page 1.
 * Pass `persistKey` to remember the page + page size across navigation.
 */
export function usePagination<T>(items: T[], initialPerPage = 20, persistKey?: string) {
  const [state, setState] = usePersistentState(persistKey, { page: 1, perPage: initialPerPage });
  const { page, perPage } = state;

  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const current = Math.min(page, totalPages);

  const pageItems = useMemo(
    () => items.slice((current - 1) * perPage, current * perPage),
    [items, current, perPage]
  );

  const setPage = (p: number) => setState((s) => ({ ...s, page: p }));
  const setPerPage = (n: number) => setState((s) => ({ ...s, perPage: n, page: 1 }));

  return { page: current, setPage, perPage, setPerPage, total, totalPages, pageItems };
}

export function Pagination({
  page,
  totalPages,
  perPage,
  total,
  onPage,
  onPerPage,
  pageSizes = PAGE_SIZES,
  className,
}: {
  page: number;
  totalPages: number;
  perPage: number;
  total: number;
  onPage: (p: number) => void;
  onPerPage: (n: number) => void;
  pageSizes?: number[];
  className?: string;
}) {
  if (total === 0) return null;
  const start = (page - 1) * perPage + 1;
  const end = Math.min(total, page * perPage);
  const stepBtn =
    "focus-ring grid size-8 place-items-center rounded-control text-fg-2 transition-colors hover:enabled:bg-surface-3 hover:enabled:text-fg disabled:opacity-35";

  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 text-[13px] text-fg-3 ${className ?? "mt-3"}`}>
      <label className="flex items-center gap-2">
        <span>Rows</span>
        <select
          value={perPage}
          onChange={(e) => onPerPage(Number(e.target.value))}
          className="focus-ring h-8 rounded-control border border-line-2 bg-surface-2 px-2 text-[13px] text-fg"
        >
          {pageSizes.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>
      <div className="flex items-center gap-2">
        <span className="font-mono tabular-nums">
          {start}–{end} of {total}
        </span>
        <div className="flex">
          <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className={stepBtn} aria-label="Previous page">
            <ChevronLeft className="size-4" />
          </button>
          <button type="button" disabled={page >= totalPages} onClick={() => onPage(page + 1)} className={stepBtn} aria-label="Next page">
            <ChevronRight className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
