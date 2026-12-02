import { createClient } from "@/lib/supabase/server";
import { getSettings } from "@/lib/supabase/queries";
import { loadOrdersPage } from "@/lib/server/ordersPage";
import { OrdersTable } from "@/components/admin/OrdersTable";
import { RealtimeRefresh } from "@/components/RealtimeRefresh";
import type { Profile } from "@/lib/types";

export const dynamic = "force-dynamic";

/** Orders: every order ever placed, one page at a time, filtered in the database. */
export default async function AdminOrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const [settings, page, { data: people }] = await Promise.all([
    getSettings(),
    loadOrdersPage(sp),
    supabase.from("profiles").select("id, full_name, role").in("role", ["delivery", "admin"]),
  ]);

  return (
    <>
      <RealtimeRefresh table="orders" channel="admin:orders" />
      <OrdersTable
        page={page}
        deliveryPeople={(people as Pick<Profile, "id" | "full_name" | "role">[]) ?? []}
        settings={settings}
        openNew={sp.new === "1"}
      />
    </>
  );
}
