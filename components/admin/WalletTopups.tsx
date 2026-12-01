"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/utils/formatters";
import { Panel, Amount } from "@/components/admin/kit";
import { Badge } from "@/components/ui/badge";
import { approveTopupAction, rejectTopupAction } from "@/app/admin/wallet/actions";

export type TopupRow = {
  id: string;
  amount: number;
  method: "cash" | "upi";
  reference: string | null;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  name: string;
  email: string | null;
};

export function WalletTopups({
  pending,
  history,
  currency,
}: {
  pending: TopupRow[];
  history: TopupRow[];
  currency: string;
}) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();

  function approve(id: string) {
    startTransition(async () => {
      const res = await approveTopupAction(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Approved. Credit added to their wallet");
      router.refresh();
    });
  }
  function reject(id: string) {
    startTransition(async () => {
      const res = await rejectTopupAction(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Request rejected");
      router.refresh();
    });
  }

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Panel title="Top-up requests" description="Check the money arrived, then approve to add the credit">
        {pending.length === 0 ? (
          <p className="text-[13px] text-fg-3">Nothing waiting</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {pending.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="text-sm text-fg">{r.name}</p>
                  <p className="text-xs text-fg-3">
                    {formatDateTime(r.created_at)} · {r.method === "cash" ? "Cash" : "UPI"}
                    {r.reference ? ` · ref ${r.reference}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Amount value={Number(r.amount)} currency={currency} className="mr-1 text-base text-fg" />
                  <Button size="sm" disabled={busy} onClick={() => approve(r.id)}>
                    <Check /> Approve
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => reject(r.id)}>
                    <X /> Reject
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Recently reviewed">
        {history.length === 0 ? (
          <p className="text-[13px] text-fg-3">No reviewed requests yet</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {history.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="truncate text-fg">{r.name}</p>
                  <p className="text-xs text-fg-3">
                    {formatDateTime(r.created_at)} · {r.method === "cash" ? "Cash" : "UPI"}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <Amount value={Number(r.amount)} currency={currency} className="text-fg" />
                  {r.status === "approved" ? <Badge tone="ok">Approved</Badge> : <Badge tone="danger">Rejected</Badge>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
