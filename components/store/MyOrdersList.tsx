"use client";

import Link from "next/link";
import { OrderStatusBadge } from "@/components/store/OrderStatusBadge";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { formatCurrency, formatDateTime } from "@/lib/utils/formatters";
import type { Order } from "@/lib/types";

export function MyOrdersList({ orders, currency }: { orders: Order[]; currency: string }) {
  const { page, setPage, perPage, setPerPage, total, totalPages, pageItems } = usePagination(orders, 10);

  return (
    <>
      <div className="space-y-3">
        {pageItems.map((o) => (
          <Link
            key={o.id}
            href={`/orders/${o.id}`}
            className="block rounded-lg border p-4 shadow-sm transition-colors hover:-translate-y-0.5 hover:shadow-md border-line bg-surface-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate font-medium text-fg">{o.order_number}</span>
              <OrderStatusBadge status={o.status} />
            </div>
            <div className="num-row mt-1 text-sm text-fg-2">
              <span>
                {o.order_items?.length ?? 0} item{(o.order_items?.length ?? 0) > 1 ? "s" : ""} ·{" "}
                {o.order_type === "delivery" ? "Delivery" : "Pickup"}
              </span>
              <span className="font-medium text-fg">
                {formatCurrency(o.total_amount, currency)}
              </span>
            </div>
            <p className="mt-1 text-xs text-fg-3">{formatDateTime(o.created_at)}</p>
          </Link>
        ))}
      </div>
      <Pagination
        page={page}
        totalPages={totalPages}
        perPage={perPage}
        total={total}
        onPage={setPage}
        onPerPage={setPerPage}
        pageSizes={[10, 20, 50]}
      />
    </>
  );
}
