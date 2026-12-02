import { getSettings } from "@/lib/supabase/queries";
import { loadOrdersPage } from "@/lib/server/ordersPage";
import { Page, PageHeader } from "@/components/admin/kit";
import { InvoicesList } from "@/components/admin/InvoicesList";

export const dynamic = "force-dynamic";

/** Every order has an invoice; one page at a time, searched in the database. */
export default async function InvoicesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const [settings, page] = await Promise.all([getSettings(), loadOrdersPage(sp)]);
  return (
    <Page>
      <PageHeader title="Invoices" meta={`${page.all}`} description="Every order has an invoice. Open one to preview or print it" />
      <InvoicesList orders={page.rows} total={page.total} revenue={page.revenue} settings={settings} />
    </Page>
  );
}
