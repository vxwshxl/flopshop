import { getCurrentSeason, getSettings } from "@/lib/supabase/queries";
import { loadCashBookPage } from "@/lib/server/cashbook";
import { RealtimeRefresh } from "@/components/RealtimeRefresh";
import { CashBookView } from "@/components/admin/CashBookView";
import { istDateString } from "@/lib/utils/formatters";

export const dynamic = "force-dynamic";

export default async function CashBookPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [sp, settings, season] = await Promise.all([searchParams, getSettings(), getCurrentSeason()]);
  // Counts from the season start once there is one; "all" shows everything.
  const allTime = sp.scope === "all" || !season;
  const book = await loadCashBookPage(allTime ? null : season.started_at, sp);

  return (
    <>
      <RealtimeRefresh table="cash_entries" channel="admin:cashbook" />
      <CashBookView
        book={book}
        currency={settings.currency_symbol ?? "₹"}
        season={season ? { name: season.name, startedOn: istDateString(season.started_at) } : null}
        allTime={allTime}
        today={istDateString()}
      />
    </>
  );
}
