import { Badge } from "@/components/store/ui/badge";
import { STATUS_LABELS } from "@/lib/utils/orderHelpers";
import type { OrderStatus } from "@/lib/types";

/** The storefront's own status pill (the admin uses components/admin/OrderStatusBadge). */
const STATUS_STYLES: Record<OrderStatus, string> = {
  pending: "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-400/15 dark:text-amber-200 dark:border-amber-400/20",
  confirmed: "bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-400/15 dark:text-sky-200 dark:border-sky-400/20",
  preparing: "bg-lime-100 text-lime-800 border-lime-200 dark:bg-lime-400/15 dark:text-lime-200 dark:border-lime-400/20",
  out_for_delivery: "bg-violet-100 text-violet-800 border-violet-200 dark:bg-violet-400/15 dark:text-violet-200 dark:border-violet-400/20",
  delivered: "bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-400/15 dark:text-emerald-200 dark:border-emerald-400/20",
  cancelled: "bg-red-100 text-red-800 border-red-200 dark:bg-red-400/15 dark:text-red-200 dark:border-red-400/20",
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <Badge className={STATUS_STYLES[status]}>{STATUS_LABELS[status]}</Badge>;
}
