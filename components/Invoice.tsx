import { formatCurrency, formatDateTime, formatPaymentMethod } from "@/lib/utils/formatters";
import type { Order, SettingsMap } from "@/lib/types";

/**
 * The invoice as a sheet of paper. On screen it is a white card; in print it
 * fills one A4 page (footer pinned to the bottom, nothing left blank below).
 * Customer-facing: it never shows internal splits like the partner's cut.
 */
export function Invoice({ order, settings, showOtp = false }: { order: Order; settings: SettingsMap; showOtp?: boolean }) {
  const currency = settings.currency_symbol ?? "₹";
  const money = (n: number | string) => formatCurrency(Number(n), currency);
  const shop = settings.shop_name ?? "FlopShop";
  const paid = Number(order.amount_paid ?? 0);
  const total = Number(order.total_amount);
  const due = order.status === "cancelled" || order.payment_status === "paid" ? 0 : Math.max(total - paid, 0);
  const stamp =
    order.status === "cancelled"
      ? { text: "Cancelled", cls: "border-red-300 text-red-600" }
      : order.payment_status === "paid"
        ? { text: "Paid", cls: "border-emerald-300 text-emerald-700" }
        : order.payment_status === "partial"
          ? { text: "Part paid", cls: "border-amber-300 text-amber-700" }
          : { text: "Unpaid", cls: "border-amber-300 text-amber-700" };
  const items = order.order_items ?? [];

  return (
    <div className="print-area invoice-sheet mx-auto flex w-full flex-col bg-white text-[13px] leading-snug text-neutral-800 [font-variant-numeric:tabular-nums]">
      {/* Head: who issued it, and what it is */}
      <header className="flex items-start justify-between gap-6 border-b border-neutral-200 pb-5">
        <div className="min-w-0">
          <p className="text-2xl font-extrabold tracking-tight text-neutral-900">{shop}</p>
          {settings.shop_tagline && <p className="mt-0.5 text-neutral-500">{settings.shop_tagline}</p>}
          <div className="mt-2 space-y-0.5 text-xs text-neutral-500">
            {settings.shop_address && <p>{settings.shop_address}</p>}
            <p>{[settings.shop_phone, settings.shop_email].filter(Boolean).join(" · ")}</p>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-xl font-semibold text-neutral-900">Invoice</p>
          <p className="mt-0.5 text-neutral-600">{order.invoice_number ?? order.order_number}</p>
          <span className={`mt-2 inline-block rounded-md border-2 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider ${stamp.cls}`}>
            {stamp.text}
          </span>
        </div>
      </header>

      {/* Who, when, how */}
      <section className="grid grid-cols-3 gap-4 border-b border-neutral-200 py-4">
        <div className="min-w-0">
          <p className="text-xs font-medium text-neutral-400">Billed to</p>
          <p className="mt-1 truncate font-medium text-neutral-900">{order.customer_name}</p>
          {order.customer_phone && <p className="text-neutral-600">{order.customer_phone}</p>}
          {order.customer_room && <p className="text-neutral-600">Room {order.customer_room}</p>}
        </div>
        <div className="min-w-0">
          <p className="text-xs font-medium text-neutral-400">Order</p>
          <p className="mt-1 font-medium text-neutral-900">{order.order_number}</p>
          <p className="text-neutral-600">{formatDateTime(order.created_at)}</p>
          <p className="capitalize text-neutral-600">{order.order_type}</p>
        </div>
        <div className="min-w-0 text-right">
          <p className="text-xs font-medium text-neutral-400">Payment</p>
          <p className="mt-1 font-medium text-neutral-900">{formatPaymentMethod(order, currency)}</p>
          <p className="capitalize text-neutral-600">{order.payment_status === "partial" ? "Part paid" : order.payment_status}</p>
        </div>
      </section>

      {order.status === "cancelled" && order.cancel_reason && (
        <p className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-800">
          <span className="font-semibold">Cancelled:</span> {order.cancel_reason}
        </p>
      )}

      {/* Items */}
      <table className="mt-4 w-full table-fixed border-collapse">
        <colgroup>
          <col className="w-8" />
          <col />
          <col className="w-14" />
          <col className="w-24" />
          <col className="w-24" />
        </colgroup>
        <thead>
          <tr className="border-b-2 border-neutral-800 text-left text-xs font-semibold text-neutral-500">
            <th className="py-2 pr-2">#</th>
            <th className="py-2 pr-3">Item</th>
            <th className="py-2 pr-3 text-right">Qty</th>
            <th className="py-2 pr-3 text-right">Price</th>
            <th className="py-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={it.id} className="border-b border-neutral-100 align-top">
              <td className="py-2 pr-2 text-neutral-400">{i + 1}</td>
              <td className="py-2 pr-3 text-neutral-900">{it.product_name}</td>
              <td className="py-2 pr-3 text-right">{it.quantity}</td>
              <td className="py-2 pr-3 text-right text-neutral-600">{money(it.unit_price)}</td>
              <td className="py-2 text-right font-medium text-neutral-900">{money(it.total_price)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Totals */}
      <div className="mt-4 flex justify-end">
        <dl className="w-full max-w-[16rem] space-y-1.5">
          <div className="flex justify-between text-neutral-600">
            <dt>Subtotal</dt>
            <dd>{money(order.subtotal)}</dd>
          </div>
          {order.order_type === "delivery" && (
            <div className="flex justify-between text-neutral-600">
              <dt>Delivery</dt>
              <dd>{Number(order.delivery_fee) > 0 ? money(order.delivery_fee) : "Free"}</dd>
            </div>
          )}
          <div className="flex justify-between border-t-2 border-neutral-800 pt-2 text-base font-bold text-neutral-900">
            <dt>Total</dt>
            <dd>{money(total)}</dd>
          </div>
          {order.payment_status === "partial" && (
            <div className="flex justify-between text-neutral-600">
              <dt>Paid</dt>
              <dd>{money(paid)}</dd>
            </div>
          )}
          {due > 0 && (
            <div className="flex justify-between font-semibold text-amber-700">
              <dt>Balance due</dt>
              <dd>{money(due)}</dd>
            </div>
          )}
        </dl>
      </div>

      {showOtp && order.otp_code && (
        <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
          <p className="font-semibold">Order code</p>
          <p className="mt-1 text-xl font-semibold tracking-[0.35em]">{order.otp_code}</p>
          <p className="mt-1 text-xs text-amber-700">Show this 4-digit code to your delivery partner or at pickup</p>
        </div>
      )}

      {order.notes && <p className="mt-5 text-neutral-600">Note: {order.notes}</p>}

      {/* Footer sits at the bottom of the sheet */}
      <footer className="invoice-footer mt-8 border-t border-neutral-200 pt-3 text-center text-xs text-neutral-500">
        <p className="font-medium text-neutral-700">Thank you for shopping with {shop}</p>
        <p className="mt-0.5">This is a computer-generated invoice and needs no signature</p>
      </footer>
    </div>
  );
}
