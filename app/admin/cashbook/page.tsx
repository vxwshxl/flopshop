import { getCurrentSeason, getSettings } from "@/lib/supabase/queries";
import { loadCashBook } from "@/lib/server/cashbook";
import { RealtimeRefresh } from "@/components/RealtimeRefresh";
import { CashBookView } from "@/components/admin/CashBookView";
import { istDateString } from "@/lib/utils/formatters";

export const dynamic = "force-dynamic";

export default async function CashBookPage({ searchParams }: { searchParams: Promise<{ scope?: string }> }) {
  const [{ scope }, settings, season] = await Promise.all([searchParams, getSettings(), getCurrentSeason()]);
  // Counts from the season start; "all" shows everything ever recorded.
  const allTime = scope === "all" || !season;
  const { flows, summary } = await loadCashBook(allTime ? null : season.started_at);

  return (
    <>
      <RealtimeRefresh table="cash_entries" channel="admin:cashbook" />
      <CashBookView
        flows={flows}
        summary={summary}
        currency={settings.currency_symbol ?? "₹"}
        season={season ? { name: season.name, startedOn: istDateString(season.started_at) } : null}
        allTime={allTime}
        today={istDateString()}
      />
    </>
  );
}
