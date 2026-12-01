import { createClient } from "@/lib/supabase/server";
import { getSettings } from "@/lib/supabase/queries";
import { Page, PageHeader } from "@/components/admin/kit";
import { SettingsForm } from "@/components/admin/SettingsForm";
import { SeasonPanel, type SeasonRow } from "@/components/admin/SeasonPanel";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const supabase = await createClient();
  const [settings, { data: seasons }, { count: stocked }] = await Promise.all([
    getSettings(),
    supabase
      .from("seasons")
      .select("id, name, started_at, opening_cash, opening_upi, note, stock_snapshot")
      .order("started_at", { ascending: false }),
    supabase.from("products").select("id", { count: "exact", head: true }).neq("current_stock", 0),
  ]);
  return (
    <Page>
      <PageHeader title="Settings" description="Shop details, delivery pricing, the storefront and seasons" />
      <SeasonPanel seasons={(seasons as SeasonRow[]) ?? []} stockedProducts={stocked ?? 0} currency={settings.currency_symbol ?? "₹"} />
      <SettingsForm settings={settings} />
    </Page>
  );
}
