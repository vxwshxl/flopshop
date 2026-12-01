import { createClient } from "@/lib/supabase/server";
import { Page, PageHeader } from "@/components/admin/kit";
import { ProductForm } from "@/components/admin/ProductForm";
import type { Category } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function NewProductPage({
  searchParams,
}: {
  /** `?returnTo=<path>` sends the admin back where they came from on save. */
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const supabase = await createClient();
  const [{ returnTo }, { data: categories }] = await Promise.all([
    searchParams,
    supabase.from("categories").select("*").order("sort_order"),
  ]);

  return (
    <Page>
      <PageHeader
        back={returnTo?.startsWith("/admin/purchases") ? { href: returnTo, label: "Purchase" } : { href: "/admin/products", label: "Products" }}
        title="New product"
        description={returnTo?.startsWith("/admin/purchases") ? "Saving takes you back to the purchase with this product added" : undefined}
      />
      <ProductForm categories={(categories as Category[]) ?? []} returnTo={returnTo} />
    </Page>
  );
}
