"use client";

import { OrderStatusBadge } from "@/components/store/OrderStatusBadge";
import { Amount } from "@/components/admin/kit";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { byDate, byNum, byText } from "@/lib/hooks/useTableControls";
import { formatDateTime } from "@/lib/utils/formatters";
import type { OrderStatus } from "@/lib/types";

export type BuyerRow = {
  order_id: string;
  order_number: string;
  customer_name: string;
  customer_phone: string | null;
  customer_room: string | null;
  created_at: string;
  status: OrderStatus;
  is_manual: boolean;
  quantity: number;
  total_price: number;
};

/**
 * "Who bought this product" — every order line for this product, newest first.
 * Cancelled lines are shown (greyed via the status badge) but excluded from the
 * units/revenue totals since no sale actually completed.
 */
export function ProductBuyers({ buyers, currency }: { buyers: BuyerRow[]; currency: string }) {
  const sold = buyers.filter((b) => b.status !== "cancelled");
  const unitsSold = sold.reduce((s, b) => s + b.quantity, 0);
  const revenue = sold.reduce((s, b) => s + b.total_price, 0);
  const distinctBuyers = new Set(
    sold.map((b) => (b.customer_phone?.trim() || b.customer_name.trim().toLowerCase()))
  ).size;

  const columns: Column<BuyerRow>[] = [
    { key: "customer", header: "Customer", sort: byText((b) => b.customer_name), mobile: "title", cell: (b) => (
      <div className="min-w-0">
        <p className="truncate text-fg">{b.customer_name}</p>
        <p className="truncate text-xs text-fg-3">{[b.customer_phone, b.customer_room, b.is_manual ? "walk-in" : null].filter(Boolean).join(" · ") || "—"}</p>
      </div>
    ) },
    { key: "order", header: "Order", mobile: "subtitle", cell: (b) => <span className="font-mono text-[13px] text-fg-2">{b.order_number}</span> },
    { key: "date", header: "Date", sort: byDate((b) => b.created_at), defaultDir: "desc", hideBelow: "lg", mobile: "meta", cell: (b) => <span className="whitespace-nowrap text-fg-3">{formatDateTime(b.created_at)}</span> },
    { key: "status", header: "Status", mobile: "badge", cell: (b) => <OrderStatusBadge status={b.status} /> },
    { key: "qty", header: "Qty", align: "right", sort: byNum((b) => b.quantity), defaultDir: "desc", mobile: "meta", mobileLabel: "Qty", cell: (b) => <span className="font-mono text-fg-2">{b.quantity}</span> },
    { key: "total", header: "Total", align: "right", sort: byNum((b) => b.total_price), defaultDir: "desc", mobile: "value", cell: (b) => <Amount value={Number(b.total_price)} currency={currency} /> },
  ];

  return (
    <DataTable
      rows={buyers}
      columns={columns}
      rowKey={(b) => `${b.order_id}-${b.quantity}-${b.total_price}`}
      rowHref={(b) => `/admin/orders/${b.order_id}`}
      initialSort="date"
      initialDir="desc"
      search={buyers.length > 10 ? { fields: (b) => [b.customer_name, b.customer_phone, b.order_number], placeholder: "Search buyers" } : undefined}
      header={
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 pt-4 sm:px-5">
          <h2 className="text-[15px] font-medium text-fg">Who bought this</h2>
          <p className="text-[13px] text-fg-3">
            {unitsSold} sold to {distinctBuyers} {distinctBuyers === 1 ? "person" : "people"} · <Amount value={revenue} currency={currency} className="text-fg-2" />
          </p>
        </div>
      }
      empty={<p className="px-6 py-10 text-center text-[13px] text-fg-3">Nobody has bought this yet</p>}
    />
  );
}
