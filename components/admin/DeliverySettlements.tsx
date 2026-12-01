"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Panel, Receipt, Leader, ReceiptRule, Amount } from "@/components/admin/kit";
import { formatDateTime } from "@/lib/utils/formatters";
import { settleDeliveryPartnerAction } from "@/app/admin/delivery/actions";

export type PendingSettlement = {
  partnerId: string;
  name: string;
  orderCount: number;
  cashToCollect: number;
  /** Earnings that will be paid into the partner's wallet on settle. */
  walletCredit: number;
  net: number;
};

export type SettlementHistoryRow = {
  id: string;
  name: string;
  order_count: number;
  net_amount: number;
  created_at: string;
  confirmed: boolean;
  confirmed_at: string | null;
};

export function DeliverySettlements({
  pending,
  history,
  currency,
}: {
  pending: PendingSettlement[];
  history: SettlementHistoryRow[];
  currency: string;
}) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();

  function settle(partnerId: string) {
    startTransition(async () => {
      const res = await settleDeliveryPartnerAction(partnerId);
      if (!res.ok) {
        toast.error(res.error ?? "Couldn't settle");
        return;
      }
      toast.success("Settled. Waiting for the partner to confirm");
      router.refresh();
    });
  }

  return (
    <Panel title="Settlements" description="Partners hand over the cash they collected; their earnings go to their wallet">
      <div className="flex flex-col gap-5">
        {pending.length === 0 ? (
          <p className="text-[13px] text-fg-3">Nothing to settle. Every delivered order is reconciled</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {pending.map((p) => (
              <div key={p.partnerId} className="flex flex-col gap-3 rounded-card border border-line bg-surface-2 p-4">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="truncate text-sm text-fg">{p.name}</p>
                  <span className="shrink-0 font-mono text-xs text-fg-3">{p.orderCount} orders</span>
                </div>
                <Receipt>
                  <Leader label="Cash they hold" value={<Amount value={p.cashToCollect} currency={currency} />} />
                  <Leader label="Earnings to wallet" value={<Amount value={p.walletCredit} currency={currency} />} tone="ok" />
                  <ReceiptRule />
                  <Leader strong label="Collect from them" value={<Amount value={p.net} currency={currency} />} />
                </Receipt>
                <Button size="sm" disabled={busy} onClick={() => settle(p.partnerId)}>
                  Settle up
                </Button>
              </div>
            ))}
          </div>
        )}

        {history.length > 0 && (
          <div>
            <p className="mb-2 text-[13px] text-fg-2">Recent settlements</p>
            <ul className="flex flex-col divide-y divide-line rounded-card border border-line">
              {history.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate text-fg">{h.name}</p>
                    <p className="text-xs text-fg-3">
                      {h.order_count} orders · {formatDateTime(h.created_at)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Amount value={Number(h.net_amount)} currency={currency} className="text-fg" />
                    {h.confirmed ? (
                      <Badge tone="ok" dot>Confirmed</Badge>
                    ) : (
                      <Badge tone="warn" dot>Awaiting partner</Badge>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Panel>
  );
}
