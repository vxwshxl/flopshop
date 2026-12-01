import Link from "next/link";
import { Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { getCurrentSeason, getSettings } from "@/lib/supabase/queries";
import { Page, PageHeader, Stat, StatGrid } from "@/components/admin/kit";
import { Button } from "@/components/ui/button";
import { formatCurrency, istDateString } from "@/lib/utils/formatters";
import { RealtimeRefresh } from "@/components/RealtimeRefresh";
import { PurchasesTable, type PurchaseRow } from "@/components/admin/PurchasesTable";
import type { Supplier } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function PurchasesPage({ searchParams }: { searchParams: Promise<{ batch?: string }> }) {
  const supabase = await createClient();
  const [{ batch }, settings, season] = await Promise.all([searchParams, getSettings(), getCurrentSeason()]);
  const currency = settings.currency_symbol ?? "₹";

  const [list, { data: suppliers }] = await Promise.all([
    fetchAllRows<PurchaseRow>((from, to) =>
      supabase
        .from("purchases")
        .select("*, batch:purchase_batches(id, method, paid_cash)")
        .order("purchase_date", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to)
    ),
    supabase.from("suppliers").select("*").eq("is_active", true).order("name"),
  ]);

  const seasonDay = season ? istDateString(season.started_at) : null;
  const inScope = seasonDay ? list.filter((p) => p.purchase_date >= seasonDay) : list;
  const sum = (rows: PurchaseRow[]) => rows.reduce((s, p) => s + Number(p.total_cost), 0);
  const method = (p: PurchaseRow) => p.batch?.method ?? p.payment_method ?? null;
  const cash = inScope.reduce((s, p) => {
    const m = method(p);
    if (m === "cash") return s + Number(p.total_cost);
    return s;
  }, 0);
  const upi = inScope.reduce((s, p) => (method(p) === "upi" ? s + Number(p.total_cost) : s), 0);
  const untagged = inScope.filter((p) => !method(p));

  return (
    <Page>
      <RealtimeRefresh table="purchases" channel="admin:purchases" />
      <PageHeader
        title="Purchases"
        meta={`${list.length}`}
        description="Stock bought for the shop, and how each trip was paid"
        actions={
          <Link href="/admin/purchases/new">
            <Button>
              <Plus /> New purchase
            </Button>
          </Link>
        }
      />
      <StatGrid cols={4}>
        <Stat label={season ? "Spent this season" : "Spent in total"} value={formatCurrency(Math.round(sum(inScope)), currency)} hint={`${inScope.length} lines`} emphasis />
        <Stat label="Paid in cash" value={formatCurrency(Math.round(cash), currency)} />
        <Stat label="Paid by UPI" value={formatCurrency(Math.round(upi), currency)} />
        <Stat
          label="Not tagged"
          value={formatCurrency(Math.round(sum(untagged)), currency)}
          hint={untagged.length ? `${untagged.length} lines without cash or UPI` : "Every line is tagged"}
          tone={untagged.length ? "warn" : undefined}
        />
      </StatGrid>
      <PurchasesTable purchases={list} suppliers={(suppliers as Supplier[]) ?? []} currency={currency} batchFilter={batch ?? null} />
    </Page>
  );
}
