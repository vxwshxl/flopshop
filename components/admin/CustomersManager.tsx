"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Trash2, Plus, Merge, Wallet as WalletIcon, History } from "lucide-react";
import toast from "react-hot-toast";
import { deleteCustomerAction, mergeCustomersAction } from "@/app/admin/customers/actions";
import { Page, PageHeader, Amount } from "@/components/admin/kit";
import { DataTable, Segmented, type Column } from "@/components/admin/DataTable";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CustomerFormModal } from "@/components/admin/CustomerFormModal";
import { WalletPanel } from "@/components/admin/WalletPanel";
import { byText, byNum } from "@/lib/hooks/useTableControls";
import { usePersistentState } from "@/lib/hooks/usePersistentState";
import type { Customer, Hostel } from "@/lib/types";

export function CustomersManager({
  customers: initial,
  hostels,
  balances = {},
  dues = {},
}: {
  customers: Customer[];
  hostels: Hostel[];
  balances?: Record<string, number>;
  /** Unpaid order balances per customer id. */
  dues?: Record<string, { amount: number; count: number }>;
}) {
  const [customers, setCustomers] = useState(initial);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Customer | null>(null);
  // Customer whose store-credit wallet is open for adjustment.
  const [creditCustomer, setCreditCustomer] = useState<Customer | null>(null);
  // Multi-select for merging duplicates (case variants / typos).
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showMerge, setShowMerge] = useState(false);
  const [primaryId, setPrimaryId] = useState<string | null>(null);
  const [merging, setMerging] = useState(false);
  const router = useRouter();
  // Store-credit filter: all / credit (balance > 0) / debt (< 0) / settled (= 0).
  const [balanceFilter, setBalanceFilter] = usePersistentState<"all" | "owes" | "credit">("admin:customers:filter", "all");
  const byBalance =
    balanceFilter === "all"
      ? customers
      : customers.filter((c) =>
          balanceFilter === "credit" ? (balances[c.id] ?? 0) > 0 : (dues[c.id]?.amount ?? 0) > 0 || (balances[c.id] ?? 0) < 0
        );
  function openAdd() {
    setEditing(null);
    setShowModal(true);
  }

  function openEdit(c: Customer) {
    setEditing(c);
    setShowModal(true);
  }

  function closeForm() {
    setShowModal(false);
    setEditing(null);
  }

  function handleSaved(saved: Customer) {
    setCustomers((list) =>
      list.some((c) => c.id === saved.id)
        ? list.map((c) => (c.id === saved.id ? saved : c))
        : [...list, saved]
    );
    closeForm();
    router.refresh();
  }

  async function handleDelete() {
    const c = confirmDelete;
    if (!c) return;
    setDeleting(c.id);
    const res = await deleteCustomerAction(c.id);
    setDeleting(null);
    if (!res.ok) return toast.error(res.error ?? "Failed to delete customer.");
    setCustomers((list) => list.filter((x) => x.id !== c.id));
    setSelected((s) => {
      const n = new Set(s);
      n.delete(c.id);
      return n;
    });
    setConfirmDelete(null);
    toast.success("Customer deleted");
    router.refresh();
  }

  function toggleSelect(id: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  const selectedCustomers = customers.filter((c) => selected.has(c.id));

  function openMerge() {
    if (selected.size < 2) return toast.error("Select two or more customers to merge");
    // Default to keeping the first selected (admin can change it in the modal).
    setPrimaryId(selectedCustomers[0]?.id ?? null);
    setShowMerge(true);
  }

  async function handleMerge() {
    if (!primaryId) return toast.error("Pick the customer to keep");
    const duplicateIds = selectedCustomers.map((c) => c.id).filter((id) => id !== primaryId);
    setMerging(true);
    const res = await mergeCustomersAction(primaryId, duplicateIds);
    setMerging(false);
    if (!res.ok) return toast.error(res.error ?? "Failed to merge customers.");
    setCustomers((list) => list.filter((c) => !duplicateIds.includes(c.id)));
    setSelected(new Set());
    setShowMerge(false);
    setPrimaryId(null);
    toast.success(`Merged ${res.mergedCount} duplicate${res.mergedCount === 1 ? "" : "s"}`);
    router.refresh();
  }

  const columns: Column<Customer>[] = [
    {
      key: "name",
      header: "Name",
      sort: byText((c) => c.name),
      mobile: "title",
      cell: (c) => <span className="text-fg">{c.name}</span>,
    },
    {
      key: "phone",
      header: "Phone",
      mobile: "meta",
      cell: (c) => <span className="font-mono text-[13px] text-fg-2">{c.phone || "—"}</span>,
    },
    {
      key: "room",
      header: "Room",
      sort: byText((c) => `${c.hostel_block ?? ""} ${c.room_number ?? ""}`),
      hideBelow: "lg",
      mobile: "meta",
      cell: (c) => (
        <span className="text-fg-2">{[c.hostel_block, c.room_number && `Rm ${c.room_number}`].filter(Boolean).join(", ") || "—"}</span>
      ),
    },
    {
      key: "owes",
      header: "Owes",
      align: "right",
      sort: byNum((c) => (dues[c.id]?.amount ?? 0) + Math.max(-(balances[c.id] ?? 0), 0)),
      defaultDir: "desc",
      mobile: "value",
      cell: (c) => {
        const d = dues[c.id];
        const debt = Math.max(-(balances[c.id] ?? 0), 0);
        const total = (d?.amount ?? 0) + debt;
        return total > 0 ? (
          <Link
            href={`/admin/orders?pay=unsettled&q=${encodeURIComponent(c.name)}`}
            onClick={(e) => e.stopPropagation()}
            className="text-warn hover:underline"
            title={[d && `${d.count} unpaid order${d.count === 1 ? "" : "s"}`, debt && `wallet debt`].filter(Boolean).join(" + ")}
          >
            <Amount value={total} currency="₹" />
          </Link>
        ) : (
          <span className="text-fg-3">—</span>
        );
      },
    },
    {
      key: "credit",
      header: "Wallet",
      align: "right",
      sort: byNum((c) => balances[c.id] ?? 0),
      defaultDir: "desc",
      mobile: "meta",
      mobileLabel: "Wallet",
      cell: (c) =>
        (balances[c.id] ?? 0) > 0 ? <Amount value={balances[c.id]} currency="₹" className="text-ok" /> : <span className="text-fg-3">—</span>,
    },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      align: "right",
      interactive: true,
      mobile: "actions",
      className: "w-[1%] whitespace-nowrap",
      cell: (c) => (
        <span className="inline-flex gap-1">
          <Link href={`/admin/customers/${c.id}`} title="Order history" aria-label={`Order history for ${c.name}`} className="focus-ring grid size-8 place-items-center rounded-control text-fg-2 hover:bg-surface-2 hover:text-fg">
            <History className="size-4" />
          </Link>
          <Button size="icon-sm" variant="ghost" title="Wallet" aria-label={`Wallet for ${c.name}`} onClick={() => setCreditCustomer(c)}>
            <WalletIcon />
          </Button>
          <Button size="icon-sm" variant="ghost" title="Edit" aria-label={`Edit ${c.name}`} onClick={() => openEdit(c)}>
            <Pencil />
          </Button>
          <Button size="icon-sm" variant="ghost" title="Delete" aria-label={`Delete ${c.name}`} onClick={() => setConfirmDelete(c)} disabled={deleting === c.id} className="hover:text-danger">
            <Trash2 />
          </Button>
        </span>
      ),
    },
  ];

  const owingCount = customers.filter((c) => (dues[c.id]?.amount ?? 0) > 0 || (balances[c.id] ?? 0) < 0).length;

  return (
    <Page>
      <PageHeader
        title="Customers"
        meta={`${customers.length}`}
        description="Walk-in customers. Select two or more to merge duplicates"
        actions={
          <Button onClick={openAdd}>
            <Plus /> New customer
          </Button>
        }
      />
      <DataTable
        rows={byBalance}
        columns={columns}
        rowKey={(c) => c.id}
        onRowClick={openEdit}
        persistKey="admin:customers"
        initialSort="name"
        initialDir="asc"
        fill
        search={{ fields: (c) => [c.name, c.phone, c.room_number, c.hostel_block, c.email], placeholder: "Name, phone or room" }}
        filters={
          <Segmented
            value={balanceFilter}
            onChange={setBalanceFilter}
            options={[
              { value: "all", label: "All" },
              { value: "owes", label: "Owes", count: owingCount },
              { value: "credit", label: "Has credit" },
            ]}
          />
        }
        selection={{ selected, onChange: setSelected, label: (c) => c.name }}
        selectionBar={(sel) => (
          <>
            <span className="text-fg">{sel.size} selected</span>
            <span className="ml-auto flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                Clear
              </Button>
              <Button size="sm" variant="outline" onClick={openMerge} disabled={sel.size < 2}>
                <Merge /> Merge {sel.size}
              </Button>
            </span>
          </>
        )}
      />

      <CustomerFormModal
        open={showModal}
        onClose={closeForm}
        customer={editing}
        hostels={hostels}
        onSaved={handleSaved}
      />

      <Modal
        open={showMerge}
        onClose={() => setShowMerge(false)}
        title="Merge customers"
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setShowMerge(false)} disabled={merging}>
              Cancel
            </Button>
            <Button type="button" onClick={handleMerge} loading={merging}>
              Merge into selected
            </Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-fg-2">
          Choose the record to <span className="font-medium text-fg">keep</span>. The others
          are deleted, their details fill any blanks on the kept record, and past orders are re-pointed to its name.
        </p>
        <div className="space-y-2">
          {selectedCustomers.map((c) => (
            <label
              key={c.id}
              className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm transition ${
                primaryId === c.id
                  ? "border-accent/60 bg-accent/[0.06]"
                  : "border-line hover:bg-surface-2"
              }`}
            >
              <input
                type="radio"
                name="merge-primary"
                checked={primaryId === c.id}
                onChange={() => setPrimaryId(c.id)}
                className="h-4 w-4 accent-[#f5c518]"
              />
              <span>
                <span className="block font-medium text-fg">{c.name}</span>
                <span className="block text-xs text-fg-2">
                  {c.phone || "no phone"}
                  {c.room_number ? ` · Room ${c.room_number}` : ""}
                </span>
              </span>
            </label>
          ))}
        </div>
      </Modal>

      <Modal
        open={!!creditCustomer}
        onClose={() => setCreditCustomer(null)}
        title={creditCustomer ? `Wallet · ${creditCustomer.name}` : "Wallet"}
      >
        {creditCustomer && (
          <WalletPanel
            owner={{ customerId: creditCustomer.id }}
            initialBalance={balances[creditCustomer.id] ?? 0}
            currency="₹"
          />
        )}
      </Modal>

      <ConfirmDialog
        open={!!confirmDelete}
        title={`Delete ${confirmDelete?.name ?? "customer"}?`}
        description="Their past orders stay. This can't be undone."
        confirmLabel="Delete customer"
        destructive
        loading={deleting === confirmDelete?.id}
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </Page>
  );
}
