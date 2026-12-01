"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { Trash2, UserCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Panel, Receipt, Leader, Amount } from "@/components/admin/kit";
import { Segmented } from "@/components/admin/DataTable";
import { tagMethodAction } from "@/app/admin/cashbook/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/utils/formatters";
import { settleShareholderAction, deleteSettlementAction } from "@/app/admin/shareholders/actions";

export type SettlementRow = {
  id: string;
  amount: number;
  /** Change left in the holder's share by this (partial) settlement. */
  carry_forward: number;
  profit_base: number;
  settled_through: string;
  status: "pending" | "confirmed";
  /** How it was paid; null on payouts recorded before this was tracked. */
  method: "cash" | "upi" | null;
  confirmed_at: string | null;
  note: string | null;
  created_at: string;
};

export type HolderView = {
  id: string;
  name: string;
  type: string | null;
  share_percent: number;
  profit_from: string | null;
  is_active: boolean;
  linkedLabel: string | null;
  outstandingBase: number;
  /** Their % cut of the profit accrued since their last cutoff. */
  outstandingShare: number;
  /** Change carried over from their last partial settlement. */
  outstandingCarry: number;
  /** What they're owed now — share + carry. */
  outstandingAmount: number;
  history: SettlementRow[];
};

function StatusBadge({ status }: { status: "pending" | "confirmed" }) {
  return status === "confirmed" ? (
    <Badge tone="ok" dot>Received</Badge>
  ) : (
    <Badge tone="warn" dot>Awaiting them</Badge>
  );
}

function HolderCard({ holder, currency }: { holder: HolderView; currency: string }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  // Amount to pay out now — defaults to the full balance, but can be trimmed to
  // pay a round number and leave the change in the holder's share.
  const [amount, setAmount] = useState(holder.outstandingAmount.toFixed(2));
  const [method, setMethod] = useState<"cash" | "upi" | null>(null);
  const [allHistory, setAllHistory] = useState(false);
  const history = allHistory ? holder.history : holder.history.slice(0, 5);
  const [busy, startTransition] = useTransition();
  const [reverseTarget, setReverseTarget] = useState<SettlementRow | null>(null);
  const [reversing, setReversing] = useState(false);

  // Refill the field whenever the balance moves (new orders, a reversal, another
  // settle) — adjusting state during render, not in an effect.
  const [syncedTo, setSyncedTo] = useState(holder.outstandingAmount);
  if (syncedTo !== holder.outstandingAmount) {
    setSyncedTo(holder.outstandingAmount);
    setAmount(holder.outstandingAmount.toFixed(2));
  }

  const pay = Number(amount);
  const valid = Number.isFinite(pay) && pay > 0 && pay <= holder.outstandingAmount;
  // What stays in their share when they're paid less than they're owed.
  const remainder = valid ? Number((holder.outstandingAmount - pay).toFixed(2)) : 0;

  function settle() {
    if (!valid) {
      toast.error(
        pay > holder.outstandingAmount
          ? "That's more than they're owed"
          : "Enter an amount above zero"
      );
      return;
    }
    if (!method) {
      toast.error("Choose cash or UPI");
      return;
    }
    startTransition(async () => {
      const res = await settleShareholderAction(holder.id, note, Number(pay.toFixed(2)), method);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        res.carry > 0
          ? `Paid ${formatCurrency(res.amount, currency)} to ${res.name} · ${formatCurrency(res.carry, currency)} stays in their share`
          : `Paid ${formatCurrency(res.amount, currency)} to ${res.name}`
      );
      setNote("");
      setMethod(null);
      router.refresh();
    });
  }

  async function reverseConfirmed() {
    if (!reverseTarget) return;
    setReversing(true);
    const res = await deleteSettlementAction(reverseTarget.id);
    setReversing(false);
    if (!res.ok) return toast.error(res.error);
    setReverseTarget(null);
    toast.success("Payout reversed");
    router.refresh();
  }

  async function tag(h: SettlementRow, m: "cash" | "upi") {
    const res = await tagMethodAction("shareholder_settlement", h.id, m);
    if (!res.ok) return toast.error(res.error);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4 rounded-card border border-line bg-surface-2/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-baseline gap-2">
            <span className="text-[15px] text-fg">{holder.name}</span>
            <span className="font-mono text-xs text-fg-3">{holder.share_percent}%</span>
            {!holder.is_active && <Badge tone="neutral">Inactive</Badge>}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-fg-3">
            {holder.type && <span className="capitalize">{holder.type}</span>}
            {holder.type && " · "}
            {holder.linkedLabel ? (
              <span className="inline-flex items-center gap-1">
                <UserCheck className="size-3" /> {holder.linkedLabel}
              </span>
            ) : (
              <span className="text-warn">No account linked</span>
            )}
          </p>
        </div>
        <div className="text-right">
          <Amount value={holder.outstandingAmount} currency={currency} className="text-xl text-fg" />
          <p className="text-xs text-fg-3">owed now</p>
        </div>
      </div>

      <Receipt>
        <Leader label={`${holder.share_percent}% of profit`} value={<Amount value={holder.outstandingBase} currency={currency} muted />} />
        <Leader label="Their share" value={<Amount value={holder.outstandingShare} currency={currency} />} />
        {holder.outstandingCarry > 0 && <Leader label="Kept from last payout" value={<Amount value={holder.outstandingCarry} currency={currency} />} />}
        {holder.profit_from && <p className="text-xs text-fg-3">Counting from {formatDate(holder.profit_from)}</p>}
      </Receipt>

      {holder.outstandingAmount > 0 && (
        <div className="flex flex-col gap-2.5 border-t border-line pt-4">
          <div className="grid gap-2 sm:grid-cols-[10rem_auto_minmax(0,1fr)]">
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-fg-3">{currency}</span>
              <Input
                value={amount}
                inputMode="decimal"
                aria-label={`Amount to pay ${holder.name}`}
                onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
                className="pl-7 pr-12 font-mono"
              />
              {pay !== holder.outstandingAmount && (
                <button
                  type="button"
                  onClick={() => setAmount(holder.outstandingAmount.toFixed(2))}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-xs text-fg-3 hover:bg-surface-3 hover:text-fg"
                >
                  Full
                </button>
              )}
            </div>
            <Segmented
              value={method ?? ("" as "cash")}
              onChange={setMethod}
              options={[
                { value: "cash", label: "Cash" },
                { value: "upi", label: "UPI" },
              ]}
            />
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note" />
          </div>
          <Button disabled={busy || !valid || !method} onClick={settle}>
            {method ? `Pay ${formatCurrency(valid ? pay : 0, currency)} by ${method === "cash" ? "cash" : "UPI"}` : "Choose cash or UPI to pay"}
          </Button>
          {valid && remainder > 0 && <p className="text-xs text-fg-3">{formatCurrency(remainder, currency)} stays in {holder.name}&apos;s share</p>}
          {!valid && amount.trim() !== "" && (
            <p className="text-xs text-danger">Enter up to {formatCurrency(holder.outstandingAmount, currency)}</p>
          )}
        </div>
      )}

      {holder.history.length > 0 && (
        <ul className="flex flex-col divide-y divide-line border-t border-line">
          {history.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5 text-[13px]">
              <Amount value={h.amount} currency={currency} className="w-20 text-fg" />
              {h.method ? (
                <Badge tone="neutral">{h.method === "cash" ? "Cash" : "UPI"}</Badge>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <span className="text-xs text-warn">Paid by?</span>
                  <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => tag(h, "cash")}>
                    Cash
                  </Button>
                  <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => tag(h, "upi")}>
                    UPI
                  </Button>
                </span>
              )}
              <StatusBadge status={h.status} />
              <span className="text-xs text-fg-3">{formatDateTime(h.created_at)}</span>
              {h.carry_forward > 0 && <span className="text-xs text-fg-3">{formatCurrency(h.carry_forward, currency)} kept</span>}
              {h.note && <span className="min-w-0 truncate text-xs text-fg-3">{h.note}</span>}
              <button
                onClick={() => setReverseTarget(h)}
                className="ml-auto grid size-7 place-items-center rounded-control text-fg-3 hover:bg-danger/10 hover:text-danger"
                aria-label="Reverse payout"
                title="Reverse payout"
              >
                <Trash2 className="size-3.5" />
              </button>
            </li>
          ))}
          {holder.history.length > 5 && (
            <li className="pt-2.5">
              <button type="button" onClick={() => setAllHistory((v) => !v)} className="text-xs text-fg-3 hover:text-fg">
                {allHistory ? "Show fewer" : `Show all ${holder.history.length} payouts`}
              </button>
            </li>
          )}
        </ul>
      )}

      <ConfirmDialog
        open={!!reverseTarget}
        title="Reverse this payout?"
        description={
          reverseTarget
            ? `${formatCurrency(reverseTarget.amount, currency)} goes back into ${holder.name}'s balance and out of the cash book.`
            : ""
        }
        confirmLabel="Reverse payout"
        destructive
        loading={reversing}
        onCancel={() => setReverseTarget(null)}
        onConfirm={reverseConfirmed}
      />
    </div>
  );
}

export function ShareholderSettlements({ holders, currency }: { holders: HolderView[]; currency: string }) {
  const active = holders.filter((h) => h.is_active || h.history.length > 0);
  return (
    <Panel title="Pay out profit">
      {active.length === 0 ? (
        <p className="text-[13px] text-fg-3">No shareholders yet. Add them in the list below</p>
      ) : (
        <div className="grid gap-3 xl:grid-cols-2">
          {active.map((h) => (
            <HolderCard key={h.id} holder={h} currency={currency} />
          ))}
        </div>
      )}
    </Panel>
  );
}
