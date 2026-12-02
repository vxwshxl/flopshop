import "server-only";
import { createClient } from "@/lib/supabase/server";
import { istDateString } from "@/lib/utils/formatters";

/**
 * The cash book: every movement of real money in or out of the shop's two
 * pockets — the cash drawer and the UPI/bank account — since the season
 * started.
 *
 * Nothing here is stored twice. Each line is read from the record that caused
 * it (an order, a top-up, a purchase, a withdrawal, a profit share), so fixing
 * that record fixes the book. Only what has no other home — opening balances,
 * expenses, moving cash into UPI, corrections — lives in `cash_entries`.
 *
 * Rules, so the balance means "money we should be holding":
 *  - Sales count when paid, on the order's day: the cash/UPI legs from
 *    `paymentSplit`, scaled down for part-paid orders. Wallet-paid parts are
 *    not new money — that arrived as a top-up.
 *  - Delivery cash counts at sale time. Partners hand all of it over, and their
 *    earnings go to their wallet, leaving as a wallet cash-out.
 *  - Bank transfers sit with UPI: both land in the same bank account.
 *  - Purchases and profit shares with no method recorded are "not tagged":
 *    listed, totalled, but kept out of both balances until someone tags them.
 */

export type Account = "cash" | "upi";

export type FlowSource =
  | "opening"
  | "sale"
  | "topup"
  | "wallet_out"
  | "purchase"
  | "withdrawal"
  | "profit_share"
  | "developer"
  | "expense"
  | "income"
  | "transfer"
  | "adjustment";

export const SOURCE_LABEL: Record<FlowSource, string> = {
  opening: "Opening balance",
  sale: "Sales",
  topup: "Wallet top-up",
  wallet_out: "Wallet cash-out",
  purchase: "Purchase",
  withdrawal: "Withdrawal",
  profit_share: "Profit share",
  developer: "Developer payout",
  expense: "Expense",
  income: "Other income",
  transfer: "Cash ↔ UPI",
  adjustment: "Correction",
};

export interface CashFlow {
  id: string;
  /** IST calendar day, YYYY-MM-DD. */
  date: string;
  /** For ordering within a day. */
  at: string;
  /** null = no method recorded yet. */
  account: Account | null;
  /** Signed: + in, − out. */
  amount: number;
  source: FlowSource;
  label: string;
  detail?: string;
  /** Where to fix it. */
  href?: string;
  /** Hand-entered rows can be edited in place. */
  entryId?: string;
  /** Tag target for untagged rows. */
  tag?: { table: "purchase_batch" | "purchase" | "shareholder_settlement"; id: string };
  note?: string | null;
}

export interface CashBookSummary {
  since: string | null;
  balance: Record<Account, number>;
  totalIn: Record<Account, number>;
  totalOut: Record<Account, number>;
  bySource: Record<Account, Partial<Record<FlowSource, number>>>;
  untagged: { count: number; amount: number };
}

export interface CashEntryRow {
  id: string;
  entry_date: string;
  account: Account;
  amount: number;
  kind: "opening" | "expense" | "income" | "transfer" | "adjustment";
  note: string | null;
  transfer_group: string | null;
  created_at: string;
}

interface RpcResult {
  balance: Record<Account, number>;
  in: Record<Account, number>;
  out: Record<Account, number>;
  by_source: Record<string, number>;
  untagged: { count: number; amount: number };
  counts: { all: number; cash: number; upi: number; untagged: number };
  sources: FlowSource[];
  total: number;
  net: number;
  rows: {
    id: string;
    date: string;
    at: string;
    account: Account | null;
    amount: number;
    source: FlowSource;
    label: string;
    detail: string | null;
    href: string | null;
    entry_id: string | null;
    tag_table: "purchase" | "shareholder_settlement" | null;
    tag_id: string | null;
    note: string | null;
    running: number | null;
  }[];
}

export interface CashBookPage {
  summary: CashBookSummary;
  rows: (CashFlow & { running: number | null })[];
  total: number;
  net: number;
  counts: RpcResult["counts"];
  sources: FlowSource[];
}

function toSummary(r: RpcResult, since: string | null): CashBookSummary {
  const bySource: CashBookSummary["bySource"] = { cash: {}, upi: {} };
  for (const [k, v] of Object.entries(r.by_source ?? {})) {
    const [acc, src] = k.split(":") as [Account, FlowSource];
    if (acc === "cash" || acc === "upi") bySource[acc][src] = Number(v);
  }
  const n = (x: Record<Account, number>) => ({ cash: Number(x?.cash ?? 0), upi: Number(x?.upi ?? 0) });
  return {
    since,
    balance: n(r.balance),
    totalIn: n(r.in),
    totalOut: n(r.out),
    bySource,
    untagged: { count: Number(r.untagged?.count ?? 0), amount: Number(r.untagged?.amount ?? 0) },
  };
}

/**
 * One page of the cash book plus its totals, computed by the database
 * (admin_cash_flows view + admin_cashbook). `sinceISO` is the season start.
 */
export async function loadCashBookPage(sinceISO: string | null, sp: Record<string, string | undefined> = {}): Promise<CashBookPage> {
  const supabase = await createClient();
  const per = Math.min(Math.max(Number(sp.per) || 50, 1), 500);
  const page = Math.max(Number(sp.page) || 1, 1);
  const { data, error } = await supabase.rpc("admin_cashbook", {
    p: {
      since: sinceISO ? istDateString(sinceISO) : "",
      account: sp.pocket ?? "all",
      source: sp.type ?? "all",
      q: sp.q ?? "",
      from: sp.from ?? "",
      to: sp.to ?? "",
      sort: sp.sort ?? "date",
      dir: sp.dir ?? "desc",
      limit: per,
      offset: (page - 1) * per,
    },
  });
  if (error) throw new Error(error.message);
  const r = data as RpcResult;
  return {
    summary: toSummary(r, sinceISO),
    total: Number(r.total),
    net: Number(r.net),
    counts: r.counts,
    sources: r.sources ?? [],
    rows: (r.rows ?? []).map((x) => ({
      id: x.id,
      date: x.date,
      at: x.at,
      account: x.account,
      amount: Number(x.amount),
      source: x.source,
      label: x.label,
      detail: x.detail ?? undefined,
      href: x.href ?? undefined,
      entryId: x.entry_id ?? undefined,
      tag: x.tag_table && x.tag_id ? { table: x.tag_table, id: x.tag_id } : undefined,
      note: x.note,
      running: x.running === null ? null : Number(x.running),
    })),
  };
}

/** Just the balances — for the dashboard. */
export async function loadCashSummary(sinceISO: string | null): Promise<{ summary: CashBookSummary }> {
  const { summary } = await loadCashBookPage(sinceISO, { per: "1" });
  return { summary };
}
