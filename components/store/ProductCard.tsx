"use client";

import { memo, useState } from "react";
import Image from "next/image";
import { Minus, Plus, Package } from "lucide-react";
import toast from "react-hot-toast";
import { useCart } from "@/lib/hooks/useCart";
import { useSettings } from "@/lib/hooks/useSettings";
import { formatCurrency } from "@/lib/utils/formatters";
import { imagePositionStyle } from "@/lib/utils/image";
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
}: {
  product: Product;
  currency?: string;
}) {
  const qty = useCart((s) => (s.hydrated ? s.items.find((i) => i.id === product.id)?.quantity ?? 0 : 0));
  const addItem = useCart((s) => s.addItem);
  const increment = useCart((s) => s.increment);
  const decrement = useCart((s) => s.decrement);
  const { isOpen } = useSettings();
  const [detailOpen, setDetailOpen] = useState(false);

  const outOfStock = product.current_stock <= 0;

  return (
    <div className="glass flex flex-col overflow-hidden rounded-panel transition-colors hover:-translate-y-0.5 hover:shadow-lg">
      <button
        type="button"
        onClick={() => setDetailOpen(true)}
        className="relative aspect-[4/5] w-full cursor-pointer overflow-hidden text-left bg-surface-2"
        aria-label={`View ${product.name} details`}
      >
        {product.image_url ? (
          <Image
            src={product.image_url}
            alt={product.name}
            fill
            sizes="(max-width: 640px) 50vw, 200px"
            style={imagePositionStyle(product.details)}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-4xl">
            <Package className="size-8 text-fg-3" />
          </div>
        )}
        {outOfStock && (
          <div className="absolute inset-0 flex items-center justify-center bg-stone-950/70">
            <span className="rounded-full bg-danger/15 px-3 py-1 text-xs font-medium text-fg">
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
          className="line-clamp-2 text-left text-xs font-medium text-fg transition-colors hover:text-lime-400"
        >
          {product.name}
        </button>
        {product.description && (
          <p className="mt-0.5 line-clamp-1 text-xs text-fg-2">{product.description}</p>
        )}
        <div className="mt-auto flex items-center justify-between pt-3">
          <span className="text-base font-medium text-fg">
            {formatCurrency(product.selling_price, currency)}
          </span>

          {outOfStock ? (
            <button
              disabled
              className="cursor-not-allowed rounded-full border px-4 py-1.5 text-xs font-medium border-line-2 text-fg-3"
            >
              Add
            </button>
          ) : qty === 0 ? (
            <button
              onClick={() => {
                if (!isOpen) return toast.error("The shop is closed right now");
                addItem(product);
              }}
              className={`rounded-full px-5 py-1.5 text-[13px] font-semibold transition-[background-color,transform] active:scale-95 ${
                isOpen ? "bg-accent text-accent-ink hover:bg-accent-hover" : "bg-surface-2 text-fg-3 cursor-not-allowed"
              }`}
            >
              Add
            </button>
          ) : (
            <div className="glass-lens flex items-center gap-1 rounded-full text-black">
              <button
                onClick={() => decrement(product.id)}
                className="grid h-8 w-8 place-items-center rounded-full transition-colors hover:text-black/60"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-5 text-center text-sm font-medium">{qty}</span>
              <button
                onClick={() => increment(product.id)}
                disabled={qty >= product.current_stock}
                className="grid h-8 w-8 place-items-center rounded-full transition-colors hover:text-black/60 disabled:opacity-40"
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
