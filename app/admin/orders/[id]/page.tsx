import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSettings } from "@/lib/supabase/queries";
import { Page, PageHeader, Panel, DefinitionList, Leader, Receipt, Amount } from "@/components/admin/kit";
import { OrderManagePanel } from "@/components/admin/OrderManagePanel";
import { orderAdjustmentNet, orderLegacyCharge } from "@/lib/server/wallet";
import { OrderCustomerEdit } from "@/components/admin/OrderCustomerEdit";
import { OrderItemsEdit } from "@/components/admin/OrderItemsEdit";
import { OrderStatusBadge } from "@/components/admin/OrderStatusBadge";
import { DeleteOrderButton } from "@/components/admin/DeleteOrderButton";
import { PrintButton } from "@/components/PrintButton";
import { PrintPortal } from "@/components/PrintPortal";
import { Invoice } from "@/components/Invoice";
import { adminOrderBackLink } from "@/lib/utils/backLink";
import { formatCurrency, formatDateTime, formatPaymentMethod } from "@/lib/utils/formatters";
import type { Order, Product, Profile } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function AdminOrderDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const { id } = await params;
  const back = adminOrderBackLink((await searchParams).from);
  const supabase = await createClient();
  const settings = await getSettings();
  const currency = settings.currency_symbol;

  const [{ data }, { data: people }, { data: productList }] = await Promise.all([
    supabase.from("orders").select("*, order_items(*)").eq("id", id).single(),
    supabase.from("profiles").select("id, full_name").in("role", ["delivery", "admin"]),
    supabase.from("products").select("id, name, selling_price").eq("is_active", true).order("name"),
  ]);

  if (!data) notFound();
  const order = data as Order;

  // Wallet the payment panel can charge credit to. Signed-up users own theirs
  // directly; a walk-in's is found by the name on the order, the same way the
  // server actions resolve it.
  const walletQuery = supabase.from("wallets").select("id, balance");
  const { data: walletRow } = order.user_id
    ? await walletQuery.eq("profile_id", order.user_id).maybeSingle()
    : await (async () => {
        const name = order.customer_name?.trim();
        if (!name) return { data: null };
        const { data: c } = await supabase.from("customers").select("id").ilike("name", name).limit(1);
        const customerId = c?.[0]?.id;
        if (!customerId) return { data: null };
        return supabase.from("wallets").select("id, balance").eq("customer_id", customerId).maybeSingle();
      })();
  // A wallet row may not exist yet — it's created on first charge, so having a
  // customer at all is what decides whether credit is offered.
  const hasWalletOwner = !!order.user_id || !!order.customer_name?.trim();
  const walletBalance = walletRow ? Number(walletRow.balance) : 0;
  // What this order already moved on that wallet, so the payment panel can show
  // exactly what saving will change.
  const [orderWalletNet, orderLegacyDebit] = await Promise.all([
    walletRow ? orderAdjustmentNet(walletRow.id, order.id) : Promise.resolve(0),
    orderLegacyCharge(order.id),
  ]);

  const due = Math.max(Number(order.total_amount) - Number(order.amount_paid ?? 0), 0);

  return (
    <Page>
      <PageHeader
        back={back}
        title={order.order_number}
        meta={<OrderStatusBadge status={order.status} type={order.order_type} />}
        description={`${order.customer_name} · ${formatDateTime(order.created_at)} · ${order.is_manual ? "walk-in" : "online"} ${order.order_type}`}
        actions={
          <>
            <PrintButton label="Print invoice" />
            <DeleteOrderButton orderId={order.id} orderNumber={order.order_number} />
          </>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Panel
            title="Items"
            actions={<OrderItemsEdit order={order} products={(productList as Pick<Product, "id" | "name" | "selling_price">[]) ?? []} />}
          >
            <ul className="flex flex-col divide-y divide-line">
              {order.order_items?.map((it) => (
                <li key={it.id} className="flex items-baseline gap-3 py-2.5 text-sm first:pt-0">
                  <span className="min-w-0 flex-1 truncate text-fg">{it.product_name}</span>
                  <span className="shrink-0 font-mono text-[13px] text-fg-3">
                    {it.quantity} × {formatCurrency(it.unit_price, currency)}
                  </span>
                  <Amount value={Number(it.total_price)} currency={currency} className="w-20 shrink-0 text-right text-fg" />
                </li>
              ))}
            </ul>
            <Receipt className="mt-3 border-t border-dashed border-line-2 pt-3">
              <Leader label="Subtotal" value={<Amount value={Number(order.subtotal)} currency={currency} />} />
              {order.order_type === "delivery" && (
                <>
                  <Leader label="Delivery fee" value={<Amount value={Number(order.delivery_fee)} currency={currency} />} />
                  <p className="text-right text-xs text-fg-3">
                    Partner {formatCurrency(order.delivery_person_earning, currency)} · shop {formatCurrency(order.admin_delivery_earning, currency)}
                  </p>
                </>
              )}
              <Leader strong label="Total" value={<Amount value={Number(order.total_amount)} currency={currency} className="text-base" />} />
              {order.payment_status !== "paid" && order.status !== "cancelled" && (
                <Leader label={order.payment_status === "partial" ? "Still to collect" : "Unpaid"} value={<Amount value={due} currency={currency} />} tone="warn" />
              )}
            </Receipt>
          </Panel>

          <Panel title="Customer" actions={<OrderCustomerEdit order={order} />}>
            <DefinitionList
              items={[
                { label: "Name", value: order.customer_name },
                { label: "Phone", value: order.customer_phone || "—" },
                { label: "Room", value: order.customer_room || "—" },
                {
                  label: "Payment",
                  value:
                    order.payment_status === "partial"
                      ? `${formatPaymentMethod(order, currency)}, ${formatCurrency(order.amount_paid, currency)} of ${formatCurrency(order.total_amount, currency)} paid`
                      : `${formatPaymentMethod(order, currency)}, ${order.payment_status === "paid" ? "paid" : "unpaid"}`,
                },
                ...(order.status === "cancelled" && order.cancel_reason ? [{ label: "Cancelled because", value: order.cancel_reason }] : []),
                ...(order.notes ? [{ label: "Note", value: order.notes }] : []),
              ]}
            />
          </Panel>

          <Panel title="Invoice" description={order.invoice_number ?? undefined}>
            <div className="overflow-hidden rounded-card">
              <Invoice order={order} settings={settings} />
            </div>
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-20">
          <OrderManagePanel
            order={order}
            deliveryPeople={(people as Pick<Profile, "id" | "full_name">[]) ?? []}
            hasWalletOwner={hasWalletOwner}
            walletBalance={walletBalance}
            orderWalletNet={orderWalletNet}
            orderLegacyDebit={orderLegacyDebit}
          />
        </div>
      </div>

      <PrintPortal>
        <Invoice order={order} settings={settings} />
      </PrintPortal>
    </Page>
  );
}
