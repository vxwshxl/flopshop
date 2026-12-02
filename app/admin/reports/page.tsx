import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { getCurrentSeason, getSettings } from "@/lib/supabase/queries";
import { Page, PageHeader } from "@/components/admin/kit";
import { ReportsView, type ReportData } from "@/components/admin/ReportsView";
import { buildCreditSources, type LedgerRow } from "@/lib/utils/income";
import { computeCashDrift } from "@/lib/utils/cash-drift";
import { istDateString } from "@/lib/utils/formatters";
import type { MethodTransfer, Product, Shareholder } from "@/lib/types";

export const dynamic = "force-dynamic";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Every figure here is added up by the database (admin_report) for the chosen
 * range; the page only receives totals and short lists. The range lives in the
 * URL and defaults to all time.
 */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const supabase = await createClient();
  const [sp, settings, season] = await Promise.all([searchParams, getSettings(), getCurrentSeason()]);
  const today = istDateString();
  const to = sp.to && DAY.test(sp.to) ? sp.to : today;
  const from = sp.from && DAY.test(sp.from) ? sp.from : "2000-01-01";

  const [{ data: report, error }, { data: dues }, { data: products }, { data: shareholders }, { data: transfers }, ledger, { data: creditOrders }] =
    await Promise.all([
      supabase.rpc("admin_report", { p_from: from, p_to: to }),
      supabase.rpc("admin_shareholder_dues"),
      supabase.from("products").select("id, name, current_stock, minimum_stock, cost_price").order("name"),
      supabase.from("shareholders").select("*").eq("is_active", true).order("sort_order"),
      supabase.from("method_transfers").select("*, legs:method_transfer_legs(*)").order("date", { ascending: false }),
      // Small tables: the wallet ledger traces wallet spend back to the cash/UPI
      // that funded it, and spots cash paid out against UPI-funded credit.
      fetchAllRows<LedgerRow & { created_at: string }>((a, b) =>
        supabase.from("wallet_transactions").select("order_id, wallet_id, amount, type, method, created_at").order("created_at").order("id").range(a, b)
      ),
      supabase
        .from("orders")
        .select("id, total_amount, paid_cash, paid_upi, created_at")
        .eq("payment_method", "credit")
        .neq("status", "cancelled"),
    ]);
  if (error) throw new Error(error.message);
  const r = report as ReportData;

  // "By source": wallet spend counted against what funded the wallet.
  const sources = buildCreditSources(ledger);
  const bySource = { cash: 0, upi: 0, bank: 0, other: 0 };
  for (const o of (creditOrders as { id: string; total_amount: number; paid_cash: number; paid_upi: number; created_at: string }[]) ?? []) {
    const day = istDateString(o.created_at);
    if (day < from || day > to) continue;
    const credit = Math.max(Number(o.total_amount) - Number(o.paid_cash ?? 0) - Number(o.paid_upi ?? 0), 0);
    const mix = sources.byOrder[o.id] ?? sources.fallback;
    bySource.cash += credit * mix.cash;
    bySource.upi += credit * mix.upi;
    bySource.bank += credit * mix.bank;
    bySource.other += credit * mix.other;
  }
  const cashDrift = computeCashDrift(ledger, (transfers as MethodTransfer[]) ?? []);
  const holderDues = (dues as { holders: Record<string, { amount: number }>; pool: number } | null) ?? { holders: {}, pool: 0 };
  const split = ((shareholders as Shareholder[]) ?? []).map((sh) => ({
    id: sh.id,
    name: sh.name,
    share_percent: Number(sh.share_percent),
    amount: Number(holderDues.holders[sh.id]?.amount ?? 0),
  }));

  return (
    <Page>
      <PageHeader title="Reports" description="Sales, profit and stock for any range. Everything is added up by the database, so wide ranges stay quick" />
      <ReportsView
        report={r}
        from={sp.from && DAY.test(sp.from) ? sp.from : r.first_day ?? from}
        to={to}
        seasonStartDay={season ? istDateString(season.started_at) : null}
        settings={settings}
        bySource={bySource}
        split={split}
        products={(products as Pick<Product, "id" | "name" | "current_stock" | "minimum_stock" | "cost_price">[]) ?? []}
        transfers={((transfers as MethodTransfer[]) ?? []).filter((t) => t.date >= from && t.date <= to)}
        cashDrift={cashDrift}
      />
    </Page>
  );
}
