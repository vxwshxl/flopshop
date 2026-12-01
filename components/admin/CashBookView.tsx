"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import toast from "react-hot-toast";
import { ArrowLeftRight, ArrowUpRight, Pencil, Plus, Trash2 } from "lucide-react";
import { Page, PageHeader, Panel, Leader, Receipt, ReceiptRule, Amount, Field } from "@/components/admin/kit";
import { DataTable, Segmented, type Column } from "@/components/admin/DataTable";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { Modal } from "@/components/ui/modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { byDate, byNum, byText } from "@/lib/hooks/useTableControls";
import { formatDate } from "@/lib/utils/formatters";
import { cn } from "@/lib/utils/cn";
import {
  addCashEntryAction,
  updateCashEntryAction,
  deleteCashEntryAction,
  moveMoneyAction,
  tagMethodAction,
  tagMethodBulkAction,
  type EntryInput,
} from "@/app/admin/cashbook/actions";
import type { CashBookSummary, CashFlow, FlowSource } from "@/lib/server/cashbook";

type Pocket = "all" | "cash" | "upi" | "untagged";
type Row = CashFlow & { running: number | null };

const SOURCE_ORDER: FlowSource[] = [
  "opening",
  "sale",
  "topup",
  "income",
  "transfer",
  "purchase",
  "withdrawal",
  "profit_share",
  "developer",
  "wallet_out",
  "expense",
  "adjustment",
];
const SOURCE_TEXT: Record<FlowSource, string> = {
  opening: "Opening balance",
  sale: "Sales",
  topup: "Wallet top-ups",
  income: "Other income",
  transfer: "Cash ↔ UPI moves",
  purchase: "Purchases",
  withdrawal: "Withdrawals",
  profit_share: "Profit shares",
  developer: "Developer payouts",
  wallet_out: "Wallet cash-outs",
  expense: "Expenses",
  adjustment: "Corrections",
};

export function CashBookView({
  flows,
  summary,
  currency,
  season,
  allTime,
  today,
}: {
  flows: CashFlow[];
  summary: CashBookSummary;
  currency: string;
  season: { name: string; startedOn: string } | null;
  allTime: boolean;
  today: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pocket, setPocket] = useState<Pocket>("all");
  const [source, setSource] = useState<"all" | FlowSource>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<CashFlow | "new" | null>(null);
  const [moving, setMoving] = useState(false);
  const [deleting, setDeleting] = useState<CashFlow | null>(null);
  const [busy, setBusy] = useState(false);

  // Running balance per pocket, written in book order (oldest first).
  const rows = useMemo<Row[]>(() => {
    const run = { cash: 0, upi: 0 };
    return flows.map((f) => {
      if (!f.account) return { ...f, running: null };
      run[f.account] += f.amount;
      return { ...f, running: Math.round(run[f.account] * 100) / 100 };
    });
  }, [flows]);

  const counts = useMemo(
    () => ({
      all: rows.length,
      cash: rows.filter((r) => r.account === "cash").length,
      upi: rows.filter((r) => r.account === "upi").length,
      untagged: rows.filter((r) => !r.account).length,
    }),
    [rows]
  );

  const shown = useMemo(
    () =>
      rows.filter(
        (r) =>
          (pocket === "all" || (pocket === "untagged" ? !r.account : r.account === pocket)) &&
          (source === "all" || r.source === source)
      ),
    [rows, pocket, source]
  );

  const sourcesPresent = useMemo(() => SOURCE_ORDER.filter((s) => rows.some((r) => r.source === s)), [rows]);

  async function tag(row: CashFlow, method: "cash" | "upi") {
    if (!row.tag) return;
    const res = await tagMethodAction(row.tag.table, row.tag.id, method);
    if (!res.ok) return toast.error(res.error);
    toast.success(`Tagged as ${method === "cash" ? "cash" : "UPI"}`);
    router.refresh();
  }

  async function tagSelected(method: "cash" | "upi") {
    const items = rows.filter((r) => selected.has(r.id) && r.tag).map((r) => r.tag!);
    if (!items.length) return;
    setBusy(true);
    const res = await tagMethodBulkAction(items, method);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    toast.success(`Tagged ${res.count} as ${method === "cash" ? "cash" : "UPI"}`);
    setSelected(new Set());
    router.refresh();
  }

  async function confirmDelete() {
    if (!deleting?.entryId) return;
    setBusy(true);
    const res = await deleteCashEntryAction(deleting.entryId);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    toast.success("Entry deleted");
    setDeleting(null);
    router.refresh();
  }

  const columns: Column<Row>[] = [
    {
      key: "date",
      header: "Date",
      cell: (r) => <span className="whitespace-nowrap text-fg-2">{formatDate(r.date)}</span>,
      sort: byDate((r) => `${r.date} ${r.at}`),
      defaultDir: "desc",
      className: "w-32",
      mobile: "meta",
    },
    {
      key: "entry",
      header: "Entry",
      cell: (r) => (
        <div className="min-w-0">
          <p className="truncate text-fg">{r.label}</p>
          {r.detail && <p className="truncate text-xs text-fg-3">{r.detail}</p>}
        </div>
      ),
      sort: byText((r) => r.label),
      mobile: "title",
      className: "max-w-[22rem]",
    },
    {
      key: "pocket",
      header: "Pocket",
      cell: (r) =>
        r.account ? (
          <Badge tone="neutral">{r.account === "cash" ? "Cash" : "UPI"}</Badge>
        ) : (
          <Badge tone="warn" dot>
            Not tagged
          </Badge>
        ),
      mobile: "badge",
      className: "w-28",
    },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      cell: (r) => <Amount value={r.amount} currency={currency} signed />,
      sort: byNum((r) => r.amount),
      defaultDir: "desc",
      mobile: "value",
      className: "w-32",
    },
    {
      key: "running",
      header: "Balance",
      align: "right",
      cell: (r) => (r.running === null ? <span className="text-fg-3">—</span> : <Amount value={r.running} currency={currency} muted />),
      mobile: false,
      hideBelow: "lg",
      className: "w-32",
    },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      align: "right",
      interactive: true,
      mobile: "actions",
      className: "w-[1%] whitespace-nowrap",
      cell: (r) =>
        r.entryId ? (
          <span className="inline-flex gap-1">
            {r.source !== "transfer" && (
              <Button size="icon-sm" variant="ghost" aria-label="Edit entry" onClick={() => setEditing(r)}>
                <Pencil />
              </Button>
            )}
            <Button size="icon-sm" variant="ghost" aria-label="Delete entry" onClick={() => setDeleting(r)}>
              <Trash2 />
            </Button>
          </span>
        ) : r.tag ? (
          <span className="inline-flex gap-1">
            <Button size="sm" variant="outline" onClick={() => tag(r, "cash")}>
              Cash
            </Button>
            <Button size="sm" variant="outline" onClick={() => tag(r, "upi")}>
              UPI
            </Button>
          </span>
        ) : r.href ? (
          <Link
            href={r.href}
            className="focus-ring inline-flex items-center gap-1 rounded text-[13px] text-fg-3 transition-colors hover:text-fg"
          >
            Open <ArrowUpRight className="size-3.5" />
          </Link>
        ) : null,
    },
  ];

  const total = summary.balance.cash + summary.balance.upi;

  return (
    <Page>
      <PageHeader
        title="Cash book"
        description={
          season && !allTime
            ? `Every rupee in and out since ${season.name} began on ${formatDate(season.startedOn)}`
            : season
              ? "Everything ever recorded, across all seasons"
              : "Everything recorded so far. Start a season in Settings to count from a known balance"
        }
        actions={
          <>
            {season && (
              <Segmented
                value={allTime ? "all" : "season"}
                onChange={(v) => router.push(v === "all" ? `${pathname}?scope=all` : pathname)}
                options={[
                  { value: "season", label: "This season" },
                  { value: "all", label: "All time" },
                ]}
              />
            )}
            <Button variant="outline" onClick={() => setMoving(true)}>
              <ArrowLeftRight /> Move money
            </Button>
            <Button onClick={() => setEditing("new")}>
              <Plus /> Add entry
            </Button>
          </>
        }
      />

      {/* The moment: what should be in the drawer and the account right now. */}
      <div className="grid gap-3 lg:grid-cols-[1fr_1fr_minmax(0,18rem)]">
        {(["cash", "upi"] as const).map((acc) => (
          <Panel key={acc} className="flex flex-col">
            <p className="text-[13px] text-fg-2">{acc === "cash" ? "Cash in drawer" : "UPI and bank"}</p>
            <p
              className={cn(
                "mt-1 font-mono text-3xl font-medium tracking-[-0.02em] tabular-nums",
                summary.balance[acc] < 0 ? "text-danger" : "text-fg"
              )}
            >
              <Amount value={summary.balance[acc]} currency={currency} />
            </p>
            <p className="mt-1 text-xs text-fg-3">
              <Amount value={summary.totalIn[acc]} currency={currency} className="text-fg-2" /> in ·{" "}
              <Amount value={summary.totalOut[acc]} currency={currency} className="text-fg-2" /> out
            </p>
            <Receipt className="mt-4">
              {SOURCE_ORDER.filter((s) => summary.bySource[acc][s] !== undefined).map((s) => (
                <Leader
                  key={s}
                  label={SOURCE_TEXT[s]}
                  value={<Amount value={summary.bySource[acc][s] ?? 0} currency={currency} signed />}
                />
              ))}
              {Object.keys(summary.bySource[acc]).length === 0 && (
                <p className="text-[13px] text-fg-3">Nothing recorded yet</p>
              )}
              <ReceiptRule />
              <Leader strong label="Balance" value={<Amount value={summary.balance[acc]} currency={currency} />} />
            </Receipt>
          </Panel>
        ))}
        <div className="flex flex-col gap-3">
          <Panel>
            <p className="text-[13px] text-fg-2">Together</p>
            <p className="mt-1 font-mono text-2xl font-medium tabular-nums text-accent">
              <Amount value={total} currency={currency} />
            </p>
            <p className="mt-1 text-xs text-fg-3">Cash and UPI the shop should be holding</p>
          </Panel>
          {summary.untagged.count > 0 && (
            <Panel>
              <p className="text-[13px] text-fg-2">Not tagged</p>
              <p className="mt-1 font-mono text-xl tabular-nums text-warn">
                <Amount value={summary.untagged.amount} currency={currency} />
              </p>
              <p className="mt-1 text-xs text-fg-3">
                {summary.untagged.count} {summary.untagged.count === 1 ? "entry has" : "entries have"} no cash or UPI
                recorded, so they are left out of both balances
              </p>
              <Button
                size="sm"
                variant="outline"
                className="mt-3"
                onClick={() => {
                  setPocket("untagged");
                  setSource("all");
                }}
              >
                Review and tag
              </Button>
            </Panel>
          )}
        </div>
      </div>

      <DataTable
        rows={shown}
        columns={columns}
        rowKey={(r) => r.id}
        persistKey="admin:cashbook"
        initialSort="date"
        initialDir="desc"
        pageSize={50}
        search={{ fields: (r) => [r.label, r.detail, r.note], placeholder: "Search entries" }}
        dateField={(r) => r.date}
        filters={
          <>
            <Segmented
              value={pocket}
              onChange={(v) => {
                setPocket(v);
                setSelected(new Set());
              }}
              options={[
                { value: "all", label: "All", count: counts.all },
                { value: "cash", label: "Cash", count: counts.cash },
                { value: "upi", label: "UPI", count: counts.upi },
                ...(counts.untagged ? [{ value: "untagged" as const, label: "Not tagged", count: counts.untagged }] : []),
              ]}
            />
            <Select value={source} onChange={(e) => setSource(e.target.value as "all" | FlowSource)} className="w-44">
              <option value="all">All types</option>
              {sourcesPresent.map((s) => (
                <option key={s} value={s}>
                  {SOURCE_TEXT[s]}
                </option>
              ))}
            </Select>
          </>
        }
        summary={(visible) => {
          const sum = visible.reduce((s, r) => s + r.amount, 0);
          return (
            <span>
              {visible.length} entries · net <Amount value={sum} currency={currency} signed className="text-fg" />
            </span>
          );
        }}
        selection={pocket === "untagged" ? { selected, onChange: setSelected, label: (r) => r.label } : undefined}
        selectionBar={(sel) => (
          <>
            <span className="text-fg">{sel.size} selected</span>
            <span className="ml-auto flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())} disabled={busy}>
                Clear
              </Button>
              <Button size="sm" variant="outline" onClick={() => tagSelected("cash")} loading={busy}>
                Tag as cash
              </Button>
              <Button size="sm" variant="outline" onClick={() => tagSelected("upi")} loading={busy}>
                Tag as UPI
              </Button>
            </span>
          </>
        )}
        empty={
          <div className="px-6 py-12 text-center">
            <p className="text-sm text-fg">No entries</p>
            <p className="mt-1 text-[13px] text-fg-3">Sales, purchases and payouts appear here as they happen</p>
          </div>
        }
      />

      <EntryDialog
        open={editing !== null}
        entry={editing === "new" ? null : editing}
        today={today}
        currency={currency}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          router.refresh();
        }}
      />
      <MoveDialog
        open={moving}
        today={today}
        currency={currency}
        balances={summary.balance}
        onClose={() => setMoving(false)}
        onSaved={() => {
          setMoving(false);
          router.refresh();
        }}
      />
      <ConfirmDialog
        open={!!deleting}
        title="Delete this entry?"
        description={
          deleting?.source === "transfer"
            ? "Both sides of this cash ↔ UPI move are removed, and the balances change back."
            : "The entry is removed and the balance changes back. This can't be undone."
        }
        confirmLabel="Delete entry"
        destructive
        loading={busy}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </Page>
  );
}

type EntryKind = EntryInput["kind"];
const KIND_HELP: Record<EntryKind, string> = {
  expense: "Money spent on anything that isn't stock: bags, rent, repairs",
  income: "Money in that isn't a sale, such as a contribution",
  adjustment: "Fix the balance after counting the drawer or checking the account",
  opening: "What the shop held when the book started",
};

function EntryDialog({
  open,
  entry,
  today,
  currency,
  onClose,
  onSaved,
}: {
  open: boolean;
  entry: CashFlow | null;
  today: string;
  currency: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const initialKind: EntryKind =
    entry && ["expense", "income", "adjustment", "opening"].includes(entry.source) ? (entry.source as EntryKind) : "expense";
  const [kind, setKind] = useState<EntryKind>(initialKind);
  const [account, setAccount] = useState<"cash" | "upi">(entry?.account ?? "cash");
  const [direction, setDirection] = useState<"in" | "out">(entry && entry.amount < 0 ? "out" : "in");
  const [amount, setAmount] = useState(entry ? String(Math.abs(entry.amount)) : "");
  const [date, setDate] = useState(entry?.date ?? today);
  const [note, setNote] = useState(entry?.note ?? "");
  const [saving, setSaving] = useState(false);

  // Reset when a different entry opens.
  const key = `${open}-${entry?.id ?? "new"}`;
  const [lastKey, setLastKey] = useState(key);
  if (key !== lastKey) {
    setLastKey(key);
    setKind(initialKind);
    setAccount(entry?.account ?? "cash");
    setDirection(entry && entry.amount < 0 ? "out" : "in");
    setAmount(entry ? String(Math.abs(entry.amount)) : "");
    setDate(entry?.date ?? today);
    setNote(entry?.note ?? "");
  }

  async function save() {
    setSaving(true);
    const input: EntryInput = { kind, account, amount, date, note, direction };
    const res = entry?.entryId ? await updateCashEntryAction(entry.entryId, input) : await addCashEntryAction(input);
    setSaving(false);
    if (!res.ok) return toast.error(res.error);
    toast.success(entry ? "Entry updated" : "Entry added");
    onSaved();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={entry ? "Edit entry" : "Add entry"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} loading={saving}>
            {entry ? "Save changes" : "Add entry"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Type" hint={KIND_HELP[kind]}>
          <Segmented
            value={kind}
            onChange={setKind}
            className="w-full"
            options={[
              { value: "expense", label: "Expense" },
              { value: "income", label: "Other income" },
              { value: "adjustment", label: "Correction" },
              { value: "opening", label: "Opening" },
            ]}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Pocket">
            <Segmented
              value={account}
              onChange={setAccount}
              options={[
                { value: "cash", label: "Cash" },
                { value: "upi", label: "UPI" },
              ]}
            />
          </Field>
          {kind === "adjustment" && (
            <Field label="Direction">
              <Segmented
                value={direction}
                onChange={setDirection}
                options={[
                  { value: "in", label: "Add" },
                  { value: "out", label: "Remove" },
                ]}
              />
            </Field>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`Amount (${currency})`}>
            <Input type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
          </Field>
          <Field label="Date">
            <DatePicker value={date} onChange={setDate} />
          </Field>
        </div>
        <Field label={kind === "expense" ? "What was it for" : "Note"}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={kind === "expense" ? "e.g. Carry bags" : "Optional"} />
        </Field>
      </div>
    </Modal>
  );
}

function MoveDialog({
  open,
  today,
  currency,
  balances,
  onClose,
  onSaved,
}: {
  open: boolean;
  today: string;
  currency: string;
  balances: { cash: number; upi: number };
  onClose: () => void;
  onSaved: () => void;
}) {
  const [from, setFrom] = useState<"cash" | "upi">("cash");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    const res = await moveMoneyAction({ from, amount, date, note });
    setSaving(false);
    if (!res.ok) return toast.error(res.error);
    toast.success("Move recorded");
    setAmount("");
    setNote("");
    onSaved();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Move money"
      description="Cash deposited into the bank, or cash taken out of UPI. Totals stay the same; only the pockets change."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} loading={saving}>
            Record move
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Direction">
          <Segmented
            value={from}
            onChange={setFrom}
            options={[
              { value: "cash", label: "Cash → UPI" },
              { value: "upi", label: "UPI → Cash" },
            ]}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={`Amount (${currency})`}
            hint={
              <>
                {from === "cash" ? "Drawer" : "UPI"} holds <Amount value={balances[from]} currency={currency} />
              </>
            }
          >
            <Input type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
          </Field>
          <Field label="Date">
            <DatePicker value={date} onChange={setDate} />
          </Field>
        </div>
        <Field label="Note">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
        </Field>
      </div>
    </Modal>
  );
}
