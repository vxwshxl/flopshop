/** ₹ without needless paise: ₹170, ₹0.06. */
function rupees(n: number): string {
  const v = Math.round(Math.abs(n) * 100) / 100;
  return `₹${Number.isInteger(v) ? v : v.toFixed(2)}`;
}

/**
 * Plain words for an order's wallet settlement entry, so the ledger says what
 * really happened. `target` is what the order now leaves on the wallet (+ credit,
 * − debit) and `applied` what it had left before; the entry moves the difference.
 *
 *   "Order ORD-1 paid ₹170 UPI in full · clears the ₹170 owed on this order"
 *   "Order ORD-2 paid ₹200 cash · ₹50 kept as credit"
 */
export function settlementNote(o: {
  orderNumber: string;
  /** How it was paid, e.g. "₹170 UPI" or "₹100 cash + ₹70 UPI". */
  paidBy?: string | null;
  target: number;
  applied: number;
  /** Words for a debit: "paid from store credit" or "owed by customer". */
  debit: string;
}): string {
  const head = `Order ${o.orderNumber}${o.paidBy ? ` paid ${o.paidBy}` : ""}`;
  const before =
    Math.abs(o.applied) < 0.005
      ? null
      : o.applied < 0
        ? `the ${rupees(o.applied)} owed on this order`
        : `the ${rupees(o.applied)} credit this order gave before`;

  if (Math.abs(o.target) < 0.005) {
    return `${head} in full${before ? ` · clears ${before}` : ""}`;
  }
  const now = o.target > 0 ? `${rupees(o.target)} kept as credit` : `${rupees(o.target)} ${o.debit}`;
  return `${head} · ${now}${before ? ` (replaces ${before})` : ""}`;
}

/** "₹100 cash + ₹70 UPI" from the legs that are present (`other`: no method named). */
export function paidByLabel(legs: { cash?: number; upi?: number; credit?: number; other?: number }): string | null {
  const parts = [
    legs.cash ? `${rupees(legs.cash)} cash` : null,
    legs.upi ? `${rupees(legs.upi)} UPI` : null,
    legs.credit ? `${rupees(legs.credit)} store credit` : null,
    legs.other ? rupees(legs.other) : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" + ") : null;
}
