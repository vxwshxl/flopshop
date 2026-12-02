"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { Page, PageHeader, Field } from "@/components/admin/kit";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { byDate, byNum, byText } from "@/lib/hooks/useTableControls";
import { formatDate } from "@/lib/utils/formatters";

export interface NamedRow {
  id: string;
  name: string;
  is_active: boolean;
  created_at: string;
}

type Result<T> = { ok: boolean; error?: string } & Partial<Record<"supplier" | "hostel", T>>;

/**
 * A plain named list — suppliers, hostels — with add, rename, hide and delete.
 * `usage` shows how often each one is used (purchases, residents) next to it.
 */
export function NameDirectory<T extends NamedRow>({
  title,
  description,
  noun,
  placeholder,
  rows: initial,
  usage,
  usageLabel,
  create,
  update,
  remove,
}: {
  title: string;
  description: string;
  noun: string;
  placeholder: string;
  rows: T[];
  usage?: Record<string, number>;
  usageLabel?: string;
  create: (name: string) => Promise<Result<T>>;
  update: (id: string, name: string, isActive: boolean) => Promise<Result<T>>;
  remove: (id: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const router = useRouter();
  const [rows, setRows] = useState(initial);
  const [editing, setEditing] = useState<T | "new" | null>(null);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<T | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const pick = (r: Result<T>) => (r.supplier ?? r.hostel) as T | undefined;

  function open(row: T | "new") {
    setEditing(row);
    setName(row === "new" ? "" : row.name);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return toast.error(`Enter a ${noun} name`);
    setSaving(true);
    const res = editing === "new" ? await create(name.trim()) : await update((editing as T).id, name.trim(), (editing as T).is_active);
    setSaving(false);
    if (!res.ok) return toast.error(res.error ?? "Couldn't save");
    const saved = pick(res);
    if (saved) setRows((list) => (editing === "new" ? [...list, saved] : list.map((x) => (x.id === saved.id ? saved : x))));
    toast.success(editing === "new" ? `${name.trim()} added` : "Saved");
    setEditing(null);
    router.refresh();
  }

  async function toggle(row: T) {
    setBusy(row.id);
    const res = await update(row.id, row.name, !row.is_active);
    setBusy(null);
    if (!res.ok) return toast.error(res.error ?? "Couldn't update");
    const saved = pick(res);
    if (saved) setRows((list) => list.map((x) => (x.id === saved.id ? saved : x)));
    router.refresh();
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(deleting.id);
    const res = await remove(deleting.id);
    setBusy(null);
    if (!res.ok) return toast.error(res.error ?? "Couldn't delete");
    setRows((list) => list.filter((x) => x.id !== deleting.id));
    toast.success(`${deleting.name} deleted`);
    setDeleting(null);
    router.refresh();
  }

  const columns: Column<T>[] = [
    {
      key: "name",
      header: "Name",
      sort: byText((r) => r.name),
      mobile: "title",
      cell: (r) => <span className={r.is_active ? "text-fg" : "text-fg-3"}>{r.name}</span>,
    },
    ...(usage
      ? [
          {
            key: "usage",
            header: usageLabel ?? "Used",
            align: "right" as const,
            sort: byNum<T>((r) => usage[r.id] ?? 0),
            defaultDir: "desc" as const,
            mobile: "meta" as const,
            mobileLabel: usageLabel,
            cell: (r: T) => <span className="font-mono text-fg-2">{usage[r.id] ?? 0}</span>,
          },
        ]
      : []),
    {
      key: "status",
      header: "Status",
      mobile: "badge",
      cell: (r) => (r.is_active ? <Badge tone="ok" dot>In use</Badge> : <Badge tone="neutral">Hidden</Badge>),
    },
    {
      key: "created",
      header: "Added",
      sort: byDate((r) => r.created_at),
      defaultDir: "desc",
      hideBelow: "lg",
      mobile: false,
      cell: (r) => <span className="text-fg-3">{formatDate(r.created_at)}</span>,
    },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      align: "right",
      interactive: true,
      mobile: "actions",
      className: "w-[1%] whitespace-nowrap",
      cell: (r) => (
        <span className="flex w-full items-center gap-1 md:inline-flex md:w-auto">
          <Button size="sm" variant="outline" onClick={() => toggle(r)} disabled={busy === r.id} className="flex-1 md:flex-none">
            {r.is_active ? "Hide" : "Show"}
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label={`Rename ${r.name}`} onClick={() => open(r)}>
            <Pencil />
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label={`Delete ${r.name}`} onClick={() => setDeleting(r)} disabled={busy === r.id} className="hover:text-danger">
            <Trash2 />
          </Button>
        </span>
      ),
    },
  ];

  return (
    <Page>
      <PageHeader
        title={title}
        meta={`${rows.length}`}
        description={description}
        actions={
          <Button onClick={() => open("new")}>
            <Plus /> New {noun}
          </Button>
        }
      />
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        onRowClick={(r) => open(r)}
        persistKey={`admin:${noun}s`}
        initialSort="name"
        initialDir="asc"
        search={{ fields: (r) => [r.name], placeholder: `Search ${noun}s` }}
        empty={
          <div className="px-6 py-12 text-center">
            <p className="text-sm text-fg">No {noun}s yet</p>
          </div>
        }
      />
      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === "new" ? `New ${noun}` : `Rename ${noun}`}
        className="max-w-md"
      >
        <form onSubmit={save} className="flex flex-col gap-4">
          <Field label="Name">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={placeholder} autoFocus />
          </Field>
          <div className="btn-row">
            <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              {editing === "new" ? "Add" : "Save"}
            </Button>
          </div>
        </form>
      </Modal>
      <ConfirmDialog
        open={!!deleting}
        title={`Delete ${deleting?.name ?? noun}?`}
        description={`Records that mention this ${noun} keep its name. To stop offering it, hide it instead.`}
        confirmLabel="Delete"
        destructive
        loading={!!deleting && busy === deleting.id}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </Page>
  );
}
