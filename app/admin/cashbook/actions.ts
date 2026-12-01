"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { requireAdmin, type ActionResult } from "@/lib/server/auth";

type Account = "cash" | "upi";
type Kind = "expense" | "income" | "adjustment" | "opening";

export interface EntryInput {
  date: string;
  account: Account;
  /** Positive number; the kind decides the sign (expense = out). */
  amount: number | string;
  kind: Kind;
  /** Corrections can go either way. */
  direction?: "in" | "out";
  note?: string;
}

function parse(input: EntryInput): { date: string; account: Account; amount: number; kind: Kind; note: string | null } | string {
  const date = input.date?.trim();
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return "Pick a valid date";
  const value = Math.abs(Number(input.amount));
  if (!Number.isFinite(value) || value <= 0) return "Enter an amount above zero";
  const account: Account = input.account === "upi" ? "upi" : "cash";
  const kinds: Kind[] = ["expense", "income", "adjustment", "opening"];
  const kind = kinds.includes(input.kind) ? input.kind : "expense";
  const out = kind === "expense" || (kind === "adjustment" && input.direction === "out");
  const note = input.note?.trim() || null;
  if (kind === "expense" && !note) return "Say what the expense was for";
  return { date, account, amount: Number((out ? -value : value).toFixed(2)), kind, note };
}

function done() {
  revalidatePath("/admin/cashbook");
  revalidatePath("/admin");
}

export async function addCashEntryAction(input: EntryInput): Promise<ActionResult> {
  const actor = await requireAdmin();
  if (!actor) return { ok: false, error: "Not authorized" };
  const v = parse(input);
  if (typeof v === "string") return { ok: false, error: v };
  const { error } = await createAdminClient()
    .from("cash_entries")
    .insert({ entry_date: v.date, account: v.account, amount: v.amount, kind: v.kind, note: v.note, created_by: actor.id });
  if (error) return { ok: false, error: error.message };
  done();
  return { ok: true };
}

export async function updateCashEntryAction(id: string, input: EntryInput): Promise<ActionResult> {
  const actor = await requireAdmin();
  if (!actor) return { ok: false, error: "Not authorized" };
  const v = parse(input);
  if (typeof v === "string") return { ok: false, error: v };
  const admin = createAdminClient();
  const { data: row } = await admin.from("cash_entries").select("transfer_group").eq("id", id).single();
  if (row?.transfer_group) return { ok: false, error: "Edit a cash ↔ UPI move by deleting it and adding it again" };
  const { error } = await admin
    .from("cash_entries")
    .update({ entry_date: v.date, account: v.account, amount: v.amount, kind: v.kind, note: v.note })
    .eq("id", id);
  if (error) return { ok: false, error: error.message };
  done();
  return { ok: true };
}

/** Deletes an entry — both legs, when it is half of a cash ↔ UPI move. */
export async function deleteCashEntryAction(id: string): Promise<ActionResult> {
  const actor = await requireAdmin();
  if (!actor) return { ok: false, error: "Not authorized" };
  const admin = createAdminClient();
  const { data: row } = await admin.from("cash_entries").select("transfer_group").eq("id", id).single();
  const q = admin.from("cash_entries").delete();
  const { error } = row?.transfer_group ? await q.eq("transfer_group", row.transfer_group) : await q.eq("id", id);
  if (error) return { ok: false, error: error.message };
  done();
  return { ok: true };
}

/** Money moved between the drawer and UPI — e.g. cash deposited to the bank. */
export async function moveMoneyAction(input: { date: string; from: Account; amount: number | string; note?: string }): Promise<ActionResult> {
  const actor = await requireAdmin();
  if (!actor) return { ok: false, error: "Not authorized" };
  const value = Math.abs(Number(input.amount));
  if (!Number.isFinite(value) || value <= 0) return { ok: false, error: "Enter an amount above zero" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date ?? "")) return { ok: false, error: "Pick a valid date" };
  const from: Account = input.from === "upi" ? "upi" : "cash";
  const to: Account = from === "cash" ? "upi" : "cash";
  const group = crypto.randomUUID();
  const note = input.note?.trim() || (from === "cash" ? "Cash deposited to UPI/bank" : "Cash taken out of UPI/bank");
  const amount = Number(value.toFixed(2));
  const { error } = await createAdminClient().from("cash_entries").insert([
    { entry_date: input.date, account: from, amount: -amount, kind: "transfer", note, transfer_group: group, created_by: actor.id },
    { entry_date: input.date, account: to, amount, kind: "transfer", note, transfer_group: group, created_by: actor.id },
  ]);
  if (error) return { ok: false, error: error.message };
  done();
  return { ok: true };
}

/** Records how an untagged purchase or profit share was paid. */
export async function tagMethodAction(
  table: "purchase" | "purchase_batch" | "shareholder_settlement",
  id: string,
  method: Account
): Promise<ActionResult> {
  const actor = await requireAdmin();
  if (!actor) return { ok: false, error: "Not authorized" };
  const admin = createAdminClient();
  const m = method === "upi" ? "upi" : "cash";
  const res =
    table === "purchase"
      ? await admin.from("purchases").update({ payment_method: m }).eq("id", id)
      : table === "purchase_batch"
        ? await admin.from("purchase_batches").update({ method: m }).eq("id", id)
        : await admin.from("shareholder_settlements").update({ method: m }).eq("id", id);
  if (res.error) return { ok: false, error: res.error.message };
  done();
  revalidatePath("/admin/purchases");
  revalidatePath("/admin/shareholders");
  return { ok: true };
}

/** Tags many untagged rows at once (e.g. a semester of older purchases). */
export async function tagMethodBulkAction(
  items: { table: "purchase" | "purchase_batch" | "shareholder_settlement"; id: string }[],
  method: Account
): Promise<ActionResult<{ count: number }>> {
  const actor = await requireAdmin();
  if (!actor) return { ok: false, error: "Not authorized" };
  if (items.length === 0) return { ok: true, count: 0 };
  if (items.length > 1000) return { ok: false, error: "Tag 1000 rows or fewer at a time" };
  const admin = createAdminClient();
  const m = method === "upi" ? "upi" : "cash";
  const ids = (t: string) => items.filter((i) => i.table === t).map((i) => i.id);
  const results = await Promise.all([
    ids("purchase").length ? admin.from("purchases").update({ payment_method: m }).in("id", ids("purchase")) : null,
    ids("purchase_batch").length ? admin.from("purchase_batches").update({ method: m }).in("id", ids("purchase_batch")) : null,
    ids("shareholder_settlement").length
      ? admin.from("shareholder_settlements").update({ method: m }).in("id", ids("shareholder_settlement"))
      : null,
  ]);
  const failed = results.find((r) => r?.error);
  if (failed?.error) return { ok: false, error: failed.error.message };
  done();
  return { ok: true, count: items.length };
}
