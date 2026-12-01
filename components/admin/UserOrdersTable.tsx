"use client";

import { OrderStatusBadge } from "@/components/store/OrderStatusBadge";
import { Badge } from "@/components/ui/badge";
import { Amount } from "@/components/admin/kit";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { byDate, byNum } from "@/lib/hooks/useTableControls";
import { formatDateTime, paymentMethodLabel } from "@/lib/utils/formatters";
import type { Order } from "@/lib/types";

/** Money still owed on an order (paid and cancelled owe nothing). */
export const orderBalance = (o: Pick<Order, "payment_status" | "status" | "total_amount" | "amount_paid">) =>
  o.payment_status === "paid" || o.status === "cancelled" ? 0 : Math.max(Number(o.total_amount) - Number(o.amount_paid ?? 0), 0);

/**
 * One person's orders, newest first. `backTo` is the page being viewed, passed
 * along so the order page's back link returns here.
 */
export function UserOrdersTable({
  orders,
  currency,
  emptyText = "No orders yet",
  backTo,
  title = "Orders",
}: {
  orders: Order[];
  currency: string;
  emptyText?: string;
  backTo?: string;
  title?: string;
}) {
  const href = (id: string) => (backTo ? `/admin/orders/${id}?from=${encodeURIComponent(backTo)}` : `/admin/orders/${id}`);
  const columns: Column<Order>[] = [
    {
      key: "order",
      header: "Order",
      sort: byDate((o) => o.created_at),
      defaultDir: "desc",
      mobile: "title",
      cell: (o) => (
        <div>
          <p className="font-mono text-[13px] text-fg">{o.order_number}</p>
          <p className="text-xs text-fg-3">{formatDateTime(o.created_at)}</p>
        </div>
      ),
    },
    { key: "status", header: "Status", mobile: "badge", cell: (o) => <OrderStatusBadge status={o.status} type={o.order_type} /> },
    {
      key: "pay",
      header: "Payment",
      mobile: "badge",
      cell: (o) => {
        const due = orderBalance(o);
        return (
          <span className="inline-flex items-center gap-2">
            <span className="text-[13px] text-fg-2">{paymentMethodLabel(o.payment_method)}</span>
            {o.status !== "cancelled" &&
              (due > 0 ? <Badge tone="warn">{o.payment_status === "partial" ? "Part paid" : "Unpaid"}</Badge> : <Badge tone="ok">Paid</Badge>)}
          </span>
        );
      },
    },
    { key: "total", header: "Total", align: "right", sort: byNum((o) => o.total_amount), defaultDir: "desc", mobile: "value", cell: (o) => <Amount value={Number(o.total_amount)} currency={currency} /> },
  ];
  return (
    <DataTable
      rows={orders}
      columns={columns}
      rowKey={(o) => o.id}
      rowHref={(o) => href(o.id)}
      initialSort="order"
      initialDir="desc"
      header={<h2 className="px-4 pt-4 text-[15px] font-medium text-fg sm:px-5">{title}</h2>}
      search={orders.length > 10 ? { fields: (o) => [o.order_number, o.invoice_number], placeholder: "Order number" } : undefined}
      empty={<p className="px-6 py-10 text-center text-[13px] text-fg-3">{emptyText}</p>}
    />
  );
}
