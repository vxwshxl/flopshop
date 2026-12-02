"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/input";
import { Autocomplete } from "@/components/ui/autocomplete";
import { Modal } from "@/components/ui/modal";
import { DatePicker } from "@/components/ui/date-picker";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Amount, Field } from "@/components/admin/kit";
import { DataTable, Segmented, type Column } from "@/components/admin/DataTable";
import { byDate, byNum, byText } from "@/lib/hooks/useTableControls";
import { formatCurrency, formatDate } from "@/lib/utils/formatters";
import { deletePurchaseAction, updatePurchaseAction, setBatchPaymentAction } from "@/app/admin/purchases/actions";
import { tagMethodAction } from "@/app/admin/cashbook/actions";
import { createSupplierAction } from "@/app/admin/suppliers/actions";
import type { Purchase, PurchaseBatch, Supplier } from "@/lib/types";

export type PurchaseRow = Purchase & { batch: Pick<PurchaseBatch, "id" | "method" | "paid_cash"> | null };

type Paid = "cash" | "upi" | "split" | null;
const paidBy = (p: PurchaseRow): Paid => p.batch?.method ?? p.payment_method ?? null;

export function PurchasesTable({
  purchases,
  suppliers,
  currency,
  batchFilter,
}: {
  purchases: PurchaseRow[];
  suppliers: Supplier[];
  currency: string;
  batchFilter: string | null;
}) {
  const router = useRouter();
  const [method, setMethod] = useState<"all" | "cash" | "upi" | "split" | "untagged">("all");
  const [editing, setEditing] = useState<PurchaseRow | null>(null);
  const [deleting, setDeleting] = useState<PurchaseRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [onlyBatch, setOnlyBatch] = useState(batchFilter);

  const rows = useMemo(
    () =>
      purchases.filter((p) => {
        if (onlyBatch && p.batch_id !== onlyBatch) return false;
        const m = paidBy(p);
        return method === "all" || (method === "untagged" ? !m : m === method);
      }),
    [purchases, method, onlyBatch]
  );
  const untagged = useMemo(() => purchases.filter((p) => !paidBy(p)).length, [purchases]);

  async function setPaid(p: PurchaseRow, m: "cash" | "upi") {
    const res = p.batch ? await setBatchPaymentAction(p.batch.id, m) : await tagMethodAction("purchase", p.id, m);
    if (!res.ok) return toast.error(("error" in res && res.error) || "Failed");
    toast.success(p.batch ? "Payment updated for the whole trip" : `Tagged as ${m === "cash" ? "cash" : "UPI"}`);
    router.refresh();
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    const res = await deletePurchaseAction(deleting.id);
    setBusy(false);
    if (!res.ok) return toast.error(res.error ?? "Failed to delete");
    toast.success("Purchase deleted");
    setDeleting(null);
    router.refresh();
  }

  const paidCell = (p: PurchaseRow, wide = false) => {
    const m = paidBy(p);
    if (m === "split") return <Badge tone="neutral">Cash + UPI</Badge>;
    return (
      <Select
        value={m ?? ""}
        onChange={(e) => setPaid(p, e.target.value as "cash" | "upi")}
        className={`${wide ? "w-full" : "w-28"} ${m ? "" : "[&>button]:border-warn/50 [&>button]:text-warn"}`}
      >
        {!m && <option value="">Not tagged</option>}
        <option value="cash">Cash</option>
        <option value="upi">UPI</option>
      </Select>
    );
  };

  const columns: Column<PurchaseRow>[] = [
    {
      key: "date",
      header: "Date",
      sort: byDate((p) => `${p.purchase_date} ${p.created_at}`),
      defaultDir: "desc",
      mobile: "meta",
      className: "w-32",
      cell: (p) => <span className="whitespace-nowrap text-fg-2">{formatDate(p.purchase_date)}</span>,
    },
    {
      key: "product",
      header: "Product",
      sort: byText((p) => p.product_name),
      mobile: "title",
      cell: (p) => (
        <div className="min-w-0 max-w-[20rem]">
          <p className="truncate text-fg">{p.product_name}</p>
          {p.notes && <p className="truncate text-xs text-fg-3">{p.notes}</p>}
        </div>
      ),
    },
    {
      key: "supplier",
      header: "Supplier",
      sort: byText((p) => p.supplier ?? ""),
      hideBelow: "lg",
      mobile: "meta",
      cell: (p) => <span className="text-fg-2">{p.supplier ?? "—"}</span>,
    },
    {
      key: "qty",
      header: "Qty",
      align: "right",
      sort: byNum((p) => p.quantity),
      mobile: "meta",
      mobileLabel: "Qty",
      cell: (p) => <span className="font-mono text-fg-2">{p.quantity}</span>,
    },
    {
      key: "unit",
      header: "Unit cost",
      align: "right",
      hideBelow: "xl",
      mobile: false,
      cell: (p) => <Amount value={Number(p.unit_price)} currency={currency} className="text-fg-2" />,
    },
    {
      key: "total",
      header: "Total",
      align: "right",
      sort: byNum((p) => p.total_cost),
      defaultDir: "desc",
      mobile: "value",
      cell: (p) => <Amount value={Number(p.total_cost)} currency={currency} />,
    },
    {
      key: "paid",
      header: "Paid by",
      interactive: true,
      // Phones show it on the action line instead, where it can take the room.
      mobile: false,
      cell: (p) => paidCell(p),
    },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      align: "right",
      interactive: true,
      mobile: "actions",
      className: "w-[1%] whitespace-nowrap",
      cell: (p) => (
        <span className="flex w-full items-center gap-1 md:inline-flex md:w-auto">
          <span className="min-w-0 flex-1 md:hidden">{paidCell(p, true)}</span>
          <Button size="icon-sm" variant="ghost" aria-label={`Edit ${p.product_name}`} onClick={() => setEditing(p)}>
            <Pencil />
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label={`Delete ${p.product_name}`} onClick={() => setDeleting(p)} className="hover:text-danger">
            <Trash2 />
          </Button>
        </span>
      ),
    },
  ];

  return (
    <>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(p) => p.id}
        persistKey="admin:purchases"
        initialSort="date"
        initialDir="desc"
        fill
        search={{ fields: (p) => [p.product_name, p.supplier, p.notes], placeholder: "Product or supplier" }}
        dateField={(p) => p.purchase_date}
        filters={
          <>
            <Segmented
              value={method}
              onChange={setMethod}
              options={[
                { value: "all", label: "All" },
                { value: "cash", label: "Cash" },
                { value: "upi", label: "UPI" },
                { value: "split", label: "Both" },
                ...(untagged ? [{ value: "untagged" as const, label: "Not tagged", count: untagged }] : []),
              ]}
            />
            {onlyBatch && (
              <Button size="sm" variant="outline" onClick={() => setOnlyBatch(null)}>
                One trip · show all
              </Button>
            )}
          </>
        }
        summary={(visible) => (
          <span>
            {visible.length} lines · <Amount value={visible.reduce((s, p) => s + Number(p.total_cost), 0)} currency={currency} className="text-fg" />
          </span>
        )}
      />

      {editing && (
        <EditPurchaseModal
          purchase={editing}
          suppliers={suppliers}
          currency={currency}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      )}

      <ConfirmDialog
        open={!!deleting}
        title="Delete this purchase?"
        description={
          deleting ? `${deleting.quantity} × ${deleting.product_name} come off stock, and the cost leaves the books. This can't be undone.` : ""
        }
        confirmLabel="Delete purchase"
        destructive
        loading={busy}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </>
  );
}

function EditPurchaseModal({
  purchase,
  suppliers,
  currency,
  onClose,
  onSaved,
}: {
  purchase: PurchaseRow;
  suppliers: Supplier[];
  currency: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    quantity: String(purchase.quantity),
    unit_price: String(purchase.unit_price),
    supplier: purchase.supplier ?? "",
    purchase_date: (purchase.purchase_date ?? "").slice(0, 10),
    notes: purchase.notes ?? "",
  });
  const [saving, setSaving] = useState(false);
  const total = (Number(form.quantity) || 0) * (Number(form.unit_price) || 0);
  const supplierMatches = useMemo(() => {
    const q = form.supplier.trim().toLowerCase();
    return q ? suppliers.filter((s) => s.name.toLowerCase().includes(q)).slice(0, 6) : [];
  }, [suppliers, form.supplier]);
  const known = suppliers.some((s) => s.name.toLowerCase() === form.supplier.trim().toLowerCase());

  async function save() {
    setSaving(true);
    if (form.supplier.trim() && !known) await createSupplierAction(form.supplier.trim());
    const res = await updatePurchaseAction(purchase.id, {
      quantity: Number(form.quantity) || 1,
      unit_price: Number(form.unit_price) || 0,
      supplier: form.supplier,
      purchase_date: form.purchase_date,
      notes: form.notes,
    });
    setSaving(false);
    if (!res.ok) return toast.error(res.error ?? "Failed to save");
    toast.success("Purchase updated");
    onSaved();
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Edit ${purchase.product_name}`}
      description="Changing the quantity adjusts stock by the difference"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} loading={saving}>
            Save · {formatCurrency(total, currency)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Quantity">
            <Input type="number" min="1" value={form.quantity} onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))} />
          </Field>
          <Field label={`Unit cost (${currency})`}>
            <Input type="number" min="0" step="0.01" value={form.unit_price} onChange={(e) => setForm((f) => ({ ...f, unit_price: e.target.value }))} />
          </Field>
        </div>
        <Field label="Date">
          <DatePicker value={form.purchase_date} onChange={(v) => setForm((f) => ({ ...f, purchase_date: v }))} />
        </Field>
        <Field label="Supplier" hint={form.supplier.trim() && !known ? "New supplier, saved with this change" : undefined}>
          <Autocomplete
            value={form.supplier}
            onChange={(v) => setForm((f) => ({ ...f, supplier: v }))}
            items={supplierMatches}
            getKey={(s) => s.id}
            getLabel={(s) => s.name}
            onPick={(s) => setForm((f) => ({ ...f, supplier: s.name }))}
            placeholder="Supplier"
          />
        </Field>
        <Field label="Note">
          <Input value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} placeholder="Optional" />
        </Field>
      </div>
    </Modal>
  );
}
