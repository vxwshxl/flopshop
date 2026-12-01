import { createClient } from "@/lib/supabase/server";
import { daysAgoISO } from "@/lib/utils/formatters";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { getCurrentSeason, getSettings } from "@/lib/supabase/queries";
import { Page, PageHeader } from "@/components/admin/kit";
import { InvoicesList } from "@/components/admin/InvoicesList";
import { WindowSwitch } from "@/components/admin/WindowSwitch";
import type { Order } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ window?: string }> }) {
  const supabase = await createClient();
  const [sp, settings, season] = await Promise.all([searchParams, getSettings(), getCurrentSeason()]);
  const win = sp.window === "all" ? "all" : sp.window === "90d" || !season ? "90d" : "season";
  const since = win === "all" ? null : win === "season" && season ? season.started_at : daysAgoISO(90);

  const orders = await fetchAllRows<Order>((from, to) => {
    let q = supabase.from("orders").select("*, order_items(*)");
    if (since) q = q.gte("created_at", since);
    return q.order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, to);
  });

  return (
    <Page>
      <PageHeader
        title="Invoices"
        meta={`${orders.length}`}
        description="Every order has an invoice. Open one to preview or print it"
        actions={<WindowSwitch value={win} hasSeason={!!season} />}
      />
      <InvoicesList orders={orders} settings={settings} />
    </Page>
  );
}
