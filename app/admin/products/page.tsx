import Link from "next/link";
import { Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getSettings } from "@/lib/supabase/queries";
import { Page, PageHeader } from "@/components/admin/kit";
import { Button } from "@/components/ui/button";
import { ProductsTable } from "@/components/admin/ProductsTable";
import { RealtimeRefresh } from "@/components/RealtimeRefresh";
import type { Category, Product } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function AdminProductsPage({ searchParams }: { searchParams: Promise<{ stock?: string }> }) {
  const supabase = await createClient();
  const [{ stock }, settings, { data: products }, { data: categories }] = await Promise.all([
    searchParams,
    getSettings(),
    supabase.from("products").select("*, product_categories(category_id)").order("created_at", { ascending: false }),
    supabase.from("categories").select("*").order("sort_order"),
  ]);
  const list = (products as Product[]) ?? [];
  const active = list.filter((p) => p.is_active).length;

  return (
    <Page>
      <RealtimeRefresh table="products" channel="admin:products" />
      <RealtimeRefresh table="categories" channel="admin:categories" />
      <RealtimeRefresh table="product_categories" channel="admin:product_categories" />
      <PageHeader
        title="Products"
        meta={`${list.length}`}
        description={`${active} in the store · type a number in Stock to correct a count, it saves by itself`}
        actions={
          <>
            <Link href="/admin/purchases/new">
              <Button variant="outline">Restock</Button>
            </Link>
            <Link href="/admin/products/new">
              <Button>
                <Plus /> New product
              </Button>
            </Link>
          </>
        }
      />
      <ProductsTable
        products={list}
        categories={(categories as Category[]) ?? []}
        currency={settings.currency_symbol ?? "₹"}
        initialStock={stock ?? null}
      />
    </Page>
  );
}
