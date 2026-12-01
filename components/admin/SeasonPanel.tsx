"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { Download, RotateCcw } from "lucide-react";
import { Panel, Field, Amount, Leader, Receipt } from "@/components/admin/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Checkbox } from "@/components/admin/DataTable";
import { formatDate } from "@/lib/utils/formatters";
import { startSeasonAction } from "@/app/admin/settings/actions";

export interface SeasonRow {
  id: string;
  name: string;
  started_at: string;
  opening_cash: number;
  opening_upi: number;
  note: string | null;
  stock_snapshot: { id: string; name: string; stock: number }[];
}

function downloadSnapshot(s: SeasonRow) {
  const rows = [["Product", "Stock before reset"], ...s.stock_snapshot.map((p) => [p.name, String(p.stock)])];
  const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `stock-before-${s.name.replace(/\s+/g, "-").toLowerCase()}.csv` });
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Seasons: a fresh start for stock and the books after profits are shared.
 * Nothing is deleted — products, customers, wallets and every past order stay;
 * stock goes to zero (kept in a snapshot) and the figures count from the start.
 */
export function SeasonPanel({ seasons, stockedProducts, currency }: { seasons: SeasonRow[]; stockedProducts: number; currency: string }) {
  const router = useRouter();
  const current = seasons[0] ?? null;
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [cash, setCash] = useState("");
  const [upi, setUpi] = useState("");
  const [note, setNote] = useState("");
  const [agree, setAgree] = useState(false);
  const [saving, setSaving] = useState(false);

  async function start() {
    setSaving(true);
    const res = await startSeasonAction({ name, openingCash: Number(cash) || 0, openingUpi: Number(upi) || 0, note });
    setSaving(false);
    if (!res.ok) return toast.error(res.error);
    toast.success(`${name.trim()} started`);
    setOpen(false);
    setAgree(false);
    router.refresh();
  }

  return (
    <div id="season" className="scroll-mt-20">
      <Panel
        title="Season"
        description={
          current
            ? `${current.name}, started ${formatDate(current.started_at)}. The dashboard, cash book and purchases count from this date`
            : "No season yet. Figures cover everything since the shop opened"
        }
        actions={
          <Button variant="outline" onClick={() => setOpen(true)}>
            <RotateCcw /> Start new season
          </Button>
        }
      >
        {seasons.length === 0 ? (
          <p className="text-[13px] text-fg-3">
            Start a season once the current profits are shared out. You&apos;ll count the cash and check the UPI balance, and the
            cash book starts from those amounts.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {seasons.map((s, i) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-fg">
                    {s.name}
                    {i === 0 && <span className="ml-2 text-xs text-accent">Current</span>}
                  </p>
                  <p className="text-xs text-fg-3">Started {formatDate(s.started_at)}{s.note ? ` · ${s.note}` : ""}</p>
                </div>
                <div className="flex gap-6 text-[13px]">
                  <span className="text-fg-3">
                    Opening cash <Amount value={Number(s.opening_cash)} currency={currency} className="text-fg" />
                  </span>
                  <span className="text-fg-3">
                    Opening UPI <Amount value={Number(s.opening_upi)} currency={currency} className="text-fg" />
                  </span>
                </div>
                {s.stock_snapshot.length > 0 && (
                  <Button size="sm" variant="ghost" onClick={() => downloadSnapshot(s)}>
                    <Download /> Stock before reset
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Start a new season"
        description="Do this after the current season's profits are shared out"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={start} loading={saving} disabled={!agree || !name.trim()}>
              Start season
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Name">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Spring 2027" autoFocus />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={`Cash in drawer (${currency})`} hint="Count it now">
              <Input type="number" inputMode="decimal" min="0" step="0.01" value={cash} onChange={(e) => setCash(e.target.value)} placeholder="0" />
            </Field>
            <Field label={`UPI and bank (${currency})`} hint="From the app's balance">
              <Input type="number" inputMode="decimal" min="0" step="0.01" value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="0" />
            </Field>
          </div>
          <Field label="Note">
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
          </Field>

          <Receipt className="rounded-card border border-line bg-surface-2 p-3">
            <Leader label="Stock set to zero" value={`${stockedProducts} products`} />
            <Leader label="Opening balance" value={<Amount value={(Number(cash) || 0) + (Number(upi) || 0)} currency={currency} />} />
            <Leader label="Products, customers, users" value="Kept" tone="muted" />
            <Leader label="Wallet credit and unpaid dues" value="Carried over" tone="muted" />
            <Leader label="Past orders and purchases" value="Kept, under All time" tone="muted" />
          </Receipt>

          <label className="flex cursor-pointer items-start gap-3 text-sm text-fg">
            <Checkbox checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5" />
            <span>
              I&apos;ve shared out this season&apos;s profits and counted the money. Stock goes to zero now; a copy is kept for
              download.
            </span>
          </label>
        </div>
      </Modal>
    </div>
  );
}
