"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { ChevronDown, Package, Plus, Search, X } from "lucide-react";
import toast from "react-hot-toast";
import { createPurchaseBatchAction } from "@/app/admin/purchases/actions";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Autocomplete } from "@/components/ui/autocomplete";
import { DatePicker } from "@/components/ui/date-picker";
import { Field, Amount, Leader, Receipt, ReceiptRule } from "@/components/admin/kit";
import { Segmented } from "@/components/admin/DataTable";
import { formatCurrency, istDateString } from "@/lib/utils/formatters";
import { canOptimize, imagePositionStyle } from "@/lib/utils/image";
import { cn } from "@/lib/utils/cn";
import type { Product, Supplier } from "@/lib/types";

/** Where "Add a new product" sends the admin back to once the product exists. */
export const NEW_PURCHASE_PATH = "/admin/purchases/new";

interface Line {
  key: string;
  product: Product;
  quantity: string;
  unitPrice: string;
}

const DRAFT_KEY = "admin:purchase:draft";

/**
 * One restock trip on one screen: pick the supplier and how it was paid, add
 * every product bought, save once. Lines keep the last cost as a starting
 * price. An unsaved draft survives a page reload.
 */
export function PurchaseForm({
  products,
  suppliers,
  initialProductId,
  currency = "₹",
}: {
  products: Product[];
  suppliers: Supplier[];
  /** Preselected product — set when returning here from "Add a new product". */
  initialProductId?: string;
  currency?: string;
}) {
  const router = useRouter();
  const [date, setDate] = useState(istDateString());
  const [supplier, setSupplier] = useState("");
  const [method, setMethod] = useState<"cash" | "upi" | "split">("cash");
  const [paidCash, setPaidCash] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [saving, setSaving] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const qtyRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const restored = useRef(false);

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  function newLine(p: Product): Line {
    return { key: `${p.id}-${Math.random().toString(36).slice(2, 7)}`, product: p, quantity: "1", unitPrice: String(Number(p.cost_price) || "") };
  }

  // Restore an unsaved draft, then add the product we were sent back with.
  // (sessionStorage only exists in the browser, so this has to run after mount.)
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    let next: Line[] = [];
    try {
      const raw = sessionStorage.getItem(DRAFT_KEY);
      if (raw) {
        const d = JSON.parse(raw) as { supplier: string; method: typeof method; paidCash: string; notes: string; lines: { id: string; quantity: string; unitPrice: string }[] };
        next = d.lines.flatMap((l) => {
          const p = byId.get(l.id);
          return p ? [{ ...newLine(p), quantity: l.quantity, unitPrice: l.unitPrice }] : [];
        });
        setSupplier(d.supplier);
        setMethod(d.method);
        setPaidCash(d.paidCash);
        setNotes(d.notes);
      }
    } catch {
      /* ignore a corrupt draft */
    }
    const initial = initialProductId ? byId.get(initialProductId) : undefined;
    if (initial && !next.some((l) => l.product.id === initial.id)) next.push(newLine(initial));
    if (next.length) setLines(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!restored.current) return;
    try {
      if (!lines.length && !supplier && !notes) sessionStorage.removeItem(DRAFT_KEY);
      else
        sessionStorage.setItem(
          DRAFT_KEY,
          JSON.stringify({ supplier, method, paidCash, notes, lines: lines.map((l) => ({ id: l.product.id, quantity: l.quantity, unitPrice: l.unitPrice })) })
        );
    } catch {
      /* storage unavailable */
    }
  }, [lines, supplier, method, paidCash, notes]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!pickerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? products.filter((p) => p.name.toLowerCase().includes(q)) : [...products].sort((a, b) => a.current_stock - b.current_stock);
    return list.slice(0, 40);
  }, [products, query]);

  function add(p: Product) {
    const existing = lines.find((l) => l.product.id === p.id);
    if (existing) {
      setLines((ls) => ls.map((l) => (l.key === existing.key ? { ...l, quantity: String((Number(l.quantity) || 0) + 1) } : l)));
      setTimeout(() => qtyRefs.current[existing.key]?.select(), 0);
    } else {
      const line = newLine(p);
      setLines((ls) => [...ls, line]);
      setTimeout(() => qtyRefs.current[line.key]?.select(), 0);
    }
    setQuery("");
    setOpen(false);
  }

  const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const total = lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0), 0);
  const units = lines.reduce((s, l) => s + (Number(l.quantity) || 0), 0);
  const cashPart = method === "split" ? Math.min(Math.max(Number(paidCash) || 0, 0), total) : method === "cash" ? total : 0;
  const upiPart = total - cashPart;

  const supplierMatches = useMemo(() => {
    const q = supplier.trim().toLowerCase();
    return q ? suppliers.filter((s) => s.name.toLowerCase().includes(q)).slice(0, 6) : [];
  }, [suppliers, supplier]);
  const knownSupplier = suppliers.some((s) => s.name.toLowerCase() === supplier.trim().toLowerCase());

  async function save() {
    if (!lines.length) return toast.error("Add at least one product");
    const bad = lines.find((l) => !(Number(l.quantity) > 0));
    if (bad) return toast.error(`Set a quantity for ${bad.product.name}`);
    if (method === "split" && !(Number(paidCash) >= 0)) return toast.error("Enter the cash part of the payment");
    setSaving(true);
    const res = await createPurchaseBatchAction({
      purchase_date: date,
      supplier,
      method,
      paid_cash: Number(paidCash) || 0,
      notes,
      lines: lines.map((l) => ({ product_id: l.product.id, quantity: Number(l.quantity), unit_price: Number(l.unitPrice) || 0 })),
    });
    setSaving(false);
    if (!res.ok) return toast.error(res.error);
    toast.success(`Saved ${res.count} product${res.count === 1 ? "" : "s"} · ${formatCurrency(res.total, currency)}`);
    sessionStorage.removeItem(DRAFT_KEY);
    setLines([]);
    setNotes("");
    setPaidCash("");
    router.push("/admin/purchases");
    router.refresh();
  }

  const box = "rounded-panel border border-line bg-surface p-4 sm:p-5";

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex min-w-0 flex-col gap-4">
        <section className={cn(box, "grid gap-4 sm:grid-cols-2")}>
          <Field label="Date">
            <DatePicker value={date} onChange={setDate} />
          </Field>
          <Field label="Supplier" hint={supplier.trim() && !knownSupplier ? "New supplier, saved with this purchase" : undefined}>
            <Autocomplete
              value={supplier}
              onChange={setSupplier}
              items={supplierMatches}
              getKey={(s) => s.id}
              getLabel={(s) => s.name}
              onPick={(s) => setSupplier(s.name)}
              placeholder="Shop or wholesaler"
            />
          </Field>
        </section>

        <section className={cn(box, "flex flex-col gap-3")}>
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[13px] font-medium text-fg-2">Products</h3>
            <Link href={`/admin/products/new?returnTo=${encodeURIComponent(NEW_PURCHASE_PATH)}`} className="text-[13px] text-fg-3 hover:text-fg">
              New product
            </Link>
          </div>
          <div className="relative" ref={pickerRef}>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-3" />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
                setOpen(true);
              }}
              onFocus={() => setOpen(true)}
              onKeyDown={(e) => {
                if (e.key === "Escape") return setOpen(false);
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setOpen(true);
                  setActive((i) => Math.min(i + 1, results.length - 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((i) => Math.max(i - 1, 0));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  if (results[active]) add(results[active]);
                }
              }}
              placeholder="Add a product, then type the quantity"
              className="h-10 w-full rounded-control border border-line-2 bg-surface-2 pl-9 pr-10 text-sm text-fg placeholder:text-fg-3 transition-[border-color,box-shadow] hover:border-white/20 focus:border-accent/60 focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-label="Show products"
              className="absolute right-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-fg-3 hover:bg-surface-3 hover:text-fg"
            >
              <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
            </button>
            {open && results.length > 0 && (
              <div className="absolute z-30 mt-1 max-h-80 w-full overflow-y-auto rounded-card border border-line-2 bg-surface-2 p-1 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.75)]">
                {!query && <p className="px-2 py-1.5 text-xs text-fg-3">Lowest stock first</p>}
                {results.map((p, i) => (
                  <button
                    key={p.id}
                    type="button"
                    onMouseEnter={() => setActive(i)}
                    onClick={() => add(p)}
                    className={cn("flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm text-fg", i === active && "bg-surface-3")}
                  >
                    <span className="relative block size-8 shrink-0 overflow-hidden rounded-md bg-surface-3">
                      {p.image_url ? (
                        <Image src={p.image_url} alt="" fill sizes="32px" unoptimized={!canOptimize(p.image_url)} style={imagePositionStyle(p.details)} />
                      ) : (
                        <Package className="m-auto h-full size-4 text-fg-3" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    <span className={cn("shrink-0 font-mono text-xs", p.current_stock <= p.minimum_stock ? "text-warn" : "text-fg-3")}>
                      {p.current_stock} in stock
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {lines.length === 0 ? (
            <p className="rounded-card border border-dashed border-line-2 py-8 text-center text-[13px] text-fg-3">
              Add everything from this trip, then save once
            </p>
          ) : (
            <div className="overflow-hidden rounded-card border border-line">
              <div className="hidden grid-cols-[minmax(0,1fr)_6rem_7rem_6.5rem_2rem] gap-3 border-b border-line bg-surface-2/50 px-3 py-2 text-xs text-fg-3 sm:grid">
                <span>Product</span>
                <span className="text-right">Qty</span>
                <span className="text-right">Unit cost</span>
                <span className="text-right">Line total</span>
                <span />
              </div>
              <ul className="divide-y divide-line">
                {lines.map((l) => {
                  const lineTotal = (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0);
                  const lastCost = Number(l.product.cost_price) || 0;
                  const changed = Number(l.unitPrice) && lastCost && Math.abs(Number(l.unitPrice) - lastCost) > 0.004;
                  return (
                    <li key={l.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_6rem_7rem_6.5rem_2rem]">
                      <div className="min-w-0">
                        <p className="truncate text-sm text-fg">{l.product.name}</p>
                        <p className="text-xs text-fg-3">
                          {l.product.current_stock} in stock · last cost {formatCurrency(lastCost, currency)}
                          {changed ? <span className="text-warn"> · price changed</span> : null}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                        aria-label={`Remove ${l.product.name}`}
                        className="grid size-8 place-items-center rounded-md text-fg-3 hover:bg-surface-3 hover:text-fg sm:order-last"
                      >
                        <X className="size-4" />
                      </button>
                      <div className="col-span-2 grid grid-cols-3 items-center gap-2 sm:contents">
                        <Input
                          ref={(el) => {
                            qtyRefs.current[l.key] = el;
                          }}
                          type="number"
                          inputMode="numeric"
                          min="1"
                          value={l.quantity}
                          onChange={(e) => update(l.key, { quantity: e.target.value })}
                          aria-label="Quantity"
                          className="text-right font-mono"
                        />
                        <Input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.01"
                          value={l.unitPrice}
                          onChange={(e) => update(l.key, { unitPrice: e.target.value })}
                          aria-label="Unit cost"
                          className="text-right font-mono"
                        />
                        <Amount value={lineTotal} currency={currency} className="text-right text-sm text-fg" />
                      </div>
                    </li>
                  );
                })}
              </ul>
              <button
                type="button"
                onClick={() => {
                  setOpen(true);
                  pickerRef.current?.querySelector("input")?.focus();
                }}
                className="flex w-full items-center gap-2 border-t border-line px-3 py-2.5 text-[13px] text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg"
              >
                <Plus className="size-4" /> Add another product
              </button>
            </div>
          )}
        </section>
      </div>

      <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-20">
        <section className={cn(box, "flex flex-col gap-4")}>
          <Field label="Paid by">
            <Segmented
              value={method}
              onChange={setMethod}
              options={[
                { value: "cash", label: "Cash" },
                { value: "upi", label: "UPI" },
                { value: "split", label: "Both" },
              ]}
            />
          </Field>
          {method === "split" && (
            <Field label={`Cash part (${currency})`} hint={`UPI part ${formatCurrency(upiPart, currency)}`}>
              <Input type="number" inputMode="decimal" min="0" step="0.01" value={paidCash} onChange={(e) => setPaidCash(e.target.value)} />
            </Field>
          )}
          <Field label="Note">
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional, e.g. bill number" />
          </Field>
        </section>

        <Receipt className={box}>
          <Leader label={`${lines.length} product${lines.length === 1 ? "" : "s"} · ${units} units`} value={<Amount value={total} currency={currency} />} />
          {method !== "upi" && <Leader label="From cash" value={<Amount value={cashPart} currency={currency} />} />}
          {method !== "cash" && <Leader label="From UPI" value={<Amount value={upiPart} currency={currency} />} />}
          <ReceiptRule />
          <Leader strong label="Total" value={<Amount value={total} currency={currency} className="text-base" />} />
        </Receipt>
        <Button size="lg" onClick={save} loading={saving} disabled={!lines.length}>
          {lines.length ? `Save purchase · ${formatCurrency(total, currency)}` : "Add products to save"}
        </Button>
      </div>
    </div>
  );
}
