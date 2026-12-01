import { getSettings } from "@/lib/supabase/queries";
import { loadOrderFormData } from "@/lib/server/orderForm";
import { Page, PageHeader } from "@/components/admin/kit";
import { ManualOrderForm } from "@/components/admin/ManualOrderForm";

export const dynamic = "force-dynamic";

/** Full-page version of the order form (the Orders page opens it in a slide-over). */
export default async function ManualOrderPage() {
  const [settings, form] = await Promise.all([getSettings(), loadOrderFormData()]);
  return (
    <Page>
      <PageHeader title="New order" description="Walk-in or phone order" back={{ href: "/admin/orders", label: "Orders" }} />
      <ManualOrderForm
        products={form.products}
        customers={form.customers}
        users={form.users}
        balances={form.balances}
        dues={form.dues}
        settings={settings}
      />
    </Page>
  );
}
