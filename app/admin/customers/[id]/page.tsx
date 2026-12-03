import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { getSettings } from "@/lib/supabase/queries";
import { Page, PageHeader, Panel, Stat, StatGrid, DefinitionList } from "@/components/admin/kit";
import { CustomerEditButton } from "@/components/admin/CustomerEditButton";
import { UserOrdersTable } from "@/components/admin/UserOrdersTable";
import { orderBalance } from "@/lib/utils/orderHelpers";
import { WalletPanel } from "@/components/admin/WalletPanel";
import { RealtimeRefresh } from "@/components/RealtimeRefresh";
import { getWalletWithTransactions } from "@/lib/server/wallet";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/utils/formatters";
import type { Customer, Hostel, Order } from "@/lib/types";

export const dynamic = "force-dynamic";

/** Escape LIKE wildcards so a name containing % or _ still matches exactly. */
function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export default async function AdminCustomerDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const settings = await getSettings();
  const currency = settings.currency_symbol ?? "₹";

  const { data: customerData } = await supabase.from("customers").select("*").eq("id", id).single();
  if (!customerData) notFound();
  const customer = customerData as Customer;

  const { data: hostelsData } = await supabase
    .from("hostels")
    .select("*")
    .eq("is_active", true)
    .order("name");

  // Orders carry a name snapshot rather than a customer FK, so history is matched
  // by name (case-insensitive, the same rule `upsertCustomerByName` and merging use).
  // Lifetime spend and outstanding are summed over this list, so it pages
  // rather than truncating at 1000 once a regular has been coming long enough.
  const orders = await fetchAllRows<Order>((from, to) =>
    supabase
      .from("orders")
      .select("*")
      .ilike("customer_name", escapeLike(customer.name))
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to)
  );

  const { wallet, transactions } = await getWalletWithTransactions({ customerId: id });
  const balance = wallet ? Number(wallet.balance) : 0;

  const completed = orders.filter((o) => o.status !== "cancelled");
  const totalSpent = completed.reduce((s, o) => s + o.total_amount, 0);
  const outstanding = completed.reduce((s, o) => s + orderBalance(o), 0);
  const lastOrder = orders[0];

  return (
    <Page>
      <RealtimeRefresh table="orders" channel={`admin:customer-orders:${id}`} />
      <PageHeader
        back={{ href: "/admin/customers", label: "Customers" }}
        title={customer.name}
        description={`Walk-in customer since ${formatDate(customer.created_at)}${lastOrder ? ` · last order ${formatDateTime(lastOrder.created_at)}` : ""}`}
        actions={<CustomerEditButton customer={customer} hostels={(hostelsData as Hostel[]) ?? []} />}
      />
      <StatGrid cols={4}>
        <Stat label="Unpaid" value={formatCurrency(outstanding, currency)} tone={outstanding > 0 ? "warn" : undefined} hint={outstanding > 0 ? "Across their orders" : "All settled"} href={outstanding > 0 ? `/admin/orders?pay=unsettled&q=${encodeURIComponent(customer.name)}` : undefined} />
        <Stat label={balance < 0 ? "Wallet debt" : "Wallet credit"} value={formatCurrency(Math.abs(balance), currency)} tone={balance < 0 ? "warn" : undefined} />
        <Stat label="Spent" value={formatCurrency(totalSpent, currency)} hint="Excludes cancelled" />
        <Stat label="Orders" value={orders.length} hint={`${completed.length} completed`} />
      </StatGrid>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <UserOrdersTable orders={orders} currency={currency} emptyText="No orders yet" backTo={`/admin/customers/${id}`} />
        <div className="flex flex-col gap-4">
          <Panel title="Details">
            <DefinitionList
              className="sm:grid-cols-1"
              items={[
                { label: "Phone", value: customer.phone || "—" },
                { label: "Email", value: customer.email ?? "—" },
                { label: "Room", value: [customer.hostel_block, customer.room_number && `Rm ${customer.room_number}`].filter(Boolean).join(", ") || "—" },
              ]}
            />
          </Panel>
          <Panel title="Wallet">
            <WalletPanel owner={{ customerId: id }} initialBalance={balance} transactions={transactions} currency={currency} />
          </Panel>
        </div>
      </div>
    </Page>
  );
}
