"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { Pencil, Trash2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { DatePicker } from "@/components/ui/date-picker";
import { Amount } from "@/components/admin/kit";
import { DataTable, Segmented, type Column } from "@/components/admin/DataTable";
import { Modal } from "@/components/ui/modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { byText, byNum, byDate } from "@/lib/hooks/useTableControls";
import { formatCurrency, formatDate, istDateString } from "@/lib/utils/formatters";
import {
  addWithdrawalAction,
  updateWithdrawalAction,
  deleteWithdrawalAction,
} from "@/app/admin/withdrawals/actions";
import type { Withdrawal } from "@/lib/types";

type Method = "cash" | "upi";
type Draft = { date: string; amount: string; method: Method; purpose: string; note: string };

const emptyDraft = (): Draft => ({
  date: istDateString(),
  amount: "",
  method: "upi",
  purpose: "",
  note: "",
});

export function WithdrawalsManager({
  withdrawals,
  currency,
}: {
  withdrawals: Withdrawal[];
  currency: string;
}) {
  const router = useRouter();
  const [rows, setRows] = useState(withdrawals);
  const [editing, setEditing] = useState<Withdrawal | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Withdrawal | null>(null);
  const [deleting, setDeleting] = useState(false);

  function openAdd() {
    setEditing(null);
    setDraft(emptyDraft());
    setOpen(true);
  }

  function openEdit(w: Withdrawal) {
    setEditing(w);
    setDraft({
      date: w.date,
      amount: String(w.amount),
      method: w.method,
      purpose: w.purpose ?? "",
      note: w.note ?? "",
    });
    setOpen(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = editing
      ? await updateWithdrawalAction({ id: editing.id, ...draft })
      : await addWithdrawalAction(draft);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);

    setRows((prev) =>
      editing ? prev.map((r) => (r.id === editing.id ? res.withdrawal : r)) : [res.withdrawal, ...prev]
    );
    toast.success(editing ? "Withdrawal updated" : "Withdrawal added");
    setOpen(false);
    setEditing(null);
    router.refresh();
  }

  async function removeConfirmed() {
    if (!deleteTarget) return;
    setDeleting(true);
    const res = await deleteWithdrawalAction(deleteTarget.id);
    setDeleting(false);
    if (!res.ok) return toast.error(res.error);
    setRows((prev) => prev.filter((r) => r.id !== deleteTarget.id));
    setDeleteTarget(null);
    toast.success("Withdrawal deleted");
    router.refresh();
  }

  const columns: Column<Withdrawal>[] = [
    {
      key: "date",
      header: "Date",
      sort: byDate((w) => `${w.date} ${w.created_at}`),
      defaultDir: "desc",
      mobile: "meta",
      className: "w-32",
      cell: (w) => <span className="whitespace-nowrap text-fg-2">{formatDate(w.date)}</span>,
    },
    {
      key: "purpose",
      header: "Purpose",
      sort: byText((w) => w.purpose ?? ""),
      mobile: "title",
      cell: (w) => (
        <div className="min-w-0">
          <p className="truncate text-fg">{w.purpose || "No purpose given"}</p>
          {w.note && <p className="truncate text-xs text-fg-3">{w.note}</p>}
        </div>
      ),
    },
    {
      key: "method",
      header: "From",
      mobile: "badge",
      cell: (w) => <Badge tone="neutral">{w.method === "cash" ? "Cash" : "UPI"}</Badge>,
    },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      sort: byNum((w) => w.amount),
      defaultDir: "desc",
      mobile: "value",
      cell: (w) => <Amount value={Number(w.amount)} currency={currency} />,
    },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      align: "right",
      interactive: true,
      mobile: "actions",
      className: "w-[1%] whitespace-nowrap",
      cell: (w) => (
        <span className="inline-flex gap-1">
          <Button size="icon-sm" variant="ghost" aria-label="Edit withdrawal" onClick={() => openEdit(w)}>
            <Pencil />
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label="Delete withdrawal" onClick={() => setDeleteTarget(w)} className="hover:text-danger">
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
        rowKey={(w) => w.id}
        onRowClick={openEdit}
        persistKey="admin:withdrawals"
        initialSort="date"
        initialDir="desc"
        search={{ fields: (w) => [w.purpose, w.note], placeholder: "Purpose or note" }}
        dateField={(w) => w.date}
        summary={(visible) => (
          <span>
            {visible.length} · <Amount value={visible.reduce((s, w) => s + Number(w.amount), 0)} currency={currency} className="text-fg" />
          </span>
        )}
        filters={
          <Button size="sm" onClick={openAdd}>
            <Plus /> New withdrawal
          </Button>
        }
      />

      <Modal open={open} onClose={() => { setOpen(false); setEditing(null); }} title={editing ? "Edit withdrawal" : "New withdrawal"} description="Money taken out of the shop's cash or UPI, such as a bank withdrawal or a personal payment">
        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="w-date">Date</Label>
              <DatePicker value={draft.date} onChange={(v) => setDraft({ ...draft, date: v })} />
            </div>
            <div>
              <Label htmlFor="w-amount">Amount ({currency})</Label>
              <Input id="w-amount" type="number" min="0" step="0.01" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} placeholder="0" autoFocus />
            </div>
          </div>
          <div>
            <Label>Taken from</Label>
            <Segmented
              value={draft.method}
              onChange={(v) => setDraft({ ...draft, method: v })}
              options={[
                { value: "cash", label: "Cash" },
                { value: "upi", label: "UPI" },
              ]}
            />
          </div>
          <div>
            <Label htmlFor="w-purpose">Purpose</Label>
            <Input id="w-purpose" value={draft.purpose} onChange={(e) => setDraft({ ...draft, purpose: e.target.value })} placeholder="e.g. Bank withdrawal" />
          </div>
          <div>
            <Label htmlFor="w-note">Note</Label>
            <Input id="w-note" value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => { setOpen(false); setEditing(null); }}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              {editing ? "Save" : "Add"}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        title="Delete this withdrawal?"
        description={
          deleteTarget
            ? `${formatCurrency(Number(deleteTarget.amount), currency)} goes back into the ${deleteTarget.method === "cash" ? "cash" : "UPI"} balance. This can't be undone.`
            : ""
        }
        confirmLabel="Delete"
        destructive
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={removeConfirmed}
      />
    </>
  );
}
