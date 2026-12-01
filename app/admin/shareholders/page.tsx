import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { getCurrentSeason, getSettings } from "@/lib/supabase/queries";
import { Page, PageHeader, Stat, StatGrid } from "@/components/admin/kit";
import { RealtimeRefresh } from "@/components/RealtimeRefresh";
import { ShareholderSettlements, type HolderView } from "@/components/admin/ShareholderSettlements";
import { ShareholdersManager, type LinkUser } from "@/components/admin/ShareholdersManager";
import { computeProfitPool, shareholderShare, type ProfitOrder } from "@/lib/utils/shareholders";
import { formatCurrency } from "@/lib/utils/formatters";
import type { ShareholderSettlement, Shareholder } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function ShareholdersPage() {
  const supabase = await createClient();
  const [settings, season] = await Promise.all([getSettings(), getCurrentSeason()]);
  const seasonStart = season?.started_at ?? null;
  const currency = settings.currency_symbol ?? "₹";

  const [ordersRaw, { data: shareholdersRaw }, { data: settlementsRaw }, { data: usersRaw }] =
    await Promise.all([
      // Payouts are a sum over every non-cancelled order ever placed, so this
      // must not stop at PostgREST's 1000-row cap — a short read here quietly
      // understates what each shareholder is owed.
      fetchAllRows<ProfitOrder>((from, to) =>
        supabase
          .from("orders")
          .select("created_at, status, subtotal, admin_delivery_earning, order_items(quantity, cost_price)")
          .not("status", "eq", "cancelled")
          .order("id")
          .range(from, to)
      ),
      supabase.from("shareholders").select("*").order("sort_order", { ascending: true }),
      supabase
        .from("shareholder_settlements")
        .select("*")
        .order("settled_through", { ascending: false }),
      supabase.from("profiles").select("id, email, full_name").order("full_name"),
    ]);

  const orders = ordersRaw;
  const shareholders = (shareholdersRaw as Shareholder[]) ?? [];
  const settlements = (settlementsRaw as ShareholderSettlement[]) ?? [];
  const users = (usersRaw as LinkUser[]) ?? [];
  const userById = new Map(users.map((u) => [u.id, u]));

  // Each shareholder's own last cutoff → their outstanding since then, plus the
  // change that settlement deliberately left in their share.
  const lastCutoff = new Map<string, string>();
  const lastCarry = new Map<string, number>();
  for (const s of settlements) {
    if (!lastCutoff.has(s.shareholder_id)) {
      lastCutoff.set(s.shareholder_id, s.settled_through);
      lastCarry.set(s.shareholder_id, Number(s.carry_forward ?? 0));
    }
  }

  const holders: HolderView[] = shareholders.map((sh) => {
    // Same rule as the settle action: count from the later of their last
    // payout and the season start; pre-season carry was paid with that season.
    const last = lastCutoff.get(sh.id) ?? null;
    const seasonLater = !!seasonStart && (!last || seasonStart > last);
    const since = seasonLater ? seasonStart : last;
    const { base, share, carry, amount } = shareholderShare(orders, sh, since, seasonLater ? 0 : lastCarry.get(sh.id) ?? 0);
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
  const profitPool = computeProfitPool(orders, seasonStart);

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
