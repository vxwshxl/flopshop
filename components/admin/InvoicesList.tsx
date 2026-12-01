"use client";

import { useState } from "react";
import { FileText, Printer } from "lucide-react";
import { Invoice } from "@/components/Invoice";
import { PrintPortal } from "@/components/PrintPortal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Amount } from "@/components/admin/kit";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { byText, byNum, byDate } from "@/lib/hooks/useTableControls";
import { formatDate } from "@/lib/utils/formatters";
import type { Order, OrderItem, SettingsMap } from "@/lib/types";

type Row = Order & { order_items?: OrderItem[] };

export function InvoicesList({ orders, settings }: { orders: Row[]; settings: SettingsMap }) {
  const currency = settings.currency_symbol ?? "₹";
  const [target, setTarget] = useState<Row | null>(null);

  const columns: Column<Row>[] = [
    {
      key: "invoice",
      header: "Invoice",
      sort: byText((o) => o.invoice_number ?? o.order_number),
      mobile: "subtitle",
      cell: (o) => <span className="font-mono text-[13px] text-fg">{o.invoice_number ?? o.order_number}</span>,
    },
    { key: "customer", header: "Customer", sort: byText((o) => o.customer_name), mobile: "title", cell: (o) => <span className="text-fg">{o.customer_name}</span> },
    {
      key: "date",
      header: "Date",
      sort: byDate((o) => o.created_at),
      defaultDir: "desc",
      mobile: "meta",
      cell: (o) => <span className="whitespace-nowrap text-fg-2">{formatDate(o.created_at)}</span>,
    },
    {
      key: "items",
      header: "Items",
      align: "right",
      hideBelow: "lg",
      mobile: false,
      cell: (o) => <span className="font-mono text-fg-2">{o.order_items?.reduce((s, i) => s + i.quantity, 0) ?? 0}</span>,
    },
    { key: "total", header: "Total", align: "right", sort: byNum((o) => o.total_amount), defaultDir: "desc", mobile: "value", cell: (o) => <Amount value={Number(o.total_amount)} currency={currency} /> },
    {
      key: "paid",
      header: "Payment",
      mobile: "badge",
      cell: (o) =>
        o.status === "cancelled" ? (
          <Badge tone="danger">Cancelled</Badge>
        ) : o.payment_status === "paid" ? (
          <Badge tone="ok">Paid</Badge>
        ) : (
          <Badge tone="warn">{o.payment_status === "partial" ? "Part paid" : "Unpaid"}</Badge>
        ),
    },
    {
      key: "view",
      header: <span className="sr-only">Preview</span>,
      align: "right",
      interactive: true,
      mobile: false,
      className: "w-[1%]",
      cell: (o) => (
        <Button size="icon-sm" variant="ghost" aria-label="Preview invoice" title="Preview" onClick={() => setTarget(o)}>
          <FileText />
        </Button>
      ),
    },
  ];

  return (
    <>
      <DataTable
        rows={orders}
        columns={columns}
        rowKey={(o) => o.id}
        onRowClick={setTarget}
        persistKey="admin:invoices"
        initialSort="date"
        initialDir="desc"
        fill
        search={{ fields: (o) => [o.invoice_number, o.order_number, o.customer_name, o.customer_phone], placeholder: "Invoice number or customer" }}
        dateField={(o) => o.created_at}
        summary={(rows) => (
          <span>
            {rows.length} · <Amount value={rows.filter((o) => o.status !== "cancelled").reduce((s, o) => s + Number(o.total_amount), 0)} currency={currency} className="text-fg" />
          </span>
        )}
      />
      <Modal
        open={!!target}
        onClose={() => setTarget(null)}
        title={`Invoice ${target?.invoice_number ?? target?.order_number ?? ""}`}
        className="max-w-2xl"
        footer={
          <>
            <Button variant="ghost" onClick={() => setTarget(null)}>
              Close
            </Button>
            <Button onClick={() => window.print()}>
              <Printer /> Print
            </Button>
          </>
        }
      >
        {target && (
          <div className="rounded-card bg-white p-4">
            <Invoice order={target} settings={settings} />
          </div>
        )}
      </Modal>
      {target && (
        <PrintPortal>
          <Invoice order={target} settings={settings} />
        </PrintPortal>
      )}
    </>
  );
}
