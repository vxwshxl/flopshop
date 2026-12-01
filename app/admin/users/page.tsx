import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { Page, PageHeader } from "@/components/admin/kit";
import { UsersTable } from "@/components/admin/UsersTable";
import { RealtimeRefresh } from "@/components/RealtimeRefresh";
import type { Profile } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const supabase = await createClient();
  const [{ data: users }, orders, { data: walletRows }] = await Promise.all([
    supabase.from("profiles").select("*").order("created_at", { ascending: false }),
    fetchAllRows<{ user_id: string }>((from, to) =>
      supabase.from("orders").select("user_id").not("user_id", "is", null).order("id").range(from, to)
    ),
    supabase.from("wallets").select("profile_id, balance").not("profile_id", "is", null),
  ]);

  const orderCounts: Record<string, number> = {};
  orders.forEach((o) => (orderCounts[o.user_id] = (orderCounts[o.user_id] ?? 0) + 1));
  const balances: Record<string, number> = {};
  for (const w of (walletRows as { profile_id: string; balance: number }[] | null) ?? []) balances[w.profile_id] = Number(w.balance);
  const list = (users as Profile[]) ?? [];

  return (
    <Page>
      <RealtimeRefresh table="profiles" channel="admin:profiles" />
      <PageHeader title="Users" meta={`${list.length}`} description="Everyone who signed in with Google. Set roles for admins and delivery partners here" />
      <UsersTable users={list} orderCounts={orderCounts} balances={balances} />
    </Page>
  );
}
