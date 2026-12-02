"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileText, Plus, Printer, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import {
  setOrderStatusAction,
  assignDeliveryAction,
  setPaymentStatusAction,
  setPaymentStatusBulkAction,
  deleteOrderAction,
} from "@/app/admin/orders/actions";
import { OrderStatusBadge } from "@/components/admin/OrderStatusBadge";
import { Invoice } from "@/components/Invoice";
import { PrintPortal } from "@/components/PrintPortal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/input";
import { Modal, Sheet } from "@/components/ui/modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Page, PageHeader, Amount, Field } from "@/components/admin/kit";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { ManualOrderForm } from "@/components/admin/ManualOrderForm";
import { byText, byNum, byDate } from "@/lib/hooks/useTableControls";
import { useUrlParams } from "@/lib/hooks/useUrlParams";
import { getOrderFormDataAction } from "@/app/admin/orders/form-actions";
import type { OrdersPage } from "@/lib/server/ordersPage";
import { formatCurrency, formatDateTime, formatPaymentMethod, paymentMethodLabel } from "@/lib/utils/formatters";
import { ORDER_STATUSES, STATUS_LABELS, BULK_PAYMENT_LIMIT, adminSettableStatuses, statusLabel } from "@/lib/utils/orderHelpers";
import type { OrderFormData } from "@/lib/server/orderForm";
import type { Order, OrderItem, OrderStatus, PaymentStatus, Profile, SettingsMap } from "@/lib/types";

type Row = Order & {
  order_items?: OrderItem[];
  delivery_person?: Pick<Profile, "id" | "full_name"> | null;
};


type PayFilter = "all" | "unsettled" | "unpaid" | "short" | "paid" | "cash" | "upi" | "split" | "credit" | "bank" | "other";
const PAY_FILTERS: { key: PayFilter; label: string }[] = [
  { key: "all", label: "Any payment" },
  { key: "unsettled", label: "To collect" },
  { key: "unpaid", label: "Unpaid" },
  { key: "short", label: "Part paid" },
  { key: "paid", label: "Paid" },
  { key: "cash", label: "Cash" },
  { key: "upi", label: "UPI" },
  { key: "split", label: "Split" },
  { key: "credit", label: "Wallet" },
  { key: "bank", label: "Bank transfer" },
  { key: "other", label: "Other" },
];

// Imported rows say "Cash" / "Bank Transfer"; app rows say "cash" / "bank transfer".
const payMethod = (o: { payment_method: string }) => (o.payment_method ?? "").trim().toLowerCase();
const KNOWN_METHODS = ["cash", "upi", "split", "credit", "bank transfer"];

// What's still owed. Paid or cancelled owes nothing — imported rows never had
// `amount_paid` backfilled, so subtraction alone would count them in full.
const balanceOf = (o: Row, pay: PaymentStatus = o.payment_status) =>
  pay === "paid" || o.status === "cancelled" ? 0 : Math.max(Number(o.total_amount) - Number(o.amount_paid ?? 0), 0);
const isOwing = (o: Row) => balanceOf(o) > 0.005;


type StatusTab = "all" | OrderStatus;

export function OrdersTable({
  page,
  deliveryPeople,
  settings,
  openNew = false,
}: {
  page: OrdersPage;
  deliveryPeople: Pick<Profile, "id" | "full_name" | "role">[];
  settings: SettingsMap;
  openNew?: boolean;
}) {
  const currency = settings.currency_symbol ?? "₹";
  const router = useRouter();
  const url = useUrlParams();
  const orders = page.rows;
  const status = (url.get("status", "all") || "all") as StatusTab;
  const payFilter = (url.get("pay", "all") || "all") as PayFilter;

  // New-order form data arrives after the list has painted, so opening the
  // sheet is instant without slowing the first load.
  const [form, setForm] = useState<OrderFormData | null>(null);
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      getOrderFormDataAction().then((d) => {
        if (alive) setForm(d);
      });
    }, 400);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, []);

  const [newOpen, setNewOpen] = useState(openNew);
  const [pending, startTransition] = useTransition();
  const [overrides, setOverrides] = useState<Record<string, OrderStatus>>({});
  const statusOf = (o: Row) => overrides[o.id] ?? o.status;
  const [payOverrides, setPayOverrides] = useState<Record<string, PaymentStatus>>({});
  const payOf = (o: Row) => payOverrides[o.id] ?? o.payment_status;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [invoiceTarget, setInvoiceTarget] = useState<Row | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Row | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<Row | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  // Selection can span pages, so remember every row seen while selecting.
  const seen = useMemo(() => new Map<string, Row>(), []);
  for (const o of orders) seen.set(o.id, o);

  const selectedRows = [...selected].map((id) => seen.get(id)).filter((o): o is Row => !!o);
  const payableIds = selectedRows.filter((o) => payOf(o) !== "paid").map((o) => o.id);
  const selectedOwed = selectedRows.reduce((s, o) => s + balanceOf(o, payOf(o)), 0);

  function markPaid(id: string) {
    setPayOverrides((m) => ({ ...m, [id]: "paid" }));
    startTransition(async () => {
      const res = await setPaymentStatusAction(id, "paid").catch(() => ({ ok: false, error: "Something went wrong" }));
      if (!res.ok) {
        setPayOverrides((m) => {
          const n = { ...m };
          delete n[id];
          return n;
        });
        toast.error(("error" in res && res.error) || "Failed");
        return;
      }
      toast.success("Marked paid");
      router.refresh();
    });
  }

  async function markSelectedPaid() {
    const ids = payableIds;
    if (!ids.length) return;
    if (ids.length > BULK_PAYMENT_LIMIT) return toast.error(`Select ${BULK_PAYMENT_LIMIT} orders or fewer at a time`);
    setBulkBusy(true);
    setPayOverrides((m) => ({ ...m, ...Object.fromEntries(ids.map((id) => [id, "paid" as const])) }));
    const res = await setPaymentStatusBulkAction(ids, "paid").catch(() => ({ ok: false, error: "Something went wrong" }));
    setBulkBusy(false);
    if (!res.ok) {
      setPayOverrides((m) => {
        const n = { ...m };
        ids.forEach((id) => delete n[id]);
        return n;
      });
      return toast.error(("error" in res && res.error) || "Failed");
    }
    toast.success(`Marked ${ids.length} order${ids.length === 1 ? "" : "s"} paid`);
    setSelected(new Set());
    router.refresh();
  }

  function changeStatus(o: Row, next: OrderStatus) {
    if (next === "cancelled") {
      setCancelReason("");
      setCancelTarget(o);
      return;
    }
    const prev = overrides[o.id];
    setOverrides((m) => ({ ...m, [o.id]: next }));
    startTransition(async () => {
      const res = await setOrderStatusAction(o.id, next).catch(() => ({ ok: false, error: "Something went wrong" }));
      if (!res.ok) {
        setOverrides((m) => {
          const n = { ...m };
          if (prev) n[o.id] = prev;
          else delete n[o.id];
          return n;
        });
        toast.error(("error" in res && res.error) || "Failed");
        return;
      }
      toast.success(`${o.order_number} · ${statusLabel(next, o.order_type)}`);
      router.refresh();
    });
  }

  function confirmCancel() {
    const target = cancelTarget;
    if (!target || !cancelReason.trim()) return;
    startTransition(async () => {
      const res = await setOrderStatusAction(target.id, "cancelled", undefined, cancelReason.trim());
      if (!res.ok) return void toast.error(res.error ?? "Failed");
      setOverrides((m) => ({ ...m, [target.id]: "cancelled" }));
      toast.success(`${target.order_number} cancelled`);
      setCancelTarget(null);
      router.refresh();
    });
  }

  function assign(id: string, personId: string) {
    startTransition(async () => {
      const res = await assignDeliveryAction(id, personId || null);
      if (!res.ok) toast.error(res.error ?? "Failed");
      else toast.success(personId ? "Delivery partner assigned" : "Unassigned");
    });
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    const res = await deleteOrderAction(deleteTarget.id).catch(() => ({ ok: false, error: "Something went wrong" }));
    setDeleting(false);
    if (!res.ok) return toast.error(("error" in res && res.error) || "Failed to delete");
    toast.success(`${deleteTarget.order_number} deleted`);
    setDeleteTarget(null);
    router.refresh();
  }

  const statusSelect = (o: Row, wide = false) => {
    // Walk-in pickups can be completed inline; online pickups complete on the
    // detail page so the OTP is checked.
    const available = adminSettableStatuses(o.order_type).filter(
      (s) => !(o.order_type === "pickup" && s === "delivered" && !o.is_manual)
    );
    const current = statusOf(o);
    const options = available.includes(current) ? available : [current, ...available];
    return (
      <Select value={current} disabled={pending} onChange={(e) => changeStatus(o, e.target.value as OrderStatus)} className={wide ? "w-full" : "w-36"}>
        {options.map((s) => (
          <option key={s} value={s}>
            {statusLabel(s, o.order_type)}
          </option>
        ))}
      </Select>
    );
  };

  const payBadge = (o: Row) => {
    const p = payOf(o);
    if (p === "paid") return <Badge tone="ok">Paid</Badge>;
    if (p === "partial") return <Badge tone="warn">{formatCurrency(balanceOf(o, p), currency)} left</Badge>;
    return <Badge tone="warn">Unpaid</Badge>;
  };

  const columns: Column<Row>[] = [
    {
      key: "order",
      header: "Order",
      sort: byDate((o) => o.created_at),
      defaultDir: "desc",
      mobile: "subtitle",
      cell: (o) => (
        <div className="min-w-0">
          <p className="font-mono text-[13px] text-fg">{o.order_number}</p>
          <p className="text-xs text-fg-3">{formatDateTime(o.created_at)}</p>
        </div>
      ),
    },
    {
      key: "customer",
      header: "Customer",
      sort: byText((o) => o.customer_name),
      mobile: "title",
      cell: (o) => (
        <div className="min-w-0 max-w-[14rem]">
          <p className="truncate text-fg">{o.customer_name}</p>
          <p className="truncate text-xs text-fg-3">
            {o.order_type === "delivery" ? `Delivery${o.customer_room ? ` · ${o.customer_room}` : ""}` : o.is_manual ? "Walk-in" : "Pickup"}
          </p>
        </div>
      ),
    },
    {
      key: "items",
      header: "Items",
      align: "right",
      hideBelow: "xl",
      mobile: false,
      cell: (o) => <span className="font-mono text-fg-2">{o.order_items?.reduce((s, it) => s + it.quantity, 0) ?? 0}</span>,
    },
    {
      key: "total",
      header: "Total",
      align: "right",
      sort: byNum((o) => o.total_amount),
      defaultDir: "desc",
      mobile: "value",
      cell: (o) => <Amount value={Number(o.total_amount)} currency={currency} />,
    },
    {
      key: "payment",
      header: "Payment",
      mobile: "badge",
      cell: (o) => (
        <div className="flex items-center gap-2" title={formatPaymentMethod(o, currency)}>
          <span className="w-12 text-[13px] text-fg-2">{paymentMethodLabel(payMethod(o) === "credit" ? "Wallet" : o.payment_method)}</span>
          {payBadge(o)}
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      interactive: true,
      mobile: false,
      cell: (o) => statusSelect(o),
    },
    {
      key: "delivery",
      header: "Delivery",
      interactive: true,
      hideBelow: "xl",
      mobile: false,
      cell: (o) =>
        o.order_type === "delivery" ? (
          <Select value={o.delivery_person_id ?? ""} disabled={pending} onChange={(e) => assign(o.id, e.target.value)} className="w-36">
            <option value="">Unassigned</option>
            {deliveryPeople.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name ?? "Staff"}
              </option>
            ))}
          </Select>
        ) : (
          <span className="text-fg-3">—</span>
        ),
    },
    {
      key: "mstatus",
      header: "Status",
      desktop: false,
      mobile: "badge",
      cell: (o) => <OrderStatusBadge status={statusOf(o)} type={o.order_type} />,
    },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      align: "right",
      interactive: true,
      mobile: "actions",
      className: "w-[1%] whitespace-nowrap",
      cell: (o) => (
        // Phones: the status dropdown takes what the buttons leave of the row.
        <span className="flex w-full items-center gap-1 md:inline-flex md:w-auto">
          <span className="min-w-0 flex-1 md:hidden">{statusSelect(o, true)}</span>
          {payOf(o) !== "paid" && statusOf(o) !== "cancelled" && (
            <Button size="sm" variant="outline" onClick={() => markPaid(o.id)} disabled={pending}>
              Mark paid
            </Button>
          )}
          <Button size="icon-sm" variant="ghost" aria-label="Invoice" title="Invoice" onClick={() => setInvoiceTarget(o)}>
            <FileText />
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label="Delete order" title="Delete" onClick={() => setDeleteTarget(o)} className="hover:text-danger">
            <Trash2 />
          </Button>
        </span>
      ),
    },
  ];

  return (
    <Page>
      <PageHeader
        title="Orders"
        meta={`${page.all}`}
        description="Every order, newest first. Search, filters and pages load from the server, so this stays fast"
        actions={
          <Button onClick={() => setNewOpen(true)}>
            <Plus /> New order
          </Button>
        }
      />

      <DataTable
        rows={orders}
        server={{ total: page.total }}
        columns={columns}
        rowKey={(o) => o.id}
        rowHref={(o) => `/admin/orders/${o.id}`}
        initialSort="date"
        initialDir="desc"
        pageSize={25}
        fill
        search={{
          placeholder: "Order, customer, invoice or product",
          fields: (o) => [o.order_number, o.customer_name, o.customer_phone, o.invoice_number, ...(o.order_items?.map((it) => it.product_name) ?? [])],
        }}
        dateField={(o) => o.created_at}
        header={
          // From sm up: status tabs. Phones get a Status dropdown in the filters instead.
          <div className="no-scrollbar hidden overflow-x-auto border-b border-line px-3 pt-3 sm:block sm:px-4">
            <div className="flex gap-1 pb-3">
              {(["all", ...ORDER_STATUSES] as StatusTab[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => url.set({ status: s === "all" ? null : s })}
                  className={`focus-ring inline-flex h-8 shrink-0 items-center gap-1.5 rounded-control px-2.5 text-[13px] transition-colors ${
                    status === s ? "bg-accent font-medium text-accent-ink [&>span]:text-accent-ink/65" : "text-fg-2 hover:bg-surface-2 hover:text-fg"
                  }`}
                >
                  {s === "all" ? "All" : STATUS_LABELS[s]}
                  <span className="font-mono text-[11px] text-fg-3">{s === "all" ? page.all : page.counts[s] ?? 0}</span>
                </button>
              ))}
            </div>
          </div>
        }
        filters={
          <>
            <Select value={status} onChange={(e) => url.set({ status: e.target.value === "all" ? null : e.target.value })} className="sm:hidden">
              {(["all", ...ORDER_STATUSES] as StatusTab[]).map((s) => (
                <option key={s} value={s}>
                  {s === "all" ? "Any status" : `${STATUS_LABELS[s]} · ${page.counts[s] ?? 0}`}
                </option>
              ))}
            </Select>
            <Select value={payFilter} onChange={(e) => url.set({ pay: e.target.value === "all" ? null : e.target.value })} className="lg:w-40">
              {PAY_FILTERS.map(({ key, label }) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>
          </>
        }
        summary={() => {
          const revenue = page.revenue;
          const owed = page.owed;
          return (
            <>
              <span>
                Revenue <Amount value={revenue} currency={currency} className="text-fg" />
              </span>
              {owed > 0.005 && (
                <span>
                  To collect <Amount value={owed} currency={currency} className="text-warn" />
                </span>
              )}
            </>
          );
        }}
        selection={{ selected, onChange: setSelected, label: (o) => o.order_number }}
        selectionBar={(sel) => (
          <>
            <span className="text-fg">{sel.size} selected</span>
            {selectedOwed > 0.005 && (
              <span className="text-fg-2">
                · <Amount value={selectedOwed} currency={currency} /> to collect
              </span>
            )}
            <span className="btn-row sm:ml-auto sm:w-auto sm:min-w-[16rem]">
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())} disabled={bulkBusy}>
                Clear
              </Button>
              <Button size="sm" onClick={markSelectedPaid} disabled={!payableIds.length} loading={bulkBusy}>
                {payableIds.length ? `Mark ${payableIds.length} paid` : "All paid"}
              </Button>
            </span>
          </>
        )}
        empty={
          <div className="px-6 py-12 text-center">
            <p className="text-sm text-fg">No orders match</p>
            <p className="mt-1 text-[13px] text-fg-3">Try another filter or clear the search</p>
          </div>
        }
      />

      <Sheet
        open={newOpen}
        onClose={() => setNewOpen(false)}
        title="New order"
        description="Stays open after each sale, ready for the next customer"
      >
        {form ? (
          <ManualOrderForm
            layout="sheet"
            products={form.products}
            customers={form.customers}
            users={form.users}
            balances={form.balances}
            dues={form.dues}
            settings={settings}
            onCreated={() => {
              getOrderFormDataAction().then((d) => d && setForm(d));
            }}
          />
        ) : (
          <div className="flex flex-col gap-4" aria-busy="true">
            <div className="h-40 rounded-panel border border-line bg-surface" />
            <div className="h-56 rounded-panel border border-line bg-surface" />
          </div>
        )}
      </Sheet>

      <Modal
        open={!!invoiceTarget}
        onClose={() => setInvoiceTarget(null)}
        title={`Invoice ${invoiceTarget?.invoice_number ?? invoiceTarget?.order_number ?? ""}`}
        className="max-w-3xl [&>div:nth-child(2)]:bg-canvas"
        footer={
          <>
            <Button variant="ghost" onClick={() => setInvoiceTarget(null)}>
              Close
            </Button>
            <Button onClick={() => window.print()}>
              <Printer /> Print
            </Button>
          </>
        }
      >
        {invoiceTarget && (
          <div className="overflow-hidden rounded-card">
            <Invoice order={invoiceTarget} settings={settings} />
          </div>
        )}
      </Modal>
      {invoiceTarget && (
        <PrintPortal>
          <Invoice order={invoiceTarget} settings={settings} />
        </PrintPortal>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        title={`Delete ${deleteTarget?.order_number ?? "order"}?`}
        description="The order and its items are removed, and any stock it held goes back to inventory. This can't be undone."
        confirmLabel="Delete order"
        destructive
        loading={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <Modal
        open={!!cancelTarget}
        onClose={() => setCancelTarget(null)}
        title={`Cancel ${cancelTarget?.order_number ?? "order"}`}
        description="Its stock goes back to inventory. The customer sees the reason"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCancelTarget(null)} disabled={pending}>
              Back
            </Button>
            <Button variant="danger" onClick={confirmCancel} disabled={!cancelReason.trim()} loading={pending}>
              Cancel order
            </Button>
          </>
        }
      >
        <Field label="Reason">
          <Input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="e.g. Out of stock" autoFocus />
        </Field>
      </Modal>
    </Page>
  );
}
