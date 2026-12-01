"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Wallet as WalletIcon, Search } from "lucide-react";
import toast from "react-hot-toast";
import {
  adminAdjustWalletAction,
  adminTransferCreditAction,
  searchWalletOwnersAction,
  type WalletOwnerOption,
} from "@/app/admin/wallet/actions";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/admin/DataTable";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { WalletTxnList } from "@/components/wallet/WalletTxnList";
import { formatCurrency } from "@/lib/utils/formatters";
import type { WalletOwner } from "@/lib/server/wallet";
import type { WalletTransactionView, WalletTxnMethod, WalletTxnType } from "@/lib/types";

type Mode = "add" | "deduct" | "transfer";

/**
 * Admin panel to view a wallet balance + history, add/deduct store credit, and
 * transfer it to another user/customer. Works for either a login profile or a
 * walk-in customer (the `owner` decides).
 */
export function WalletPanel({
  owner,
  initialBalance,
  transactions,
  currency,
}: {
  owner: WalletOwner;
  initialBalance: number;
  transactions?: WalletTransactionView[];
  currency: string;
}) {
  const router = useRouter();
  const [balance, setBalance] = useState(initialBalance);
  const [mode, setMode] = useState<Mode>("add");
  const [amount, setAmount] = useState("");
  const [type, setType] = useState<WalletTxnType>("change");
  const [method, setMethod] = useState<WalletTxnMethod>("cash");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  // Transfer recipient search.
  const [recipientQuery, setRecipientQuery] = useState("");
  const [recipientResults, setRecipientResults] = useState<WalletOwnerOption[]>([]);
  const [recipient, setRecipient] = useState<WalletOwnerOption | null>(null);
  const searchSeq = useRef(0);

  useEffect(() => {
    if (mode !== "transfer" || recipient) return;
    const q = recipientQuery.trim();
    const seq = ++searchSeq.current;
    const t = setTimeout(
      async () => {
        const res = q.length < 2 ? [] : await searchWalletOwnersAction(q);
        if (seq === searchSeq.current) setRecipientResults(res);
      },
      q.length < 2 ? 0 : 250
    );
    return () => clearTimeout(t);
  }, [recipientQuery, recipient, mode]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) return toast.error("Enter an amount greater than 0.");

    setSaving(true);
    if (mode === "transfer") {
      if (!recipient) {
        setSaving(false);
        return toast.error("Pick a recipient.");
      }
      const toOwner: WalletOwner =
        recipient.kind === "profile" ? { profileId: recipient.id } : { customerId: recipient.id };
      const res = await adminTransferCreditAction(owner, toOwner, amt, note);
      setSaving(false);
      if (!res.ok) return toast.error(res.error);
      setBalance(res.fromBalance);
      resetForm();
      toast.success(`Transferred ${formatCurrency(amt, currency)} to ${recipient.label}.`);
      return router.refresh();
    }

    const signed = mode === "add" ? amt : -amt;
    const res = await adminAdjustWalletAction(owner, signed, type, note, type === "topup" ? method : null);
    setSaving(false);
    if (!res.ok) return toast.error(res.error);
    setBalance(res.balance);
    resetForm();
    toast.success(mode === "add" ? "Credit added." : "Credit deducted.");
    router.refresh();
  }

  function resetForm() {
    setAmount("");
    setNote("");
    setRecipient(null);
    setRecipientQuery("");
    setRecipientResults([]);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-card border border-line bg-surface-2 px-4 py-3">
        <span className="flex items-center gap-2 text-[13px] text-fg-2">
          <WalletIcon className="size-4 text-fg-3" />
          {balance < 0 ? "Owes the shop" : "Credit"}
        </span>
        <span className={`font-mono text-xl tabular-nums ${balance < 0 ? "text-warn" : "text-fg"}`}>
          {formatCurrency(Math.abs(balance), currency)}
        </span>
      </div>

      <form onSubmit={submit} className="space-y-3">
        <Segmented
          value={mode}
          onChange={setMode}
          className="w-full [&>button]:flex-1 [&>button]:justify-center"
          options={[
            { value: "add", label: "Add" },
            { value: "deduct", label: "Deduct" },
            { value: "transfer", label: "Transfer" },
          ]}
        />

        {mode === "transfer" ? (
          <div className="space-y-3">
            <div>
              <Label>Send to</Label>
              {recipient ? (
                <div className="flex items-center justify-between gap-3 rounded-control border border-line-2 bg-surface-2 px-3 py-2 text-sm">
                  <span className="min-w-0 break-words font-medium text-fg">
                    {recipient.label}
                    {recipient.sublabel ? <span className="ml-1 text-xs text-fg-3">· {recipient.sublabel}</span> : null}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRecipient(null)}
                    className="shrink-0 text-xs font-medium text-fg-3 hover:text-fg"
                  >
                    Change
                  </button>
                </div>
              ) : (
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-2" />
                  <Input
                    value={recipientQuery}
                    onChange={(e) => setRecipientQuery(e.target.value)}
                    placeholder="Search people"
                    className="pl-9"
                  />
                  {recipientResults.length > 0 && (
                    <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-card border border-line-2 bg-surface-2 p-1 text-fg shadow-[0_12px_32px_-12px_rgba(0,0,0,0.7)]">
                      {recipientResults.map((r) => (
                        <button
                          type="button"
                          key={`${r.kind}:${r.id}`}
                          onClick={() => {
                            setRecipient(r);
                            setRecipientResults([]);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm hover:bg-surface-3"
                        >
                          <span className="min-w-0 truncate">{r.label}</span>
                          <span className="shrink-0 text-xs text-fg-3">{r.sublabel ?? r.kind}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
            <div>
              <Label>Amount ({currency})</Label>
              <Input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Amount ({currency})</Label>
                <Input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
              </div>
              <div>
                <Label>Reason</Label>
                <Select value={type} onChange={(e) => setType(e.target.value as WalletTxnType)}>
                  <option value="change">No change at counter</option>
                  <option value="topup">Cash/UPI top-up</option>
                  <option value="withdrawal">Cash withdrawal</option>
                  <option value="adjustment">Manual adjustment</option>
                </Select>
              </div>
            </div>
            {type === "topup" && (
              <div>
                <Label>Paid via</Label>
                <Select value={method} onChange={(e) => setMethod(e.target.value as WalletTxnMethod)}>
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="bank">Bank transfer</option>
                  <option value="other">Other</option>
                </Select>
              </div>
            )}
          </>
        )}

        <div>
          <Label>Note</Label>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={1} placeholder="e.g. Change owed on an order" />
        </div>
        <Button type="submit" loading={saving} className="w-full">
          {mode === "add" ? "Add credit" : mode === "deduct" ? "Deduct credit" : "Transfer credit"}
        </Button>
      </form>

      {transactions && transactions.length > 0 && (
        <div>
          <p className="mb-2 text-[13px] text-fg-2">History</p>
          <WalletTxnList transactions={transactions} currency={currency} />
        </div>
      )}
    </div>
  );
}

