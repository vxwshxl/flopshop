"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { TrendingUp, CheckCircle2, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { formatCurrency, formatDateTime } from "@/lib/utils/formatters";
import { confirmSettlementAction } from "@/app/admin/shareholders/actions";

export type MySettlement = {
  id: string;
  amount: number;
  /** Change left in your share by this payout instead of being paid out. */
  carry_forward: number;
  settled_through: string;
  status: "pending" | "confirmed";
  confirmed_at: string | null;
  note: string | null;
  created_at: string;
};

export function ShareholderAccountCard({
  name,
  sharePercent,
  settlements,
  currency,
}: {
  name: string;
  sharePercent: number;
  settlements: MySettlement[];
  currency: string;
}) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [confirming, setConfirming] = useState<string | null>(null);

  const pendingTotal = settlements
    .filter((s) => s.status === "pending")
    .reduce((sum, s) => sum + Number(s.amount), 0);

  const pag = usePagination(settlements);

  function confirm(id: string) {
    setConfirming(id);
    startTransition(async () => {
      const res = await confirmSettlementAction(id);
      setConfirming(null);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Settlement confirmed as received");
      router.refresh();
    });
  }

  return (
    <div className="mt-6">
      <div className="glass rounded-panel">
      <div className="glass-line flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <TrendingUp className="h-4 w-4 shrink-0 text-accent" />
          <h3 className="min-w-0 break-words text-sm font-medium text-fg">
            Your shareholder payouts
          </h3>
        </div>
        <span className="min-w-0 break-words text-xs text-fg-3">
          {name} · {sharePercent}%
        </span>
      </div>

      <div className="space-y-3 p-4">
        {pendingTotal > 0 && (
          <div className="rounded-card border border-warn/30 bg-warn/10 px-4 py-3 text-sm">
            <span className="font-medium text-warn">
              {formatCurrency(pendingTotal, currency)}
            </span>{" "}
            <span className="text-fg">
              awaiting your confirmation.
            </span>
          </div>
        )}

        {settlements.length === 0 ? (
          <p className="text-xs text-fg-3">No settlements yet.</p>
        ) : (
          <div className="space-y-2">
            {pag.pageItems.map((s) => (
              <div
                key={s.id}
                className="rounded-lg border px-3 py-2.5 border-line"
              >
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <span className="num font-medium text-fg">
                    {formatCurrency(Number(s.amount), currency)}
                  </span>
                  {s.status === "confirmed" ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-ok/12 px-2 py-0.5 text-[11px] font-medium text-ok">
                      <CheckCircle2 className="h-3 w-3" /> Confirmed
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-warn/12 px-2 py-0.5 text-[11px] font-medium text-warn">
                      <Clock className="h-3 w-3" /> Pending
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-fg-3">
                  Settled {formatDateTime(s.created_at)}
                  {s.confirmed_at ? ` · confirmed ${formatDateTime(s.confirmed_at)}` : ""}
                </p>
                {Number(s.carry_forward) > 0 && (
                  <p className="mt-0.5 text-xs text-fg-3">
                    {formatCurrency(Number(s.carry_forward), currency)} kept in your share.
                  </p>
                )}
                {s.note && (
                  <p className="mt-0.5 text-xs text-fg">“{s.note}”</p>
                )}
                {s.status === "pending" && (
                  <Button
                    onClick={() => confirm(s.id)}
                    disabled={busy && confirming === s.id}
                    className="mt-2 !px-3 !py-1.5 text-xs"
                  >
                    Confirm received
                  </Button>
                )}
              </div>
            ))}
            <Pagination
              page={pag.page}
              totalPages={pag.totalPages}
              perPage={pag.perPage}
              total={pag.total}
              onPage={pag.setPage}
              onPerPage={pag.setPerPage}
            />
          </div>
        )}
      </div>
      </div>
    </div>
  );
}
