import { Badge } from "@/components/ui/badge";
import { STATUS_LABELS, STATUS_TONES, statusLabel } from "@/lib/utils/orderHelpers";
import type { OrderStatus, OrderType } from "@/lib/types";

/** Order status as a quiet dot + word. Pass `type` so a finished pickup reads "Completed". */
export function OrderStatusBadge({ status, type }: { status: OrderStatus; type?: OrderType }) {
  return (
    <Badge tone={STATUS_TONES[status]} dot>
      {type ? statusLabel(status, type) : STATUS_LABELS[status]}
    </Badge>
  );
}
