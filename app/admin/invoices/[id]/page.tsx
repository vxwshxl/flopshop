import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSettings } from "@/lib/supabase/queries";
import { Page, PageHeader } from "@/components/admin/kit";
import { Invoice } from "@/components/Invoice";
import { PrintButton } from "@/components/PrintButton";
import { PrintPortal } from "@/components/PrintPortal";
import type { Order } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function InvoiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const settings = await getSettings();

  const { data } = await supabase.from("orders").select("*, order_items(*)").eq("id", id).single();
  if (!data) notFound();
  const order = data as Order;

  return (
    <Page>
      <PageHeader
        back={{ href: "/admin/invoices", label: "Invoices" }}
        title={order.invoice_number ?? order.order_number}
        description={`${order.customer_name} · order ${order.order_number}`}
        actions={<PrintButton label="Print" />}
      />
      <div className="mx-auto w-full max-w-3xl overflow-hidden rounded-card shadow-[0_20px_50px_-20px_rgba(0,0,0,0.8)]">
        <Invoice order={order} settings={settings} />
      </div>

      <PrintPortal>
        <Invoice order={order} settings={settings} />
      </PrintPortal>
    </Page>
  );
}
