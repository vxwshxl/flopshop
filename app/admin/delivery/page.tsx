import { createClient } from "@/lib/supabase/server";
import { getSettings } from "@/lib/supabase/queries";
import { Page, PageHeader, Panel, Stat, StatGrid } from "@/components/admin/kit";
import { formatCurrency } from "@/lib/utils/formatters";
import type { Profile, Order, DeliverySettlement } from "@/lib/types";
import { AdminDeliveryRefresh } from "@/components/admin/AdminDeliveryRefresh";
import { RealtimeRefresh } from "@/components/RealtimeRefresh";
import { DeliveryPartnersTable, type DeliveryPartnerRow } from "@/components/admin/DeliveryPartnersTable";
import {
  DeliverySettlements,
  type PendingSettlement,
  type SettlementHistoryRow,
} from "@/components/admin/DeliverySettlements";

export const dynamic = "force-dynamic";

const FIVE_MIN = 5 * 60 * 1000;

export default async function AdminDeliveryPage() {
  const supabase = await createClient();
  const settings = await getSettings();
  const currency = settings.currency_symbol;
  const now = new Date();

  const [{ data: partners }, { data: ordersRaw }, { data: unsettledRaw }, { data: settlementsRaw }] =
    await Promise.all([
      supabase
        .from("profiles")
        .select("id, full_name, email, phone, room_number, hostel_block, is_online, last_active_at, created_at")
        .in("role", ["delivery", "admin"]),
      supabase
        .from("orders")
        .select("id, order_number, customer_name, delivery_person_id, status, delivery_person_earning, total_amount, updated_at")
        .eq("order_type", "delivery")
        .not("status", "in", "(cancelled)"),
      // Delivered, not-yet-settled delivery orders → drive the pending payouts.
      supabase
        .from("orders")
        .select("delivery_person_id, payment_method, total_amount, cash_collected, delivery_person_earning")
        .eq("order_type", "delivery")
        .eq("status", "delivered")
        .is("settlement_id", null),
      supabase
        .from("delivery_settlements")
        .select("id, delivery_person_id, order_count, net_amount, created_at, confirmed, confirmed_at")
        .order("created_at", { ascending: false })
        .limit(20),
    ]);

  const deliveryPartners = (partners as Profile[]) ?? [];
  const orders = (ordersRaw as Pick<Order, "id" | "order_number" | "customer_name" | "delivery_person_id" | "status" | "delivery_person_earning" | "total_amount" | "updated_at">[]) ?? [];

  const isActive = (p: typeof deliveryPartners[number]) =>
    p.is_online && p.last_active_at && now.getTime() - new Date(p.last_active_at).getTime() < FIVE_MIN;

  const activeCount = deliveryPartners.filter(isActive).length;
  const totalPartners = deliveryPartners.length;

  // Per-partner stats
  const partnerStats: DeliveryPartnerRow[] = deliveryPartners.map((p) => {
    const myOrders = orders.filter((o) => o.delivery_person_id === p.id);
    const delivered = myOrders.filter((o) => o.status === "delivered");
    const inProgress = myOrders.filter((o) => o.status === "out_for_delivery");
    const totalEarnings = delivered.reduce((s, o) => s + Number(o.delivery_person_earning), 0);

    // Sort recent deliveries desc
    const recentDeliveries = [...myOrders].sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());

    return {
      id: p.id,
      full_name: p.full_name,
      phone: p.phone,
      email: p.email,
      room_number: p.room_number,
      hostel_block: p.hostel_block,
      created_at: p.created_at,
      active: Boolean(isActive(p)),
      deliveredCount: delivered.length,
      inProgressCount: inProgress.length,
      totalEarnings,
      recentDeliveries,
    };
  });

  // Sort: active first, then by deliveredCount desc
  partnerStats.sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    return b.deliveredCount - a.deliveredCount;
  });

  const totalDelivered = orders.filter((o) => o.status === "delivered").length;
  const currentlyOut = orders.filter((o) => o.status === "out_for_delivery").length;
  const totalEarningsPaid = orders
    .filter((o) => o.status === "delivered")
    .reduce((s, o) => s + Number(o.delivery_person_earning), 0);

  // ---- Settlements: pending payouts per partner + recent history ----
  const nameById = new Map(deliveryPartners.map((p) => [p.id, p.full_name ?? "Partner"]));

  const unsettled =
    (unsettledRaw as {
      delivery_person_id: string | null;
      payment_method: string;
      total_amount: number;
      cash_collected: number | null;
      delivery_person_earning: number;
    }[]) ?? [];

  const pendingMap = new Map<string, PendingSettlement>();
  for (const o of unsettled) {
    if (!o.delivery_person_id) continue;
    const e =
      pendingMap.get(o.delivery_person_id) ??
      {
        partnerId: o.delivery_person_id,
        name: nameById.get(o.delivery_person_id) ?? "Partner",
        orderCount: 0,
        cashToCollect: 0,
        walletCredit: 0,
        net: 0,
      };
    // Cash actually taken at the door (differs from the total when the partner
    // had no change and the difference went to/from the customer's wallet).
    // Earnings are paid as store credit, so the partner hands over all of it.
    const cash = Number(o.cash_collected ?? o.total_amount);
    e.orderCount += 1;
    e.walletCredit += Number(o.delivery_person_earning);
    if ((o.payment_method ?? "").toLowerCase() !== "upi") e.cashToCollect += cash;
    e.net = e.cashToCollect;
    pendingMap.set(o.delivery_person_id, e);
  }
  const pendingSettlements = Array.from(pendingMap.values()).sort((a, b) => b.orderCount - a.orderCount);

  const settlementHistory: SettlementHistoryRow[] = (
    (settlementsRaw as DeliverySettlement[]) ?? []
  ).map((s) => ({
    id: s.id,
    name: nameById.get(s.delivery_person_id) ?? "Partner",
    order_count: s.order_count,
    net_amount: Number(s.net_amount),
    created_at: s.created_at,
    confirmed: s.confirmed,
    confirmed_at: s.confirmed_at,
  }));

  return (
    <Page>
      <AdminDeliveryRefresh />
      <RealtimeRefresh table="orders" channel="admin:delivery:orders" />
      <RealtimeRefresh table="profiles" channel="admin:delivery:profiles" />
      <RealtimeRefresh table="delivery_settlements" channel="admin:delivery:settlements" />
      <PageHeader title="Delivery" description="Partners, what they're carrying now, and settling the cash they collect" />

      <StatGrid cols={4}>
        <Stat label="Online now" value={activeCount} hint={`of ${totalPartners} partners`} emphasis={activeCount > 0} />
        <Stat label="Out for delivery" value={currentlyOut} />
        <Stat label="Delivered" value={totalDelivered} hint="All time" />
        <Stat label="Paid to partners" value={formatCurrency(totalEarningsPaid, currency ?? "₹")} hint="All time" />
      </StatGrid>

      <Panel title="Partners" flush>
        <div className="mt-1 border-t border-line">
          <DeliveryPartnersTable partners={partnerStats} currency={currency ?? "₹"} />
        </div>
      </Panel>

      <DeliverySettlements pending={pendingSettlements} history={settlementHistory} currency={currency ?? "₹"} />
    </Page>
  );
}
