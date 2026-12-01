import { createClient } from "@/lib/supabase/server";
import { getSettings } from "@/lib/supabase/queries";
import { Page, PageHeader, Stat, StatGrid } from "@/components/admin/kit";
import { RealtimeRefresh } from "@/components/RealtimeRefresh";
import { WalletTopups, type TopupRow } from "@/components/admin/WalletTopups";
import { WalletsTable, type WalletRow } from "@/components/admin/WalletsTable";
import { formatCurrency } from "@/lib/utils/formatters";

export const dynamic = "force-dynamic";

type RawTopup = {
  id: string;
  amount: number;
  method: "cash" | "upi";
  reference: string | null;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  profile: { full_name: string | null; email: string | null } | null;
};

type RawWallet = {
  id: string;
  balance: number;
  updated_at: string;
  profile_id: string | null;
  customer_id: string | null;
  profile: { full_name: string | null; email: string | null } | null;
  customer: { name: string; phone: string | null } | null;
};

export default async function AdminWalletPage() {
  const supabase = await createClient();
  const [settings, { data }, { data: walletData }] = await Promise.all([
    getSettings(),
    supabase
      .from("wallet_topup_requests")
      .select("id, amount, method, reference, status, created_at, profile:profiles(full_name, email)")
      .order("created_at", { ascending: false })
      .limit(60),
    supabase
      .from("wallets")
      .select("id, balance, updated_at, profile_id, customer_id, profile:profiles(full_name, email), customer:customers(name, phone)"),
  ]);
  const currency = settings.currency_symbol ?? "₹";

  const rows: TopupRow[] = ((data as unknown as RawTopup[]) ?? []).map((r) => ({
    id: r.id,
    amount: Number(r.amount),
    method: r.method,
    reference: r.reference,
    status: r.status,
    created_at: r.created_at,
    name: r.profile?.full_name ?? r.profile?.email ?? "User",
    email: r.profile?.email ?? null,
  }));
  const pending = rows.filter((r) => r.status === "pending");
  const history = rows.filter((r) => r.status !== "pending").slice(0, 12);

  const wallets: WalletRow[] = ((walletData as unknown as RawWallet[]) ?? []).map((w) => ({
    id: w.id,
    balance: Number(w.balance),
    updated_at: w.updated_at,
    kind: w.profile_id ? "user" : "customer",
    ownerId: (w.profile_id ?? w.customer_id)!,
    name: w.profile?.full_name ?? w.profile?.email ?? w.customer?.name ?? "Unknown",
    detail: w.profile ? w.profile.email : w.customer?.phone ?? null,
  }));
  const credit = wallets.filter((w) => w.balance > 0).reduce((s, w) => s + w.balance, 0);
  const owed = wallets.filter((w) => w.balance < 0).reduce((s, w) => s - w.balance, 0);

  return (
    <Page>
      <RealtimeRefresh table="wallet_topup_requests" channel="admin:wallet:topups" />
      <RealtimeRefresh table="wallets" channel="admin:wallet:wallets" />
      <PageHeader title="Wallets" description="Store credit customers have paid in advance, and debt they owe. Balances carry over between seasons" />
      <StatGrid cols={3}>
        <Stat label="Credit held" value={formatCurrency(credit, currency)} hint="The shop owes this in goods" />
        <Stat label="Owed by customers" value={formatCurrency(owed, currency)} tone={owed > 0 ? "warn" : undefined} />
        <Stat label="Waiting for approval" value={pending.length} emphasis={pending.length > 0} hint="Top-up requests" />
      </StatGrid>
      <WalletTopups pending={pending} history={history} currency={currency} />
      <WalletsTable wallets={wallets} currency={currency} />
    </Page>
  );
}
