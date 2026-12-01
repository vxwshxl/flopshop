"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { Pencil, Trash2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Panel } from "@/components/admin/kit";
import { Input, Label, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  addShareholderAction,
  updateShareholderAction,
  deleteShareholderAction,
} from "@/app/admin/shareholders/actions";
import { totalPercent } from "@/lib/utils/shareholders";
import { formatDate } from "@/lib/utils/formatters";
import type { Shareholder } from "@/lib/types";

export type LinkUser = { id: string; email: string | null; full_name: string | null };

type Draft = {
  name: string;
  type: string;
  share_percent: string;
  profit_from: string;
  profile_id: string;
  is_active: boolean;
};

const EMPTY: Draft = {
  name: "",
  type: "",
  share_percent: "",
  profit_from: "",
  profile_id: "",
  is_active: true,
};

export function ShareholdersManager({
  shareholders: initial,
  users,
}: {
  shareholders: Shareholder[];
  users: LinkUser[];
}) {
  const router = useRouter();
  const [rows, setRows] = useState(initial);
  const [editing, setEditing] = useState<Shareholder | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Shareholder | null>(null);
  const [deleting, setDeleting] = useState(false);

  const activeTotal = totalPercent(rows.filter((r) => r.is_active));
  const balanced = Math.abs(activeTotal - 100) <= 0.01;

  const userLabel = (id: string) => {
    const u = users.find((x) => x.id === id);
    return u ? u.full_name || u.email || "Linked account" : "Linked account";
  };

  function openAdd() {
    setEditing(null);
    setDraft(EMPTY);
    setOpen(true);
  }

  function openEdit(s: Shareholder) {
    setEditing(s);
    setDraft({
      name: s.name,
      type: s.type ?? "",
      share_percent: String(s.share_percent),
      profit_from: s.profit_from ?? "",
      profile_id: s.profile_id ?? "",
      is_active: s.is_active,
    });
    setOpen(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = editing
      ? await updateShareholderAction({ id: editing.id, ...draft })
      : await addShareholderAction(draft);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);

    setRows((prev) =>
      editing ? prev.map((r) => (r.id === editing.id ? res.shareholder : r)) : [...prev, res.shareholder]
    );
    toast.success(editing ? "Shareholder updated." : "Shareholder added.");
    setOpen(false);
    setEditing(null);
    router.refresh();
  }

  async function removeConfirmed() {
    if (!deleteTarget) return;
    setDeleting(true);
    const res = await deleteShareholderAction(deleteTarget.id);
    setDeleting(false);
    if (!res.ok) return toast.error(res.error);
    setRows((prev) => prev.filter((r) => r.id !== deleteTarget.id));
    setDeleteTarget(null);
    toast.success("Shareholder removed.");
    router.refresh();
  }

  return (
    <Panel
      title="Shareholders"
      description="Active shares must add up to 100% before anyone can be paid"
      actions={
        <Button size="sm" variant="outline" onClick={openAdd}>
          <Plus /> New shareholder
        </Button>
      }
    >
      {rows.length === 0 ? (
        <p className="text-[13px] text-fg-3">No shareholders yet</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {rows.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-2.5 first:pt-0">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <span className={s.is_active ? "text-fg" : "text-fg-3"}>{s.name}</span>
                  {!s.is_active && <Badge tone="neutral">Inactive</Badge>}
                </p>
                <p className="truncate text-xs text-fg-3">
                  {[s.type, s.profit_from && `from ${formatDate(s.profit_from)}`, s.profile_id ? userLabel(s.profile_id) : null].filter(Boolean).join(" · ")}
                  {!s.profile_id && <span className="text-warn">{s.type || s.profit_from ? " · " : ""}No account linked</span>}
                </p>
              </div>
              <span className="w-14 shrink-0 text-right font-mono text-sm text-fg">{Number(s.share_percent)}%</span>
              <span className="flex shrink-0 gap-1">
                <Button size="icon-sm" variant="ghost" aria-label={`Edit ${s.name}`} onClick={() => openEdit(s)}>
                  <Pencil />
                </Button>
                <Button size="icon-sm" variant="ghost" aria-label={`Remove ${s.name}`} onClick={() => setDeleteTarget(s)} className="hover:text-danger">
                  <Trash2 />
                </Button>
              </span>
            </li>
          ))}
          <li className="flex items-center justify-between gap-3 pt-2.5 text-[13px]">
            <span className="text-fg-3">Active shares</span>
            <span className={`font-mono ${balanced ? "text-fg" : "text-warn"}`}>
              {activeTotal}%{balanced ? "" : " · needs to be 100%"}
            </span>
          </li>
        </ul>
      )}

      <Modal
        open={open}
        onClose={() => {
          setOpen(false);
          setEditing(null);
        }}
        title={editing ? `Edit ${editing.name}` : "New shareholder"}
      >
        <form onSubmit={save} className="space-y-4">
          <div>
            <Label htmlFor="sh-name">Name</Label>
            <Input
              id="sh-name"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="e.g. Philip"
              autoFocus
            />
          </div>
          <div>
            <Label htmlFor="sh-type">Type</Label>
            <Input
              id="sh-type"
              value={draft.type}
              onChange={(e) => setDraft({ ...draft, type: e.target.value })}
              placeholder="e.g. founder, investor, developer"
            />
          </div>
          <div>
            <Label htmlFor="sh-pct">Share %</Label>
            <Input
              id="sh-pct"
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={draft.share_percent}
              onChange={(e) => setDraft({ ...draft, share_percent: e.target.value })}
              placeholder="0"
            />
          </div>
          <div>
            <Label htmlFor="sh-from">Count profit from</Label>
            <Input
              id="sh-from"
              type="date"
              value={draft.profit_from}
              onChange={(e) => setDraft({ ...draft, profit_from: e.target.value })}
            />
            <p className="mt-1 text-xs text-fg-3">
              Optional — leave blank to earn on all-time profit (e.g. founders).
            </p>
          </div>
          <div>
            <Label htmlFor="sh-account">Linked account</Label>
            <Select
              value={draft.profile_id}
              onChange={(e) => setDraft({ ...draft, profile_id: e.target.value })}
            >
              <option value="">— No account —</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name || u.email || u.id}
                </option>
              ))}
            </Select>
            <p className="mt-1 text-xs text-fg-3">
              The user who can view & confirm this shareholder&apos;s settlements from their account.
            </p>
          </div>
          <label className="flex items-center gap-2 text-sm text-fg">
            <input
              type="checkbox"
              checked={draft.is_active}
              onChange={(e) => setDraft({ ...draft, is_active: e.target.checked })}
              className="h-4 w-4 accent-[#f5c518]"
            />
            Active (included in the split)
          </label>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setOpen(false);
                setEditing(null);
              }}
            >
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
        title="Remove shareholder"
        description={`Remove ${deleteTarget?.name ?? "this shareholder"} from the roster?`}
        confirmLabel="Remove"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={removeConfirmed}
      />
    </Panel>
  );
}
