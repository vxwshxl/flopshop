import { createClient } from "@/lib/supabase/server";
import { getCurrentSeason, getSettings } from "@/lib/supabase/queries";
import { Page, PageHeader, Stat, StatGrid } from "@/components/admin/kit";
import { RealtimeRefresh } from "@/components/RealtimeRefresh";
import { ShareholderSettlements, type HolderView } from "@/components/admin/ShareholderSettlements";
import { ShareholdersManager, type LinkUser } from "@/components/admin/ShareholdersManager";
import { formatCurrency } from "@/lib/utils/formatters";
import type { ShareholderSettlement, Shareholder } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function ShareholdersPage() {
  const supabase = await createClient();
  const [settings, season] = await Promise.all([getSettings(), getCurrentSeason()]);
  const seasonStart = season?.started_at ?? null;
  const currency = settings.currency_symbol ?? "₹";

  const [{ data: duesRaw }, { data: shareholdersRaw }, { data: settlementsRaw }, { data: usersRaw }] = await Promise.all([
    // Each holder's dues, added up by the database (admin_shareholder_dues).
    supabase.rpc("admin_shareholder_dues"),
    supabase.from("shareholders").select("*").order("sort_order", { ascending: true }),
    supabase.from("shareholder_settlements").select("*").order("settled_through", { ascending: false }),
    supabase.from("profiles").select("id, email, full_name").order("full_name"),
  ]);

  const dues = (duesRaw as { pool: number; holders: Record<string, { base: number; share: number; carry: number; amount: number }> } | null) ?? {
    pool: 0,
    holders: {},
  };
  const shareholders = (shareholdersRaw as Shareholder[]) ?? [];
  const settlements = (settlementsRaw as ShareholderSettlement[]) ?? [];
  const users = (usersRaw as LinkUser[]) ?? [];
  const userById = new Map(users.map((u) => [u.id, u]));

  const holders: HolderView[] = shareholders.map((sh) => {
    const d = dues.holders[sh.id] ?? { base: 0, share: 0, carry: 0, amount: 0 };
    const base = Number(d.base);
    const share = Number(d.share);
    const carry = Number(d.carry);
    const amount = Number(d.amount);
    const linked = sh.profile_id ? userById.get(sh.profile_id) : undefined;
    return {
      id: sh.id,
      name: sh.name,
      type: sh.type,
      share_percent: Number(sh.share_percent),
      profit_from: sh.profit_from,
      is_active: sh.is_active,
      linkedLabel: linked ? linked.full_name || linked.email || "Linked account" : null,
      outstandingBase: base,
      outstandingShare: share,
      outstandingCarry: carry,
      outstandingAmount: amount,
      history: settlements
        .filter((s) => s.shareholder_id === sh.id)
        .map((s) => ({
          id: s.id,
          amount: Number(s.amount),
          carry_forward: Number(s.carry_forward ?? 0),
          profit_base: Number(s.profit_base),
          settled_through: s.settled_through,
          status: s.status,
          method: (s as ShareholderSettlement & { method?: "cash" | "upi" | null }).method ?? null,
          confirmed_at: s.confirmed_at,
          note: s.note,
          created_at: s.created_at,
        })),
    };
  });

  const totalOutstanding = holders
    .filter((h) => h.is_active)
    .reduce((s, h) => s + h.outstandingAmount, 0);
  const inSeason = (iso: string) => !seasonStart || iso >= seasonStart;
  const totalDistributed = settlements.filter((x) => inSeason(x.created_at)).reduce((s, x) => s + Number(x.amount), 0);
  const profitPool = Number(dues.pool);

  return (
    <Page>
      <RealtimeRefresh table="orders" channel="admin:shareholders:orders" />
      <RealtimeRefresh table="shareholders" channel="admin:shareholders:roster" />
      <RealtimeRefresh table="shareholder_settlements" channel="admin:shareholders:settlements" />
      <PageHeader
        title="Shareholders"
        description="Each shareholder is paid their cut of the profit at their own time. Record whether it went out in cash or by UPI"
      />
      <StatGrid cols={3}>
        <Stat label="Owed now" value={formatCurrency(totalOutstanding, currency)} hint="Across active shareholders" emphasis />
        <Stat label={season ? "Paid out this season" : "Paid out in total"} value={formatCurrency(totalDistributed, currency)} />
        <Stat label={season ? "Profit this season" : "Profit to date"} value={formatCurrency(profitPool, currency)} hint="Item margin plus the shop's delivery share" />
      </StatGrid>
      <ShareholderSettlements holders={holders} currency={currency} />
      <ShareholdersManager shareholders={shareholders} users={users} />
    </Page>
  );
}
