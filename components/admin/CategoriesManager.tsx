"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Trash2, Plus, CornerDownRight } from "lucide-react";
import toast from "react-hot-toast";
import { createClient } from "@/lib/supabase/client";
import { slugify } from "@/lib/utils/formatters";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Modal } from "@/components/ui/modal";
import { Badge } from "@/components/ui/badge";
import { Page, PageHeader } from "@/components/admin/kit";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { orderCategoryTree } from "@/lib/utils/categories";
import type { Category } from "@/lib/types";

export function CategoriesManager({
  categories,
  counts,
}: {
  categories: Category[];
  counts: Record<string, number>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null);
  const [form, setForm] = useState({
    name: "",
    icon: "📦",
    color: "#facc15",
    sort_order: "0",
    is_active: true,
    parent_id: "",
  });
  const tree = orderCategoryTree(categories);
  // Only top-level categories can be parents, and nothing may parent itself —
  // that keeps the tree one level deep, which is all the shop needs and makes
  // a cycle impossible.
  const parentOptions = categories.filter((c) => !c.parent_id && c.id !== editing?.id);
  const nameById = new Map(categories.map((c) => [c.id, c.name]));

  function openNew() {
    setEditing(null);
    setForm({
      name: "",
      icon: "📦",
      color: "#facc15",
      sort_order: String(categories.length + 1),
      is_active: true,
      parent_id: "",
    });
    setOpen(true);
  }
  function openEdit(c: Category) {
    setEditing(c);
    setForm({
      name: c.name,
      icon: c.icon,
      color: c.color,
      sort_order: String(c.sort_order),
      is_active: c.is_active,
      parent_id: c.parent_id ?? "",
    });
    setOpen(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const supabase = createClient();
    const payload = {
      name: form.name.trim(),
      slug: slugify(form.name),
      icon: form.icon || "📦",
      color: form.color,
      sort_order: parseInt(form.sort_order) || 0,
      is_active: form.is_active,
      parent_id: form.parent_id || null,
    };
    const { error } = editing
      ? await supabase.from("categories").update(payload).eq("id", editing.id)
      : await supabase.from("categories").insert(payload);
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(editing ? "Category updated" : "Category created");
    setOpen(false);
    router.refresh();
  }

  async function remove(c: Category) {
    if ((counts[c.id] ?? 0) > 0) return toast.error(`Move the ${counts[c.id]} products in ${c.name} first`);
    setDeleteTarget(c);
  }

  async function removeConfirmed() {
    if (!deleteTarget) return;
    const c = deleteTarget;
    const supabase = createClient();
    const { error } = await supabase.from("categories").delete().eq("id", c.id);
    setDeleteTarget(null);
    if (error) return toast.error(error.message);
    toast.success("Category deleted");
    router.refresh();
  }

  const columns: Column<Category>[] = [
    {
      key: "name",
      header: "Category",
      mobile: "title",
      cell: (c) => (
        <span className={`flex items-center gap-2 ${c.parent_id ? "pl-5" : ""}`}>
          {c.parent_id && <CornerDownRight className="size-3.5 shrink-0 text-fg-3" />}
          <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: c.color || "#6e6e77" }} />
          <span className={c.is_active ? "text-fg" : "text-fg-3"}>{c.name}</span>
        </span>
      ),
    },
    {
      key: "parent",
      header: "Sits under",
      hideBelow: "lg",
      mobile: "meta",
      cell: (c) => <span className="text-fg-3">{c.parent_id ? nameById.get(c.parent_id) ?? "—" : "Top level"}</span>,
    },
    {
      key: "products",
      header: "Products",
      align: "right",
      mobile: "meta",
      mobileLabel: "Products",
      cell: (c) => <span className="font-mono text-fg-2">{counts[c.id] ?? 0}</span>,
    },
    {
      key: "order",
      header: "Order",
      align: "right",
      hideBelow: "lg",
      mobile: false,
      cell: (c) => <span className="font-mono text-fg-3">{c.sort_order}</span>,
    },
    {
      key: "status",
      header: "Store",
      mobile: "badge",
      cell: (c) => (c.is_active ? <Badge tone="ok" dot>Shown</Badge> : <Badge tone="neutral">Hidden</Badge>),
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
          <Button size="icon-sm" variant="ghost" aria-label={`Edit ${c.name}`} onClick={() => openEdit(c)}>
            <Pencil />
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label={`Delete ${c.name}`} onClick={() => remove(c)} className="hover:text-danger">
            <Trash2 />
          </Button>
        </span>
      ),
    },
  ];

  return (
    <Page>
      <PageHeader
        title="Categories"
        meta={`${categories.length}`}
        description="How the store groups products. Sub-categories roll up into their parent in reports"
        actions={
          <Button onClick={openNew}>
            <Plus /> New category
          </Button>
        }
      />
      <DataTable
        rows={tree}
        columns={columns}
        rowKey={(c) => c.id}
        onRowClick={openEdit}
        pageSize={0}
        search={{ fields: (c) => [c.name, c.slug, c.parent_id ? nameById.get(c.parent_id) : null], placeholder: "Search categories" }}
      />

      <Modal open={open} onClose={() => setOpen(false)} title={editing ? `Edit ${editing.name}` : "New category"}>
        <form onSubmit={save} className="space-y-4">
          <div>
            <Label>Name</Label>
            <Input required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label>Store icon</Label>
              <Input value={form.icon} onChange={(e) => setForm((f) => ({ ...f, icon: e.target.value }))} maxLength={4} />
            </div>
            <div>
              <Label>Color</Label>
              <input
                type="color"
                value={form.color}
                onChange={(e) => setForm((f) => ({ ...f, color: e.target.value }))}
                className="h-10 w-full rounded-lg border border-line-2 bg-surface-2"
              />
            </div>
            <div>
              <Label>Sort order</Label>
              <Input type="number" value={form.sort_order} onChange={(e) => setForm((f) => ({ ...f, sort_order: e.target.value }))} />
            </div>
          </div>
          <div>
            <Label>Sits under</Label>
            <Select
              value={form.parent_id}
              onChange={(e) => setForm((f) => ({ ...f, parent_id: e.target.value }))}
            >
              <option value="">Top level</option>
              {parentOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            <p className="mt-1.5 text-xs text-fg-2">
              Products here also count under the parent: Chips shows in Snacks, and its sales roll into Snacks in reports
            </p>
          </div>
          <label className="flex items-center gap-2 text-sm text-fg">
            <input
              type="checkbox"
              checked={form.is_active}
              onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))}
              className="size-4 accent-[#f5c518]"
            />
            Show in the store
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              {editing ? "Save" : "Create"}
            </Button>
          </div>
        </form>
      </Modal>
      <ConfirmDialog
        open={!!deleteTarget}
        title={`Delete ${deleteTarget?.name ?? "category"}?`}
        description="It has no products. Any sub-categories under it move to the top level."
        confirmLabel="Delete category"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={removeConfirmed}
      />
    </Page>
  );
}
