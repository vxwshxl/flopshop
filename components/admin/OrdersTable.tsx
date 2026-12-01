"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter, usePathname } from "next/navigation";
import { FileText, Plus, Printer, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import {
  setOrderStatusAction,
  assignDeliveryAction,
  setPaymentStatusAction,
  setPaymentStatusBulkAction,
  deleteOrderAction,
} from "@/app/admin/orders/actions";
import { OrderStatusBadge } from "@/components/store/OrderStatusBadge";
import { Invoice } from "@/components/Invoice";
import { PrintPortal } from "@/components/PrintPortal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/input";
import { Modal, Sheet } from "@/components/ui/modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Page, PageHeader, Amount, Field } from "@/components/admin/kit";
import { DataTable, Segmented, type Column } from "@/components/admin/DataTable";
import { ManualOrderForm } from "@/components/admin/ManualOrderForm";
import { byText, byNum, byDate } from "@/lib/hooks/useTableControls";
import { usePersistentState } from "@/lib/hooks/usePersistentState";
import { formatCurrency, formatDateTime, formatPaymentMethod, paymentMethodLabel } from "@/lib/utils/formatters";
import { ORDER_STATUSES, STATUS_LABELS, BULK_PAYMENT_LIMIT, adminSettableStatuses, statusLabel } from "@/lib/utils/orderHelpers";
import type { OrderFormData } from "@/lib/server/orderForm";
import type { Order, OrderItem, OrderStatus, PaymentStatus, Profile, SettingsMap } from "@/lib/types";

type Row = Order & {
  order_items?: OrderItem[];
  delivery_person?: Pick<Profile, "id" | "full_name"> | null;
};

export type OrderWindow = "season" | "90d" | "all";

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

const PAY_MATCHERS: Record<Exclude<PayFilter, "all">, (o: Row) => boolean> = {
  unsettled: isOwing,
  unpaid: (o) => isOwing(o) && o.payment_status === "pending",
  short: (o) => isOwing(o) && o.payment_status === "partial",
  paid: (o) => o.payment_status === "paid",
  cash: (o) => payMethod(o) === "cash",
  upi: (o) => payMethod(o) === "upi",
  split: (o) => payMethod(o) === "split",
  credit: (o) => payMethod(o) === "credit",
  bank: (o) => payMethod(o) === "bank transfer",
  other: (o) => !KNOWN_METHODS.includes(payMethod(o)),
};

type StatusTab = "all" | OrderStatus;

export function OrdersTable({
  orders,
  olderOwing,
  deliveryPeople,
  settings,
  window: windowKey,
  hasSeason,
  initial,
  form,
}: {
  orders: Row[];
  olderOwing: number;
  deliveryPeople: Pick<Profile, "id" | "full_name" | "role">[];
  settings: SettingsMap;
  window: OrderWindow;
  hasSeason: boolean;
  initial: { day: string | null; pay: string | null; q: string | null; openNew: boolean };
  form: OrderFormData;
}) {
  const currency = settings.currency_symbol ?? "₹";
  const router = useRouter();
  const pathname = usePathname();
  const [status, setStatus] = usePersistentState<StatusTab>("admin:orders:tab", "all");
  const [payFilter, setPayFilter] = usePersistentState<PayFilter>("admin:orders:pay", "all");
  // A link like /admin/orders?pay=unsettled sets the filter for this visit.
  // Runs after the remembered filters are restored (effects run in order), so it wins.
  useEffect(() => {
    if (initial.pay && PAY_FILTERS.some((f) => f.key === initial.pay)) {
      setPayFilter(initial.pay as PayFilter);
      setStatus("all");
    }
    if (initial.day || initial.q) setStatus("all");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [newOpen, setNewOpen] = useState(initial.openNew);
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

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: orders.length };
    ORDER_STATUSES.forEach((s) => (c[s] = orders.filter((o) => o.status === s).length));
    return c;
  }, [orders]);

  const filtered = useMemo(() => {
    const byStatus = status === "all" ? orders : orders.filter((o) => o.status === status);
    return payFilter === "all" ? byStatus : byStatus.filter(PAY_MATCHERS[payFilter]);
  }, [orders, status, payFilter]);

  const selectedRows = useMemo(() => orders.filter((o) => selected.has(o.id)), [orders, selected]);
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

  const statusSelect = (o: Row) => {
    // Walk-in pickups can be completed inline; online pickups complete on the
    // detail page so the OTP is checked.
    const available = adminSettableStatuses(o.order_type).filter(
      (s) => !(o.order_type === "pickup" && s === "delivered" && !o.is_manual)
    );
    const current = statusOf(o);
    const options = available.includes(current) ? available : [current, ...available];
    return (
      <Select value={current} disabled={pending} onChange={(e) => changeStatus(o, e.target.value as OrderStatus)} className="w-36">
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
        <span className="inline-flex items-center gap-1">
          <span className="md:hidden">{statusSelect(o)}</span>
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

  const windowLabel = windowKey === "all" ? "All orders" : windowKey === "season" ? "This season" : "Last 90 days";

  return (
    <Page>
      <PageHeader
        title="Orders"
        meta={`${orders.length}`}
        description={
          windowKey === "all"
            ? "Every order ever placed"
            : `${windowLabel}${olderOwing ? `, plus ${olderOwing} older order${olderOwing === 1 ? "" : "s"} still owing` : ""}`
        }
        actions={
          <>
            <Segmented
              value={windowKey}
              onChange={(v) => router.push(`${pathname}?window=${v}`)}
              options={[
                ...(hasSeason ? [{ value: "season" as const, label: "Season" }] : []),
                { value: "90d", label: "90 days" },
                { value: "all", label: "All" },
              ]}
            />
            <Button onClick={() => setNewOpen(true)}>
              <Plus /> New order
            </Button>
          </>
        }
      />

      <DataTable
        rows={filtered}
        columns={columns}
        rowKey={(o) => o.id}
        rowHref={(o) => `/admin/orders/${o.id}`}
        persistKey="admin:orders"
        initialSort="order"
        initialDir="desc"
        fill
        defaults={{ query: initial.q, from: initial.day, to: initial.day }}
        search={{
          placeholder: "Order, customer, invoice or product",
          fields: (o) => [o.order_number, o.customer_name, o.customer_phone, o.invoice_number, ...(o.order_items?.map((it) => it.product_name) ?? [])],
        }}
        dateField={(o) => o.created_at}
        header={
          <div className="no-scrollbar overflow-x-auto border-b border-line px-3 pt-3 sm:px-4">
            <div className="flex gap-1 pb-3">
              {(["all", ...ORDER_STATUSES] as StatusTab[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatus(s)}
                  className={`focus-ring inline-flex h-8 shrink-0 items-center gap-1.5 rounded-control px-2.5 text-[13px] transition-colors ${
                    status === s ? "bg-surface-3 text-fg" : "text-fg-2 hover:bg-surface-2 hover:text-fg"
                  }`}
                >
                  {s === "all" ? "All" : STATUS_LABELS[s]}
                  <span className="font-mono text-[11px] text-fg-3">{counts[s] ?? 0}</span>
                </button>
              ))}
            </div>
          </div>
        }
        filters={
          <Select value={payFilter} onChange={(e) => setPayFilter(e.target.value as PayFilter)} className="w-40">
            {PAY_FILTERS.map(({ key, label }) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </Select>
        }
        summary={(rows) => {
          const live = rows.filter((o) => o.status !== "cancelled");
          const revenue = live.reduce((s, o) => s + Number(o.total_amount), 0);
          const owed = rows.reduce((s, o) => s + balanceOf(o, payOf(o)), 0);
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
            <span className="ml-auto flex gap-2">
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
            <p className="mt-1 text-[13px] text-fg-3">
              {windowKey !== "all" ? "Older orders are under All, top right" : "Try another filter or clear the search"}
            </p>
          </div>
        }
      />

      <Sheet
        open={newOpen}
        onClose={() => setNewOpen(false)}
        title="New order"
        description="Stays open after each sale, ready for the next customer"
      >
        <ManualOrderForm
          layout="sheet"
          products={form.products}
          customers={form.customers}
          users={form.users}
          balances={form.balances}
          dues={form.dues}
          settings={settings}
        />
      </Sheet>

      <Modal
        open={!!invoiceTarget}
        onClose={() => setInvoiceTarget(null)}
        title={`Invoice ${invoiceTarget?.invoice_number ?? invoiceTarget?.order_number ?? ""}`}
        className="max-w-2xl"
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
          <div className="rounded-card bg-white p-4">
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
