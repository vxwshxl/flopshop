import "server-only";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { istDateString, paymentSplit } from "@/lib/utils/formatters";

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

const round2 = (n: number) => Math.round(n * 100) / 100;
const accountOf = (method: string | null | undefined): Account | null => {
  const m = (method ?? "").trim().toLowerCase();
  if (m === "cash") return "cash";
  if (m === "upi" || m === "bank" || m === "bank transfer") return "upi";
  return null;
};

interface OrderRow {
  id: string;
  created_at: string;
  status: string;
  payment_method: string;
  payment_status: string;
  total_amount: number;
  paid_cash: number;
  paid_upi: number;
  amount_paid: number | null;
}

/** Load and assemble every flow since `sinceISO` (null = all time). */
export async function loadCashBook(sinceISO: string | null): Promise<{ flows: CashFlow[]; summary: CashBookSummary }> {
  const supabase = await createClient();
  const sinceDay = sinceISO ? istDateString(sinceISO) : null;

  const ordersQ = (from: number, to: number) => {
    let q = supabase
      .from("orders")
      .select("id, created_at, status, payment_method, payment_status, total_amount, paid_cash, paid_upi, amount_paid")
      .neq("status", "cancelled")
      .neq("payment_status", "pending");
    if (sinceISO) q = q.gte("created_at", sinceISO);
    return q.order("created_at", { ascending: true }).order("id").range(from, to);
  };
  const walletQ = (from: number, to: number) => {
    let q = supabase
      .from("wallet_transactions")
      .select("id, amount, type, method, note, created_at, wallet:wallets!wallet_transactions_wallet_id_fkey(profile:profiles(full_name), customer:customers(name))");
    if (sinceISO) q = q.gte("created_at", sinceISO);
    return q.order("created_at", { ascending: true }).order("id").range(from, to);
  };
  const since = <Q extends { gte: (c: string, v: string) => Q }>(q: Q, col: string, v: string | null) => (v ? q.gte(col, v) : q);

  const [orders, wallet, batches, loosePurchases, withdrawals, shares, devs, transfers, entries] = await Promise.all([
    fetchAllRows<OrderRow>(ordersQ),
    fetchAllRows<{
      id: string;
      amount: number;
      type: string;
      method: string | null;
      note: string | null;
      created_at: string;
      wallet: { profile: { full_name: string | null } | null; customer: { name: string } | null } | null;
    }>(walletQ),
    since(
      supabase.from("purchase_batches").select("id, purchase_date, supplier, method, paid_cash, created_at, purchases(total_cost)"),
      "purchase_date",
      sinceDay
    ),
    fetchAllRows<{
      id: string;
      purchase_date: string;
      product_name: string;
      total_cost: number;
      supplier: string | null;
      payment_method: string | null;
      created_at: string;
    }>((from, to) =>
      since(
        supabase
          .from("purchases")
          .select("id, purchase_date, product_name, total_cost, supplier, payment_method, created_at")
          .is("batch_id", null),
        "purchase_date",
        sinceDay
      )
        .order("purchase_date")
        .order("id")
        .range(from, to)
    ),
    since(supabase.from("withdrawals").select("id, date, amount, method, purpose, note, created_at"), "date", sinceDay),
    since(
      supabase.from("shareholder_settlements").select("id, name, amount, method, created_at, note"),
      "created_at",
      sinceISO
    ),
    since(
      supabase.from("developer_settlements").select("id, amount, method, paid_cash, paid_upi, created_at, note"),
      "created_at",
      sinceISO
    ),
    since(supabase.from("method_transfers").select("id, date, note, created_at, legs:method_transfer_legs(method, delta)"), "date", sinceDay),
    since(
      supabase.from("cash_entries").select("id, entry_date, account, amount, kind, note, transfer_group, created_at"),
      "entry_date",
      sinceDay
    ),
  ]);

  const flows: CashFlow[] = [];

  // ── Sales, one line per day per pocket ───────────────────────────────────
  const sales = new Map<string, { cash: number; upi: number; orders: Set<string>; at: string }>();
  for (const o of orders) {
    const total = Number(o.total_amount);
    if (total <= 0) continue;
    const s = paymentSplit(o);
    // Part-paid: only what was actually collected, in the same proportion.
    const factor =
      o.payment_status === "partial" ? Math.min(Math.max(Number(o.amount_paid ?? 0) / total, 0), 1) : 1;
    const cash = s.cash * factor;
    const upi = (s.upi + s.bank) * factor;
    if (cash <= 0 && upi <= 0) continue;
    const day = istDateString(o.created_at);
    const d = sales.get(day) ?? { cash: 0, upi: 0, orders: new Set<string>(), at: o.created_at };
    d.cash += cash;
    d.upi += upi;
    d.orders.add(o.id);
    d.at = o.created_at;
    sales.set(day, d);
  }
  for (const [day, d] of sales) {
    const n = d.orders.size;
    const detail = `${n} order${n === 1 ? "" : "s"}`;
    if (d.cash > 0.004)
      flows.push({ id: `sale-cash-${day}`, date: day, at: d.at, account: "cash", amount: round2(d.cash), source: "sale", label: "Sales", detail, href: `/admin/orders?day=${day}` });
    if (d.upi > 0.004)
      flows.push({ id: `sale-upi-${day}`, date: day, at: d.at, account: "upi", amount: round2(d.upi), source: "sale", label: "Sales", detail, href: `/admin/orders?day=${day}` });
  }

  // ── Wallet money that really changed hands ───────────────────────────────
  for (const t of wallet) {
    const amount = Number(t.amount);
    const who = t.wallet?.profile?.full_name ?? t.wallet?.customer?.name ?? "Wallet";
    if (amount > 0) {
      // Change left at the door is always cash.
      const account = t.type === "change" ? "cash" : accountOf(t.method);
      if (!account) continue;
      flows.push({
        id: `w-${t.id}`,
        date: istDateString(t.created_at),
        at: t.created_at,
        account,
        amount,
        source: "topup",
        label: t.type === "change" ? "Change kept in wallet" : "Wallet top-up",
        detail: who,
        href: "/admin/wallet",
        note: t.note,
      });
    } else if (amount < 0) {
      const account = accountOf(t.method);
      if (!account) continue;
      flows.push({
        id: `w-${t.id}`,
        date: istDateString(t.created_at),
        at: t.created_at,
        account,
        amount,
        source: "wallet_out",
        label: "Wallet cash-out",
        detail: who,
        href: "/admin/wallet",
        note: t.note,
      });
    }
  }

  // ── Purchases ─────────────────────────────────────────────────────────────
  type BatchRow = {
    id: string;
    purchase_date: string;
    supplier: string | null;
    method: "cash" | "upi" | "split";
    paid_cash: number;
    created_at: string;
    purchases: { total_cost: number }[] | null;
  };
  for (const b of (batches.data as BatchRow[] | null) ?? []) {
    const total = (b.purchases ?? []).reduce((s, p) => s + Number(p.total_cost), 0);
    if (total <= 0) continue;
    const items = b.purchases?.length ?? 0;
    const detail = `${b.supplier ?? "No supplier"} · ${items} item${items === 1 ? "" : "s"}`;
    const base = { date: b.purchase_date, at: b.created_at, source: "purchase" as const, label: "Purchase", detail, href: `/admin/purchases?batch=${b.id}` };
    if (b.method === "split") {
      const cash = Math.min(Number(b.paid_cash), total);
      if (cash > 0) flows.push({ ...base, id: `pb-${b.id}-c`, account: "cash", amount: -round2(cash) });
      if (total - cash > 0) flows.push({ ...base, id: `pb-${b.id}-u`, account: "upi", amount: -round2(total - cash) });
    } else {
      flows.push({ ...base, id: `pb-${b.id}`, account: b.method, amount: -round2(total) });
    }
  }
  for (const p of loosePurchases) {
    const account = accountOf(p.payment_method);
    flows.push({
      id: `p-${p.id}`,
      date: p.purchase_date,
      at: p.created_at,
      account,
      amount: -Number(p.total_cost),
      source: "purchase",
      label: "Purchase",
      detail: `${p.product_name}${p.supplier ? ` · ${p.supplier}` : ""}`,
      href: "/admin/purchases",
      tag: account ? undefined : { table: "purchase", id: p.id },
    });
  }

  // ── Withdrawals, profit shares, developer payouts ────────────────────────
  type W = { id: string; date: string; amount: number; method: string; purpose: string | null; note: string | null; created_at: string };
  for (const w of (withdrawals.data as W[] | null) ?? []) {
    flows.push({
      id: `wd-${w.id}`,
      date: w.date,
      at: w.created_at,
      account: accountOf(w.method),
      amount: -Number(w.amount),
      source: "withdrawal",
      label: "Withdrawal",
      detail: w.purpose ?? undefined,
      href: "/admin/withdrawals",
      note: w.note,
    });
  }
  type S = { id: string; name: string; amount: number; method: string | null; created_at: string; note: string | null };
  for (const s of (shares.data as S[] | null) ?? []) {
    if (Number(s.amount) <= 0) continue;
    const account = accountOf(s.method);
    flows.push({
      id: `sh-${s.id}`,
      date: istDateString(s.created_at),
      at: s.created_at,
      account,
      amount: -Number(s.amount),
      source: "profit_share",
      label: "Profit share",
      detail: s.name,
      href: "/admin/shareholders",
      tag: account ? undefined : { table: "shareholder_settlement", id: s.id },
      note: s.note,
    });
  }
  type D = { id: string; amount: number; method: string | null; paid_cash: number; paid_upi: number; created_at: string; note: string | null };
  for (const d of (devs.data as D[] | null) ?? []) {
    const date = istDateString(d.created_at);
    const base = { date, at: d.created_at, source: "developer" as const, label: "Developer payout", href: "/admin/shareholders", note: d.note };
    const cash = Number(d.paid_cash ?? 0);
    const upi = Number(d.paid_upi ?? 0);
    if (cash > 0 || upi > 0) {
      if (cash > 0) flows.push({ ...base, id: `dv-${d.id}-c`, account: "cash", amount: -cash });
      if (upi > 0) flows.push({ ...base, id: `dv-${d.id}-u`, account: "upi", amount: -upi });
    } else if (Number(d.amount) > 0) {
      flows.push({ ...base, id: `dv-${d.id}`, account: accountOf(d.method), amount: -Number(d.amount) });
    }
  }

  // ── Income transfers between methods (older reconciliation tool) ─────────
  type T = { id: string; date: string; note: string | null; created_at: string; legs: { method: string; delta: number }[] | null };
  for (const t of (transfers.data as T[] | null) ?? []) {
    for (const [i, leg] of (t.legs ?? []).entries()) {
      const account = accountOf(leg.method);
      if (!account || Number(leg.delta) === 0) continue;
      flows.push({
        id: `mt-${t.id}-${i}`,
        date: t.date,
        at: t.created_at,
        account,
        amount: Number(leg.delta),
        source: "transfer",
        label: "Income transfer",
        detail: t.note ?? undefined,
        href: "/admin/reports",
      });
    }
  }

  // ── Hand-entered lines ───────────────────────────────────────────────────
  for (const e of (entries.data as CashEntryRow[] | null) ?? []) {
    flows.push({
      id: `ce-${e.id}`,
      date: e.entry_date,
      at: e.created_at,
      account: e.account,
      amount: Number(e.amount),
      source: e.kind,
      label: SOURCE_LABEL[e.kind],
      detail: e.note ?? undefined,
      entryId: e.id,
      note: e.note,
    });
  }

  // Oldest first — the order a book is written in.
  flows.sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at) || a.id.localeCompare(b.id));

  const summary: CashBookSummary = {
    since: sinceISO,
    balance: { cash: 0, upi: 0 },
    totalIn: { cash: 0, upi: 0 },
    totalOut: { cash: 0, upi: 0 },
    bySource: { cash: {}, upi: {} },
    untagged: { count: 0, amount: 0 },
  };
  for (const f of flows) {
    if (!f.account) {
      summary.untagged.count += 1;
      summary.untagged.amount += f.amount;
      continue;
    }
    summary.balance[f.account] += f.amount;
    if (f.amount >= 0) summary.totalIn[f.account] += f.amount;
    else summary.totalOut[f.account] -= f.amount;
    summary.bySource[f.account][f.source] = (summary.bySource[f.account][f.source] ?? 0) + f.amount;
  }
  for (const a of ["cash", "upi"] as const) {
    summary.balance[a] = round2(summary.balance[a]);
    summary.totalIn[a] = round2(summary.totalIn[a]);
    summary.totalOut[a] = round2(summary.totalOut[a]);
  }
  summary.untagged.amount = round2(summary.untagged.amount);

  return { flows, summary };
}
