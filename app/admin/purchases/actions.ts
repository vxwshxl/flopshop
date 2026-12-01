"use server";

import { revalidatePath } from "next/cache";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import type { Role } from "@/lib/types";

async function requireAdmin(): Promise<boolean> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const { data } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  return ((data?.role ?? "user") as Role) === "admin";
}

export interface PurchaseEdit {
  quantity: number;
  unit_price: number;
  supplier?: string | null;
  purchase_date: string;
  notes?: string | null;
}

/**
 * Edits a purchase. If the quantity changes, stock is adjusted by the delta so
 * inventory stays honest. The product's weighted-average cost is intentionally
 * NOT recomputed (historical cost stays put — same policy as everywhere else).
 */
export async function updatePurchaseAction(id: string, edit: PurchaseEdit) {
  if (!(await requireAdmin())) return { ok: false, error: "Not authorized." };
  const admin = createAdminClient();

  const { data: old, error: loadErr } = await admin
    .from("purchases")
    .select("product_id, quantity")
    .eq("id", id)
    .single();
  if (loadErr || !old) return { ok: false, error: loadErr?.message ?? "Purchase not found." };

  const qty = Math.max(1, Math.floor(edit.quantity));
  const unit = Math.max(0, Number(edit.unit_price) || 0);

  const { error: updErr } = await admin
    .from("purchases")
    .update({
      quantity: qty,
      unit_price: unit,
      total_cost: qty * unit,
      supplier: edit.supplier?.trim() || null,
      purchase_date: edit.purchase_date,
      notes: edit.notes?.trim() || null,
    })
    .eq("id", id);
  if (updErr) return { ok: false, error: updErr.message };

  // Apply the stock difference (new qty − old qty).
  const delta = qty - Number(old.quantity);
  if (delta !== 0 && old.product_id) {
    await admin.rpc("adjust_stock", { p_product_id: old.product_id, p_delta: delta });
  }

  revalidatePath("/admin/purchases");
  return { ok: true };
}

/** Deletes a purchase and removes the stock it had added. */
export async function deletePurchaseAction(id: string) {
  if (!(await requireAdmin())) return { ok: false, error: "Not authorized." };
  const admin = createAdminClient();

  const { data: row, error: loadErr } = await admin
    .from("purchases")
    .select("product_id, quantity")
    .eq("id", id)
    .single();
  if (loadErr || !row) return { ok: false, error: loadErr?.message ?? "Purchase not found." };

  const { error: delErr } = await admin.from("purchases").delete().eq("id", id);
  if (delErr) return { ok: false, error: delErr.message };

  if (row.product_id) {
    await admin.rpc("adjust_stock", { p_product_id: row.product_id, p_delta: -Number(row.quantity) });
  }

  revalidatePath("/admin/purchases");
  return { ok: true };
}

export interface PurchaseBatchInput {
  purchase_date: string;
  supplier?: string | null;
  method: "cash" | "upi" | "split";
  /** Cash part of a split payment. */
  paid_cash?: number;
  notes?: string | null;
  lines: { product_id: string; quantity: number; unit_price: number }[];
}

/**
 * Records one restock trip in a single step: the batch (date, supplier, how it
 * was paid) and every product line in it. Each line adds its stock and updates
 * the product's weighted-average cost, exactly as single purchases always have.
 */
export async function createPurchaseBatchAction(
  input: PurchaseBatchInput
): Promise<{ ok: true; batchId: string; count: number; total: number } | { ok: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !(await requireAdmin())) return { ok: false, error: "Not authorized." };

  const date = input.purchase_date?.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) return { ok: false, error: "Pick the purchase date." };
  const method = (["cash", "upi", "split"] as const).includes(input.method) ? input.method : "cash";

  // Merge repeated products into one line each.
  const merged = new Map<string, { quantity: number; unit_price: number }>();
  for (const l of input.lines ?? []) {
    const qty = Math.floor(Number(l.quantity));
    const price = Number(l.unit_price);
    if (!l.product_id || !Number.isFinite(qty) || qty <= 0) return { ok: false, error: "Every line needs a quantity of at least 1." };
    if (!Number.isFinite(price) || price < 0) return { ok: false, error: "Unit costs can't be negative." };
    const prev = merged.get(l.product_id);
    merged.set(l.product_id, prev ? { quantity: prev.quantity + qty, unit_price: price } : { quantity: qty, unit_price: price });
  }
  if (merged.size === 0) return { ok: false, error: "Add at least one product." };

  const admin = createAdminClient();
  const { data: products, error: pErr } = await admin.from("products").select("id, name").in("id", [...merged.keys()]);
  if (pErr) return { ok: false, error: pErr.message };
  const nameOf = new Map((products ?? []).map((p) => [p.id as string, p.name as string]));
  if (nameOf.size !== merged.size) return { ok: false, error: "A product in this purchase no longer exists." };

  const total = [...merged.values()].reduce((s, l) => s + l.quantity * l.unit_price, 0);
  const paidCash = method === "split" ? Math.min(Math.max(Number(input.paid_cash) || 0, 0), total) : 0;

  // A new supplier name is saved to the directory for next time.
  const supplier = input.supplier?.trim() || null;
  if (supplier) {
    const { data: existing } = await admin.from("suppliers").select("id").ilike("name", supplier).limit(1);
    if (!existing?.length) await admin.from("suppliers").insert({ name: supplier, is_active: true });
  }

  const { data: batch, error: bErr } = await admin
    .from("purchase_batches")
    .insert({ purchase_date: date, supplier, method, paid_cash: paidCash, notes: input.notes?.trim() || null, created_by: user.id })
    .select("id")
    .single();
  if (bErr || !batch) return { ok: false, error: bErr?.message ?? "Couldn't save the purchase." };

  const rows = [...merged.entries()].map(([product_id, l]) => ({
    batch_id: batch.id,
    product_id,
    product_name: nameOf.get(product_id)!,
    quantity: l.quantity,
    unit_price: l.unit_price,
    total_cost: Math.round(l.quantity * l.unit_price * 100) / 100,
    supplier,
    purchase_date: date,
    notes: input.notes?.trim() || null,
    created_by: user.id,
  }));
  const { error: rErr } = await admin.from("purchases").insert(rows);
  if (rErr) {
    await admin.from("purchase_batches").delete().eq("id", batch.id);
    return { ok: false, error: rErr.message };
  }

  // Stock + weighted-average cost, line by line (the RPC locks each product row).
  const failed: string[] = [];
  for (const r of rows) {
    const { error } = await admin.rpc("record_purchase_cost", {
      p_product_id: r.product_id,
      p_qty: r.quantity,
      p_unit_cost: r.unit_price,
    });
    if (error) failed.push(r.product_name);
  }

  revalidatePath("/admin/purchases");
  revalidatePath("/admin/products");
  revalidatePath("/admin/cashbook");
  if (failed.length) return { ok: false, error: `Saved, but stock didn't update for: ${failed.join(", ")}. Edit those lines to retry.` };
  return { ok: true, batchId: batch.id, count: rows.length, total };
}

/** Changes how a whole restock trip was paid. */
export async function setBatchPaymentAction(batchId: string, method: "cash" | "upi" | "split", paidCash = 0) {
  if (!(await requireAdmin())) return { ok: false, error: "Not authorized." };
  const m = (["cash", "upi", "split"] as const).includes(method) ? method : "cash";
  const { error } = await createAdminClient()
    .from("purchase_batches")
    .update({ method: m, paid_cash: m === "split" ? Math.max(Number(paidCash) || 0, 0) : 0 })
    .eq("id", batchId);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/admin/purchases");
  revalidatePath("/admin/cashbook");
  return { ok: true };
}
