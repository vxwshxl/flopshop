import { createClient } from "@/lib/supabase/server";
import { getSettings } from "@/lib/supabase/queries";
import { Page, PageHeader, EmptyState } from "@/components/admin/kit";
import { PurchaseForm } from "@/components/admin/PurchaseForm";
import type { Product, Supplier } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function NewPurchasePage({
  searchParams,
}: {
  /** `?product=<id>` adds it as a line — set when coming back from New product. */
  searchParams: Promise<{ product?: string }>;
}) {
  const supabase = await createClient();
  const [{ product }, settings, { data: products }, { data: suppliers }] = await Promise.all([
    searchParams,
    getSettings(),
    supabase.from("products").select("*").eq("is_active", true).order("name"),
    supabase.from("suppliers").select("*").eq("is_active", true).order("name"),
  ]);

  return (
    <Page>
      <PageHeader
        title="New purchase"
        description="Everything from one restock trip, saved at once. Stock and costs update for every line"
        back={{ href: "/admin/purchases", label: "Purchases" }}
      />
      {(products?.length ?? 0) === 0 ? (
        <EmptyState title="No products yet" description="Add a product first, then record what you bought" />
      ) : (
        <PurchaseForm
          products={(products as Product[]) ?? []}
          suppliers={(suppliers as Supplier[]) ?? []}
          initialProductId={product}
          currency={settings.currency_symbol ?? "₹"}
        />
      )}
    </Page>
  );
}
