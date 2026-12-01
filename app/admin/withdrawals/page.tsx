import { createClient } from "@/lib/supabase/server";
import { getCurrentSeason, getSettings } from "@/lib/supabase/queries";
import { Page, PageHeader, Stat, StatGrid } from "@/components/admin/kit";
import { RealtimeRefresh } from "@/components/RealtimeRefresh";
import { WithdrawalsManager } from "@/components/admin/WithdrawalsManager";
import { formatCurrency, istDateString } from "@/lib/utils/formatters";
import type { Withdrawal } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function WithdrawalsPage() {
  const supabase = await createClient();
  const [settings, season, { data }] = await Promise.all([
    getSettings(),
    getCurrentSeason(),
    supabase.from("withdrawals").select("*").order("date", { ascending: false }),
  ]);
  const currency = settings.currency_symbol ?? "₹";
  const rows = (data as Withdrawal[]) ?? [];
  const from = season ? istDateString(season.started_at) : null;
  const scoped = from ? rows.filter((w) => w.date >= from) : rows;
  const sum = (m?: "cash" | "upi") => scoped.filter((w) => !m || w.method === m).reduce((s, w) => s + Number(w.amount), 0);

  return (
    <Page>
      <RealtimeRefresh table="withdrawals" channel="admin:withdrawals" />
      <PageHeader title="Withdrawals" meta={`${rows.length}`} description="Money taken out of the shop. Each one comes off the cash or UPI balance in the cash book" />
      <StatGrid cols={3}>
        <Stat label={season ? "Withdrawn this season" : "Withdrawn in total"} value={formatCurrency(sum(), currency)} hint={`${scoped.length} withdrawals`} emphasis />
        <Stat label="From cash" value={formatCurrency(sum("cash"), currency)} />
        <Stat label="From UPI" value={formatCurrency(sum("upi"), currency)} />
      </StatGrid>
      <WithdrawalsManager withdrawals={rows} currency={currency} />
    </Page>
  );
}
