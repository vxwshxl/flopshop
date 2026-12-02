"use client";

import { useDeferredValue, useMemo } from "react";
import { usePersistentState } from "./usePersistentState";

export type SortDir = "asc" | "desc";

/**
 * Shared admin-table controls: text search, a date range, and named sorters.
 * Returns the filtered + sorted rows plus the bound state. Lists here are small
 * (admin scale), so we filter/sort on every render rather than memoising.
 */
export function useTableControls<T>(
  items: T[],
  opts: {
    /** strings on each row to match the search query against */
    searchFields?: (item: T) => (string | null | undefined)[];
    /** a date-ish string (ISO or YYYY-MM-DD…) used for the from/to range */
    dateField?: (item: T) => string | null | undefined;
    /** named comparators, e.g. { name: (a,b)=>…, date: (a,b)=>… } */
    sorters: Record<string, (a: T, b: T) => number>;
    initialSort?: string;
    initialDir?: SortDir;
    /** When set, search/date/sort state is saved to localStorage under this key. */
    persistKey?: string;
  }
) {
  const keys = Object.keys(opts.sorters);
  // All control state lives in one persisted object so it survives navigation.
  const [state, setState] = usePersistentState(opts.persistKey, {
    query: "",
    from: "",
    to: "",
    sortKey: opts.initialSort ?? keys[0] ?? "",
    dir: (opts.initialDir ?? "desc") as SortDir,
  });
  const { query, from, to, sortKey, dir } = state;
  const setQuery = (v: string) => setState((s) => ({ ...s, query: v }));
  const setFrom = (v: string) => setState((s) => ({ ...s, from: v }));
  const setTo = (v: string) => setState((s) => ({ ...s, to: v }));

  // Memoised: the same inputs give the same array, so effects and child
  // components that depend on the rows don't re-run on every render.
  const { searchFields, dateField, sorters } = opts;
  // Typing updates the box at once; the (heavier) filtering of the rows uses
  // a deferred copy, so React keeps the input responsive and filters when idle.
  const deferredQuery = useDeferredValue(query);
  const rows = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    let out = items.filter((it) => {
      const matchQ = !q || (searchFields?.(it) ?? []).some((s) => (s ?? "").toLowerCase().includes(q));
      if (!matchQ) return false;
      if (!from && !to) return true;
      const day = (dateField?.(it) ?? "").slice(0, 10);
      return (!from || (!!day && day >= from)) && (!to || (!!day && day <= to));
    });
    const cmp = sorters[sortKey];
    if (cmp) {
      const m = dir === "asc" ? 1 : -1;
      out = [...out].sort((a, b) => m * cmp(a, b));
    }
    return out;
    // Accessor functions are recreated by callers each render; the data and the
    // control values are what decide the result.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, deferredQuery, from, to, sortKey, dir]);

  function toggleSort(key: string, defaultDir: SortDir = "asc") {
    setState((s) =>
      s.sortKey === key
        ? { ...s, dir: s.dir === "asc" ? "desc" : "asc" }
        : { ...s, sortKey: key, dir: defaultDir }
    );
  }

  const hasDateFilter = !!from || !!to;
  function clearDates() {
    setState((s) => ({ ...s, from: "", to: "" }));
  }

  return {
    rows,
    query,
    setQuery,
    from,
    setFrom,
    to,
    setTo,
    hasDateFilter,
    clearDates,
    sortKey,
    dir,
    toggleSort,
  };
}

/** Case-insensitive string comparator for a field accessor. */
export function byText<T>(get: (x: T) => string | null | undefined) {
  return (a: T, b: T) => (get(a) ?? "").toLowerCase().localeCompare((get(b) ?? "").toLowerCase());
}

/** Numeric comparator for a field accessor. */
export function byNum<T>(get: (x: T) => number | null | undefined) {
  return (a: T, b: T) => (Number(get(a)) || 0) - (Number(get(b)) || 0);
}

/** Date/string comparator (works on ISO timestamps and YYYY-MM-DD). */
export function byDate<T>(get: (x: T) => string | null | undefined) {
  return (a: T, b: T) => (get(a) ?? "").localeCompare(get(b) ?? "");
}
