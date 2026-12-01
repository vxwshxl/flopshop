import { createClient } from "@/lib/supabase/server";
import { daysAgoISO } from "@/lib/utils/formatters";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { getCurrentSeason, getSettings } from "@/lib/supabase/queries";
import { loadOrderFormData } from "@/lib/server/orderForm";
import { OrdersTable, type OrderWindow } from "@/components/admin/OrdersTable";
import { RealtimeRefresh } from "@/components/RealtimeRefresh";
import type { Order, Profile } from "@/lib/types";

export const dynamic = "force-dynamic";

const ORDER_COLUMNS =
  "id, order_number, user_id, customer_name, customer_phone, customer_room, order_type, status, subtotal, delivery_fee, total_amount, delivery_person_id, payment_method, payment_status, amount_paid, paid_cash, paid_upi, notes, is_manual, invoice_number, created_at, cancel_reason, order_items(id, product_id, product_name, quantity, unit_price, total_price), delivery_person:profiles!orders_delivery_person_id_fkey(id, full_name)";

/**
 * Orders loads a window, not the whole history: the current season (or the
 * last 90 days before any season), plus every order that still owes money,
 * whenever it was placed — so "To collect" is always complete. `?window=all`
 * loads everything.
 */
export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string; day?: string; pay?: string; q?: string; new?: string }>;
}) {
  const supabase = await createClient();
  const [sp, settings, season, form] = await Promise.all([searchParams, getSettings(), getCurrentSeason(), loadOrderFormData()]);

  const windowKey: OrderWindow = sp.window === "all" ? "all" : sp.window === "90d" ? "90d" : season ? "season" : "90d";
  // An explicit day (from the cash book) widens the window enough to include it.
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? sp.day : null;
  let since: string | null =
    windowKey === "all"
      ? null
      : windowKey === "season" && season
        ? season.started_at
        : daysAgoISO(90);
  if (day && since && new Date(`${day}T00:00:00+05:30`).toISOString() < since) since = new Date(`${day}T00:00:00+05:30`).toISOString();

  const [windowed, owing, { data: people }] = await Promise.all([
    fetchAllRows<Order>((from, to) => {
      let q = supabase.from("orders").select(ORDER_COLUMNS);
      if (since) q = q.gte("created_at", since);
      return q.order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, to);
    }),
    since
      ? fetchAllRows<Order>((from, to) =>
          supabase
            .from("orders")
            .select(ORDER_COLUMNS)
            .lt("created_at", since)
            .neq("status", "cancelled")
            .in("payment_status", ["pending", "partial"])
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to)
        )
      : Promise.resolve([] as Order[]),
    supabase.from("profiles").select("id, full_name, role").in("role", ["delivery", "admin"]),
  ]);

  return (
    <>
      <RealtimeRefresh table="orders" channel="admin:orders" />
      <OrdersTable
        orders={[...windowed, ...owing]}
        olderOwing={owing.length}
        deliveryPeople={(people as Pick<Profile, "id" | "full_name" | "role">[]) ?? []}
        settings={settings}
        window={windowKey}
        hasSeason={!!season}
        initial={{ day, pay: sp.pay ?? null, q: sp.q ?? null, openNew: sp.new === "1" }}
        form={form}
      />
    </>
  );
}
