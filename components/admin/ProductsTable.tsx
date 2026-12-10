"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Pencil, Trash2, Check, Tags, X, SlidersHorizontal, Package, Eye, EyeOff } from "lucide-react";
import toast from "react-hot-toast";
import { createClient } from "@/lib/supabase/client";
import { chunked } from "@/lib/utils/batch";
import { canOptimize, imagePositionStyle } from "@/lib/utils/image";
import {
  ancestorIds,
  orderCategoryTree,
  productCategoryIds,
  productInCategory,
} from "@/lib/utils/categories";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { MultiSelect, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { DataTable, Segmented, type Column } from "@/components/admin/DataTable";
import { Amount } from "@/components/admin/kit";
import { BulkEditProductsModal } from "@/components/admin/BulkEditProductsModal";
import { CategoryCreateModal } from "@/components/admin/CategoryCreateModal";
import { byText, byNum } from "@/lib/hooks/useTableControls";
import { usePersistentState } from "@/lib/hooks/usePersistentState";
import type { Category, Product } from "@/lib/types";

export function ProductsTable({
  products,
  categories,
  currency,
  initialStock,
}: {
  products: Product[];
  categories: Category[];
  currency: string;
  /** `?stock=low|out|hidden` from a link. */
  initialStock?: string | null;
}) {
  const router = useRouter();
  const [cat, setCat] = usePersistentState("admin:products:cat", "all");
  const [busy, setBusy] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);

  // ---- Bulk categorise ----
  // Selection is kept as an ordered id list, deliberately *outside* the search
  // and category filters: picking three snacks, searching something else and
  // picking two more has to add up to five, so the selected rows are pinned
  // above the filtered list rather than living inside it.
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkCats, setBulkCats] = useState<string[]>([]);
  const [bulkMode, setBulkMode] = useState<"add" | "replace">("add");
  const [applying, setApplying] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [bulkEdit, setBulkEdit] = useState(false);
  // Non-null while the quick-create modal is open, holding the typed name.
  const [newCategory, setNewCategory] = useState<string | null>(null);

  // Inline stock editing — instant local update, debounced background save.
  const [stocks, setStocks] = useState<Record<string, string>>(() =>
    Object.fromEntries(products.map((p) => [p.id, String(p.current_stock)]))
  );
  const [savedId, setSavedId] = useState<string | null>(null);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  // Edits not yet persisted (id -> value). Used to flush on blur / app-background
  // so mobile saves don't get lost when the keyboard closes or the tab hides.
  const dirty = useRef<Record<string, string>>({});

  async function saveStock(id: string) {
    const value = dirty.current[id];
    if (value === undefined) return;
    delete dirty.current[id];
    if (timers.current[id]) {
      clearTimeout(timers.current[id]);
      delete timers.current[id];
    }
    const supabase = createClient();
    const { error } = await supabase
      .from("products")
      .update({ current_stock: parseInt(value) || 0 })
      .eq("id", id);
    if (error) {
      dirty.current[id] = value; // keep it pending so a later flush retries
      return toast.error(`Stock: ${error.message}`);
    }
    setSavedId(id);
    setTimeout(() => setSavedId((cur) => (cur === id ? null : cur)), 1200);
  }

  function onStockChange(id: string, value: string) {
    const clean = value.replace(/[^0-9]/g, "");
    setStocks((s) => ({ ...s, [id]: clean }));
    dirty.current[id] = clean;
    if (timers.current[id]) clearTimeout(timers.current[id]);
    // Auto-save shortly after typing stops (well within 2.5s).
    timers.current[id] = setTimeout(() => saveStock(id), 800);
  }

  // Re-sync the inputs whenever the server rows change — a bulk edit, a
  // purchase, another admin. Fields with an unsaved keystroke are skipped, so
  // a refresh mid-typing can't yank the value out from under the cursor.
  useEffect(() => {
    setStocks((cur) => {
      let changed = false;
      const next = { ...cur };
      for (const p of products) {
        if (dirty.current[p.id] !== undefined) continue;
        const server = String(p.current_stock);
        if (next[p.id] !== server) {
          next[p.id] = server;
          changed = true;
        }
      }
      return changed ? next : cur;
    });
  }, [products]);

  // Safety net for mobile: persist any pending edits when the field loses focus
  // (keyboard closes) or the page is hidden/backgrounded.
  useEffect(() => {
    const flush = () => Object.keys(dirty.current).forEach((id) => saveStock(id));
    const onHide = () => document.visibilityState === "hidden" && flush();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flush);
    };
  }, []);

  const [stockView, setStockView] = usePersistentState<"all" | "low" | "out" | "hidden" | "selected">("admin:products:stock", "all");
  // ?stock=low from the dashboard picks the view for this visit (after the restore above).
  useEffect(() => {
    if (initialStock && ["low", "out", "hidden"].includes(initialStock)) setStockView(initialStock as "low");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  // Resolved against the current list, so ids of deleted products drop out.
  const pinned = useMemo(
    () => selectedIds.map((id) => productById.get(id)).filter((p): p is Product => !!p),
    [selectedIds, productById]
  );
  const stockOf = (p: Product) => parseInt(stocks[p.id] ?? String(p.current_stock)) || 0;
  const counts = useMemo(
    () => ({
      low: products.filter((p) => p.is_active && p.current_stock > 0 && p.current_stock <= p.minimum_stock).length,
      out: products.filter((p) => p.is_active && p.current_stock <= 0).length,
      hidden: products.filter((p) => !p.is_active).length,
    }),
    [products]
  );
  const rows = useMemo(() => {
    let list = cat === "all" ? products : products.filter((p) => productInCategory(p, cat));
    if (stockView === "low") list = list.filter((p) => p.is_active && p.current_stock > 0 && p.current_stock <= p.minimum_stock);
    if (stockView === "out") list = list.filter((p) => p.is_active && p.current_stock <= 0);
    if (stockView === "hidden") list = list.filter((p) => !p.is_active);
    if (stockView === "selected") list = list.filter((p) => selected.has(p.id));
    return list;
  }, [products, cat, stockView, selected]);
  const [shown, setShown] = useState<Product[]>([]);

  const parentById = useMemo(
    () => new Map(categories.map((c) => [c.id, c.parent_id])),
    [categories]
  );

  /**
   * Picking a sub-category implies its parent (Chips is a kind of Snacks), the
   * same rule the product form and the database trigger apply — mirrored here
   * so the bar shows what will actually be written.
   */
  function pickBulkCats(next: string[]) {
    setBulkCats([...new Set(next.flatMap((id) => [id, ...ancestorIds(id, parentById)]))]);
  }

  async function applyCategories() {
    const ids = pinned.map((p) => p.id);
    if (!ids.length || !bulkCats.length) return;
    setApplying(true);
    const supabase = createClient();
    const keep = `(${bulkCats.map((id) => `"${id}"`).join(",")})`;
    try {
      // Replace drops the memberships that aren't in the new set first; the ones
      // it keeps are never momentarily missing (the store filters off these rows).
      if (bulkMode === "replace") {
        const { error } = await supabase
          .from("product_categories")
          .delete()
          .in("product_id", ids)
          .not("category_id", "in", keep);
        if (error) throw error;
      }

      const rows = ids.flatMap((product_id) =>
        bulkCats.map((category_id) => ({ product_id, category_id }))
      );
      for (const batch of chunked(rows, 500)) {
        const { error } = await supabase
          .from("product_categories")
          .upsert(batch, { onConflict: "product_id,category_id" });
        if (error) throw error;
      }

      // `category_id` is the primary category — the row label and the one sales
      // reports attribute revenue to. Replace sets it outright; add only fills
      // it in where there isn't one, so tagging never quietly re-attributes a
      // product's existing revenue to a different category.
      const update = supabase
        .from("products")
        .update({ category_id: bulkCats[0], updated_at: new Date().toISOString() })
        .in("id", ids);
      const { error } = bulkMode === "replace" ? await update : await update.is("category_id", null);
      if (error) throw error;

      toast.success(
        `${bulkMode === "replace" ? "Recategorised" : "Categorised"} ${ids.length} product${ids.length === 1 ? "" : "s"}`
      );
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update categories.");
    } finally {
      setApplying(false);
      setConfirmReplace(false);
    }
  }

  async function toggleActive(p: Product) {
    setBusy(p.id);
    const supabase = createClient();
    const { error } = await supabase
      .from("products")
      .update({ is_active: !p.is_active })
      .eq("id", p.id);
    setBusy(null);
    if (error) return toast.error(error.message);
    toast.success(p.is_active ? `${p.name} hidden from the store` : `${p.name} back in the store`);
    router.refresh();
  }

  async function removeConfirmed() {
    if (!deleteTarget) return;
    const p = deleteTarget;
    setBusy(p.id);
    const supabase = createClient();
    const { error } = await supabase.from("products").delete().eq("id", p.id);
    setBusy(null);
    setDeleteTarget(null);
    if (error) return toast.error(error.message);
    toast.success("Product deleted");
    router.refresh();
  }

  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name;

  const columns: Column<Product>[] = [
    {
      key: "name",
      header: "Product",
      sort: byText((p) => p.name),
      mobile: "title",
      cell: (p) => (
        <div className="flex min-w-0 items-center gap-3">
          <div className="relative h-10 w-8 shrink-0 overflow-hidden rounded-md bg-surface-3">
            {p.image_url ? (
              <Image src={p.image_url} alt="" fill style={imagePositionStyle(p.details)} sizes="32px" unoptimized={!canOptimize(p.image_url)} />
            ) : (
              <Package className="m-auto h-full size-4 text-fg-3" />
            )}
          </div>
          <div className="min-w-0">
            <p className={`truncate ${p.is_active ? "text-fg" : "text-fg-3"}`}>{p.name}</p>
            {!p.is_active && <p className="text-xs text-fg-3">Hidden from the store</p>}
          </div>
        </div>
      ),
    },
    {
      key: "category",
      header: "Category",
      hideBelow: "lg",
      mobile: "meta",
      cell: (p) => {
        const extra = productCategoryIds(p).length - 1;
        return (
          <span className="whitespace-nowrap text-fg-2">
            {catName(p.category_id) ?? "—"}
            {extra > 0 && (
              <span
                className="ml-1.5 font-mono text-xs text-fg-3"
                title={productCategoryIds(p).map(catName).filter(Boolean).join(", ")}
              >
                +{extra}
              </span>
            )}
          </span>
        );
      },
    },
    {
      key: "cost",
      header: "Cost",
      align: "right",
      sort: byNum((p) => p.cost_price),
      defaultDir: "desc",
      hideBelow: "xl",
      mobile: false,
      cell: (p) => <Amount value={Number(p.cost_price)} currency={currency} className="text-fg-2" />,
    },
    {
      key: "price",
      header: "Price",
      align: "right",
      sort: byNum((p) => p.selling_price),
      defaultDir: "desc",
      mobile: "value",
      cell: (p) => <Amount value={Number(p.selling_price)} currency={currency} />,
    },
    {
      key: "margin",
      header: "Margin",
      align: "right",
      sort: byNum((p) => Number(p.selling_price) - Number(p.cost_price)),
      defaultDir: "desc",
      hideBelow: "xl",
      mobile: false,
      cell: (p) => {
        const m = Number(p.selling_price) - Number(p.cost_price);
        const pct = Number(p.selling_price) > 0 ? Math.round((m / Number(p.selling_price)) * 100) : 0;
        return <span className={`font-mono text-[13px] ${m < 0 ? "text-danger" : "text-fg-3"}`}>{pct}%</span>;
      },
    },
    {
      key: "stock",
      header: "Stock",
      align: "right",
      sort: byNum((p) => p.current_stock),
      defaultDir: "desc",
      interactive: true,
      mobile: "actions",
      cell: (p) => {
        const n = stockOf(p);
        return (
          <span className="inline-flex items-center justify-end gap-1.5">
            <span className="text-xs text-fg-3 md:hidden">Stock</span>
            <input
              value={stocks[p.id] ?? ""}
              onChange={(e) => onStockChange(p.id, e.target.value)}
              onBlur={() => saveStock(p.id)}
              inputMode="numeric"
              aria-label={`Stock for ${p.name}`}
              className={`h-8 w-16 rounded-control border border-line-2 bg-surface-2 px-2 text-right font-mono text-sm focus:border-accent/60 focus:outline-none focus:ring-2 focus:ring-accent/20 ${
                n <= 0 ? "text-danger" : n <= p.minimum_stock ? "text-warn" : "text-fg"
              }`}
            />
            <Check className={`size-4 text-ok transition-opacity ${savedId === p.id ? "opacity-100" : "opacity-0"}`} />
          </span>
        );
      },
    },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      align: "right",
      interactive: true,
      mobile: "actions",
      className: "w-[1%] whitespace-nowrap",
      cell: (p) => (
        <span className="inline-flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => toggleActive(p)} disabled={busy === p.id} title={p.is_active ? "Hide from the store" : "Show in the store"}>
            {p.is_active ? <EyeOff /> : <Eye />}
            <span className="hidden 2xl:inline">{p.is_active ? "Hide" : "Show"}</span>
          </Button>
          <Link href={`/admin/products/${p.id}`} aria-label={`Edit ${p.name}`} className="focus-ring grid size-8 place-items-center rounded-control text-fg-2 hover:bg-surface-2 hover:text-fg">
            <Pencil className="size-4" />
          </Link>
          <Button size="icon-sm" variant="ghost" aria-label={`Delete ${p.name}`} onClick={() => setDeleteTarget(p)} disabled={busy === p.id} className="hover:text-danger">
            <Trash2 />
          </Button>
        </span>
      ),
    },
  ];

  return (
    <>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(p) => p.id}
        rowHref={(p) => `/admin/products/${p.id}`}
        persistKey="admin:products"
        initialSort="name"
        initialDir="asc"
        fill
        onVisibleRows={setShown}
        search={{ fields: (p) => [p.name, catName(p.category_id)], placeholder: "Search products" }}
        filters={
          <>
            <Segmented
              value={stockView}
              onChange={setStockView}
              options={[
                { value: "all", label: "All", count: products.length },
                { value: "low", label: "Running low", count: counts.low },
                { value: "out", label: "Out", count: counts.out },
                { value: "hidden", label: "Hidden", count: counts.hidden },
                ...(selectedIds.length ? [{ value: "selected" as const, label: "Selected", count: selectedIds.length }] : []),
              ]}
            />
            <Select value={cat} onChange={(e) => setCat(e.target.value)} className="w-44">
              <option value="all">All categories</option>
              {orderCategoryTree(categories).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.parent_id ? `↳ ${c.name}` : c.name}
                </option>
              ))}
            </Select>
          </>
        }
        summary={(visible) => (
          <span>
            {visible.length} shown · stock value{" "}
            <Amount value={visible.reduce((s, p) => s + Math.max(p.current_stock, 0) * Number(p.cost_price), 0)} currency={currency} className="text-fg" />
          </span>
        )}
        selection={{
          selected,
          onChange: (next) => setSelectedIds((prev) => [...prev.filter((id) => next.has(id)), ...[...next].filter((id) => !prev.includes(id))]),
          label: (p) => p.name,
        }}
        selectionBar={() => (
          <>
            <span className="inline-flex items-center gap-1.5 text-fg">
              <Tags className="size-4 text-fg-3" />
              {pinned.length} selected
            </span>
            {shown.some((p) => !selected.has(p.id)) && (
              <button
                type="button"
                className="text-fg-3 underline-offset-2 hover:text-fg hover:underline"
                onClick={() => setSelectedIds((prev) => [...prev, ...shown.map((p) => p.id).filter((id) => !prev.includes(id))])}
              >
                Select all {shown.length} shown
              </button>
            )}
            <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
              <MultiSelect
                className="min-w-[12rem] flex-1 sm:w-64 sm:flex-none"
                values={bulkCats}
                onChange={pickBulkCats}
                placeholder="Pick categories"
                searchable
                options={orderCategoryTree(categories).map((c) => ({
                  value: c.id,
                  label: `${c.parent_id ? "↳ " : ""}${c.name}`,
                  text: c.name,
                }))}
                hint="A sub-category adds its parent too. The first pick becomes the primary category, the one reports use"
                onCreate={setNewCategory}
                createLabel="New category"
              />
              <Segmented
                size="sm"
                value={bulkMode}
                onChange={setBulkMode}
                options={[
                  { value: "add", label: "Add" },
                  { value: "replace", label: "Replace" },
                ]}
              />
              <Button size="sm" disabled={bulkCats.length === 0} loading={applying} onClick={() => (bulkMode === "replace" ? setConfirmReplace(true) : applyCategories())}>
                Apply
              </Button>
              <Button size="sm" variant="outline" onClick={() => setBulkEdit(true)}>
                <SlidersHorizontal /> Edit details
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelectedIds([])}>
                <X /> Clear
              </Button>
            </div>
          </>
        )}
      />
      <ConfirmDialog
        open={!!deleteTarget}
        title={`Delete ${deleteTarget?.name ?? "this product"}?`}
        description="It disappears from the store and the catalogue. Past orders keep their line items. This can't be undone. To stop selling it for now, hide it instead."
        confirmLabel="Delete product"
        destructive
        loading={!!deleteTarget && busy === deleteTarget.id}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={removeConfirmed}
      />
      <CategoryCreateModal
        open={newCategory !== null}
        initialName={newCategory ?? ""}
        categories={categories}
        onClose={() => setNewCategory(null)}
        onCreated={(c) => {
          setNewCategory(null);
          // The new row reaches `categories` only after the refresh, so its
          // parent is named here; the new category goes first so it is primary.
          pickBulkCats([...bulkCats, c.id, ...(c.parent_id ? [c.parent_id] : [])]);
          router.refresh();
        }}
      />
      <BulkEditProductsModal
        open={bulkEdit}
        products={pinned}
        currency={currency}
        onClose={() => setBulkEdit(false)}
        onDone={(ok) => {
          router.refresh();
          if (ok) setBulkEdit(false);
        }}
      />
      <ConfirmDialog
        open={confirmReplace}
        title="Replace categories?"
        description={`Every other category comes off ${pinned.length} product${pinned.length === 1 ? "" : "s"}, and their primary category becomes the first one you picked.`}
        confirmLabel="Replace"
        loading={applying}
        onCancel={() => setConfirmReplace(false)}
        onConfirm={applyCategories}
      />
    </>
  );
}
