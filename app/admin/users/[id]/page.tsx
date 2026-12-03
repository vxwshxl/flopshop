import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSettings } from "@/lib/supabase/queries";
import { Page, PageHeader, Panel, Stat, StatGrid, DefinitionList } from "@/components/admin/kit";
import { Badge } from "@/components/ui/badge";
import { UserOrdersTable } from "@/components/admin/UserOrdersTable";
import { orderBalance } from "@/lib/utils/orderHelpers";
import { WalletPanel } from "@/components/admin/WalletPanel";
import { RealtimeRefresh } from "@/components/RealtimeRefresh";
import { getWalletWithTransactions } from "@/lib/server/wallet";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/utils/formatters";
import type { Order, Profile } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function AdminUserDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const settings = await getSettings();
  const currency = settings.currency_symbol ?? "₹";

  const [{ data: profile }, { data: orderData }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", id).single(),
    supabase.from("orders").select("*").eq("user_id", id).order("created_at", { ascending: false }),
  ]);

  if (!profile) notFound();
  const user = profile as Profile;
  const orders = (orderData as Order[]) ?? [];

  const { wallet, transactions } = await getWalletWithTransactions({ profileId: id });

  const completed = orders.filter((o) => o.status !== "cancelled");
  const totalSpent = completed.reduce((s, o) => s + o.total_amount, 0);

  const outstanding = completed.reduce((s, o) => s + orderBalance(o), 0);
  const balance = wallet ? Number(wallet.balance) : 0;

  return (
    <Page>
      <RealtimeRefresh table="orders" channel={`admin:user-orders:${id}`} />
      <PageHeader
        back={{ href: "/admin/users", label: "Users" }}
        title={user.full_name ?? user.email ?? "User"}
        description={`${user.email ?? ""} · joined ${formatDate(user.created_at)}`}
        meta={
          <span className="inline-flex gap-2">
            <Badge tone={user.role === "admin" ? "accent" : user.role === "banned" ? "danger" : "neutral"}>{user.role[0].toUpperCase() + user.role.slice(1)}</Badge>
            {!user.is_active && <Badge tone="neutral">Deactivated</Badge>}
          </span>
        }
      />
      <StatGrid cols={4}>
        <Stat label="Unpaid" value={formatCurrency(outstanding, currency)} tone={outstanding > 0 ? "warn" : undefined} />
        <Stat label={balance < 0 ? "Wallet debt" : "Wallet credit"} value={formatCurrency(Math.abs(balance), currency)} tone={balance < 0 ? "warn" : undefined} />
        <Stat label="Spent" value={formatCurrency(totalSpent, currency)} hint="Excludes cancelled" />
        <Stat label="Orders" value={orders.length} />
      </StatGrid>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <UserOrdersTable orders={orders} currency={currency} backTo={`/admin/users/${id}`} />
        <div className="flex flex-col gap-4">
          <Panel title="Details">
            <DefinitionList
              className="sm:grid-cols-1"
              items={[
                { label: "Phone", value: user.phone ?? "—" },
                { label: "Room", value: [user.hostel_block, user.room_number && `Rm ${user.room_number}`].filter(Boolean).join(", ") || "—" },
                { label: "Last active", value: user.last_active_at ? formatDateTime(user.last_active_at) : "—" },
              ]}
            />
          </Panel>
          <Panel title="Wallet">
            <WalletPanel owner={{ profileId: id }} initialBalance={balance} transactions={transactions} currency={currency} />
          </Panel>
        </div>
      </div>
    </Page>
  );
}
