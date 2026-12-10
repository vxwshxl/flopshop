"use client";

import { memo, useState } from "react";
import Image from "next/image";
import { Minus, Plus } from "lucide-react";
import toast from "react-hot-toast";
import { useCart } from "@/lib/hooks/useCart";
import { useSettings } from "@/lib/hooks/useSettings";
import { formatCurrency } from "@/lib/utils/formatters";
import { canOptimize, imagePositionStyle } from "@/lib/utils/image";
import { ProductDetailModal } from "./ProductDetailModal";
import type { Product } from "@/lib/types";

/**
 * Memoized: each card subscribes to its OWN quantity slice, so a tap on one
 * card must not re-render the other N-1. `product` comes from the server render
 * and `currency` is a string, so the shallow prop compare is exact.
 */
export const ProductCard = memo(function ProductCard({
  product,
  currency = "₹",
  eager = false,
}: {
  product: Product;
  currency?: string;
  /** First row of the grid: on screen at load, so fetched at once and first. */
  eager?: boolean;
}) {
  const qty = useCart((s) => (s.hydrated ? s.items.find((i) => i.id === product.id)?.quantity ?? 0 : 0));
  const addItem = useCart((s) => s.addItem);
  const increment = useCart((s) => s.increment);
  const decrement = useCart((s) => s.decrement);
  const { isOpen } = useSettings();
  const [detailOpen, setDetailOpen] = useState(false);

  const outOfStock = product.current_stock <= 0;

  return (
    <div className="glass flex flex-col overflow-hidden rounded-2xl transition hover:-translate-y-0.5 hover:shadow-lg">
      <button
        type="button"
        onClick={() => setDetailOpen(true)}
        className="relative aspect-[4/5] w-full cursor-pointer overflow-hidden bg-white/50 text-left dark:bg-white/5"
      >
        {product.image_url ? (
          <Image
            src={product.image_url}
            alt={product.name}
            fill
            sizes="(max-width: 640px) 50vw, 200px"
            unoptimized={!canOptimize(product.image_url)}
            loading={eager ? "eager" : "lazy"}
            fetchPriority={eager ? "high" : "auto"}
            style={imagePositionStyle(product.details)}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-4xl">
            {product.category?.icon ?? "🍫"}
          </div>
        )}
        {outOfStock && (
          <div className="absolute inset-0 flex items-center justify-center bg-white/75 dark:bg-stone-950/70">
            <span className="rounded-full bg-red-600 px-3 py-1 text-xs font-semibold text-white">
              Out of Stock
            </span>
          </div>
        )}
      </button>

      <ProductDetailModal
        product={product}
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        currency={currency}
      />

      <div className="flex flex-1 flex-col p-3">
        <button
          type="button"
          onClick={() => setDetailOpen(true)}
          className="line-clamp-2 text-left text-xs font-semibold uppercase tracking-wide text-white transition hover:text-lime-400"
        >
          {product.name}
        </button>
        {product.description && (
          <p className="mt-0.5 line-clamp-1 text-xs text-stone-500 dark:text-stone-400">{product.description}</p>
        )}
        <div className="mt-auto flex items-center justify-between pt-3">
          <span className="text-base font-extrabold text-stone-950 dark:text-white">
            {formatCurrency(product.selling_price, currency)}
          </span>

          {outOfStock ? (
            <button
              disabled
              className="cursor-not-allowed rounded-full border border-stone-200 px-4 py-1.5 text-xs font-bold text-stone-300 dark:border-stone-700 dark:text-stone-600"
            >
              ADD
            </button>
          ) : qty === 0 ? (
            <button
              onClick={() => {
                if (!isOpen) return toast.error("The shop is currently closed.");
                addItem(product);
              }}
              className={`rounded-full px-5 py-1.5 text-xs font-extrabold shadow-sm ring-1 ring-black/5 transition active:scale-95 ${
                isOpen ? "bg-lime-400 text-stone-900 hover:bg-lime-300" : "bg-white/5 text-white/30 cursor-not-allowed"
              }`}
            >
              ADD
            </button>
          ) : (
            <div className="glass-lens flex items-center gap-1 rounded-full text-stone-900">
              <button
                onClick={() => decrement(product.id)}
                className="grid h-8 w-8 place-items-center rounded-full transition hover:text-lime-700"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-5 text-center text-sm font-extrabold">{qty}</span>
              <button
                onClick={() => increment(product.id)}
                disabled={qty >= product.current_stock}
                className="grid h-8 w-8 place-items-center rounded-full transition hover:text-lime-700 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
