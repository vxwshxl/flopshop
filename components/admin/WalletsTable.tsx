"use client";

import { useState } from "react";
import { Wallet as WalletIcon } from "lucide-react";
import { Amount } from "@/components/admin/kit";
import { DataTable, Segmented, type Column } from "@/components/admin/DataTable";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { WalletPanel } from "@/components/admin/WalletPanel";
import { byNum, byText, byDate } from "@/lib/hooks/useTableControls";
import { formatDate } from "@/lib/utils/formatters";

export interface WalletRow {
  id: string;
  balance: number;
  updated_at: string;
  name: string;
  detail: string | null;
  kind: "user" | "customer";
  ownerId: string;
}

/** Every wallet in one list: who holds credit, who owes. */
export function WalletsTable({ wallets, currency }: { wallets: WalletRow[]; currency: string }) {
  const [view, setView] = useState<"all" | "credit" | "owes">("all");
  const [open, setOpen] = useState<WalletRow | null>(null);
  const rows = wallets.filter((w) => (view === "credit" ? w.balance > 0 : view === "owes" ? w.balance < 0 : w.balance !== 0));

  const columns: Column<WalletRow>[] = [
    {
      key: "name",
      header: "Owner",
      sort: byText((w) => w.name),
      mobile: "title",
      cell: (w) => (
        <div className="min-w-0">
          <p className="truncate text-fg">{w.name}</p>
          {w.detail && <p className="truncate text-xs text-fg-3">{w.detail}</p>}
        </div>
      ),
    },
    { key: "kind", header: "Account", mobile: "badge", cell: (w) => <Badge tone="neutral">{w.kind === "user" ? "App user" : "Walk-in"}</Badge> },
    {
      key: "updated",
      header: "Last change",
      sort: byDate((w) => w.updated_at),
      defaultDir: "desc",
      hideBelow: "lg",
      mobile: false,
      cell: (w) => <span className="text-fg-3">{formatDate(w.updated_at)}</span>,
    },
    {
      key: "balance",
      header: "Balance",
      align: "right",
      sort: byNum((w) => w.balance),
      defaultDir: "desc",
      mobile: "value",
      cell: (w) => <Amount value={w.balance} currency={currency} className={w.balance < 0 ? "text-warn" : w.balance > 0 ? "text-ok" : "text-fg-3"} />,
    },
    {
      key: "open",
      header: <span className="sr-only">Open</span>,
      align: "right",
      interactive: true,
      mobile: false,
      className: "w-[1%]",
      cell: (w) => (
        <Button size="icon-sm" variant="ghost" aria-label={`Open ${w.name}'s wallet`} onClick={() => setOpen(w)}>
          <WalletIcon />
        </Button>
      ),
    },
  ];

  const credit = wallets.filter((w) => w.balance > 0);
  const owes = wallets.filter((w) => w.balance < 0);

  return (
    <>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(w) => w.id}
        onRowClick={setOpen}
        persistKey="admin:wallets"
        initialSort="balance"
        initialDir="desc"
        search={{ fields: (w) => [w.name, w.detail], placeholder: "Search people" }}
        header={<div className="px-4 pt-4 text-[15px] font-medium text-fg sm:px-5">Balances</div>}
        filters={
          <Segmented
            value={view}
            onChange={setView}
            options={[
              { value: "all", label: "Not zero", count: credit.length + owes.length },
              { value: "credit", label: "Credit", count: credit.length },
              { value: "owes", label: "Owes", count: owes.length },
            ]}
          />
        }
        summary={(visible) => (
          <span>
            Net <Amount value={visible.reduce((s, w) => s + w.balance, 0)} currency={currency} className="text-fg" />
          </span>
        )}
      />
      <Modal open={!!open} onClose={() => setOpen(null)} title={open ? `Wallet · ${open.name}` : "Wallet"}>
        {open && (
          <WalletPanel
            owner={open.kind === "user" ? { profileId: open.ownerId } : { customerId: open.ownerId }}
            initialBalance={open.balance}
            currency={currency}
          />
        )}
      </Modal>
    </>
  );
}
