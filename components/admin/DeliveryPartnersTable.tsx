"use client";

import { useState } from "react";
import Link from "next/link";
import { formatDateTime } from "@/lib/utils/formatters";
import { Modal } from "@/components/ui/modal";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { Amount, DefinitionList, Leader, Receipt } from "@/components/admin/kit";
import { Badge } from "@/components/ui/badge";
import { byText, byNum } from "@/lib/hooks/useTableControls";
import { OrderStatusBadge } from "@/components/store/OrderStatusBadge";
import type { OrderStatus } from "@/lib/types";

export type DeliveryPartnerRow = {
  id: string;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  room_number: string | null;
  hostel_block: string | null;
  created_at: string;
  active: boolean;
  deliveredCount: number;
  inProgressCount: number;
  totalEarnings: number;
  recentDeliveries: {
    id: string;
    order_number: string;
    customer_name: string;
    status: OrderStatus;
    updated_at: string;
    delivery_person_earning: number;
  }[];
};

export function DeliveryPartnersTable({
  partners,
  currency,
}: {
  partners: DeliveryPartnerRow[];
  currency: string;
}) {
  const [selected, setSelected] = useState<DeliveryPartnerRow | null>(null);

  const columns: Column<DeliveryPartnerRow>[] = [
    {
      key: "name",
      header: "Partner",
      sort: byText((p) => p.full_name),
      mobile: "title",
      cell: (p) => (
        <div className="min-w-0">
          <p className="truncate text-fg">{p.full_name ?? "No name"}</p>
          {p.phone && <p className="font-mono text-xs text-fg-3">{p.phone}</p>}
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      mobile: "badge",
      cell: (p) => (p.active ? <Badge tone="ok" dot>Online</Badge> : <Badge tone="neutral">Offline</Badge>),
    },
    {
      key: "progress",
      header: "Out now",
      align: "right",
      sort: byNum((p) => p.inProgressCount),
      defaultDir: "desc",
      mobile: "meta",
      mobileLabel: "Out now",
      cell: (p) => <span className={`font-mono ${p.inProgressCount ? "text-accent" : "text-fg-3"}`}>{p.inProgressCount}</span>,
    },
    {
      key: "delivered",
      header: "Delivered",
      align: "right",
      sort: byNum((p) => p.deliveredCount),
      defaultDir: "desc",
      mobile: "meta",
      mobileLabel: "Delivered",
      cell: (p) => <span className="font-mono text-fg-2">{p.deliveredCount}</span>,
    },
    {
      key: "earnings",
      header: "Earned",
      align: "right",
      sort: byNum((p) => p.totalEarnings),
      defaultDir: "desc",
      mobile: "value",
      cell: (p) => <Amount value={p.totalEarnings} currency={currency} />,
    },
  ];

  return (
    <>
      <DataTable
        rows={partners}
        columns={columns}
        rowKey={(p) => p.id}
        onRowClick={setSelected}
        initialSort="delivered"
        initialDir="desc"
        pageSize={0}
        search={partners.length > 6 ? { fields: (p) => [p.full_name, p.phone, p.email], placeholder: "Search partners" } : undefined}
        empty={
          <div className="px-6 py-12 text-center">
            <p className="text-sm text-fg">No delivery partners yet</p>
            <p className="mt-1 text-[13px] text-fg-3">Give someone the Delivery role on the Users page</p>
          </div>
        }
      />

      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.full_name ?? "Partner"}
        className="max-w-xl"
      >
        {selected && (
          <div className="flex flex-col gap-5">
            <DefinitionList
              items={[
                { label: "Email", value: selected.email ?? "—" },
                { label: "Phone", value: selected.phone ?? "—" },
                { label: "Room", value: [selected.hostel_block, selected.room_number && `Rm ${selected.room_number}`].filter(Boolean).join(", ") || "—" },
                { label: "Joined", value: formatDateTime(selected.created_at) },
              ]}
            />
            <Receipt className="rounded-card border border-line bg-surface-2 p-3">
              <Leader label="Deliveries" value={selected.deliveredCount} />
              <Leader strong label="Earned" value={<Amount value={selected.totalEarnings} currency={currency} />} />
            </Receipt>
            <div>
              <h4 className="mb-2 text-[13px] font-medium text-fg-2">Recent deliveries</h4>
              {selected.recentDeliveries.length === 0 ? (
                <p className="text-[13px] text-fg-3">No deliveries yet</p>
              ) : (
                <PaginatedDeliveries deliveries={selected.recentDeliveries} currency={currency} />
              )}
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

function PaginatedDeliveries({
  deliveries,
  currency,
}: {
  deliveries: DeliveryPartnerRow["recentDeliveries"];
  currency: string;
}) {
  const { page, setPage, perPage, setPerPage, total, totalPages, pageItems } = usePagination(deliveries, 5);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2">
        {pageItems.map((o) => (
          <Link
            key={o.id}
            href={`/admin/orders/${o.id}`}
            className="flex items-center justify-between gap-3 rounded-card border border-line px-3 py-2.5 text-sm transition-colors hover:bg-surface-2"
          >
            <div>
              <p className="font-mono text-[13px] text-fg">{o.order_number}</p>
              <p className="text-xs text-fg-3">
                {o.customer_name} · {formatDateTime(o.updated_at)}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Amount value={o.delivery_person_earning} currency={currency} signed />
              <OrderStatusBadge status={o.status} />
            </div>
          </Link>
        ))}
      </div>
      <Pagination
        page={page}
        totalPages={totalPages}
        perPage={perPage}
        total={total}
        onPage={setPage}
        onPerPage={setPerPage}
        pageSizes={[5, 10, 20]}
      />
    </div>
  );
}
