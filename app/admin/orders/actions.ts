"use server";

import { paidByLabel, settlementNote } from "@/lib/utils/settlement";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/server";
import {
  adjustStockForItems,
  applyStockDeltas,
  createOrder,
  updateOrderStatus,
  type CreateOrderInput,
  type CreateOrderResult,
} from "@/lib/server/orders";
import {
  refundOrderCredit,
  adjustWallet,
  reconcileOrderAdjustment,
  type WalletOwner,
} from "@/lib/server/wallet";
import { sendPushToUsers } from "@/lib/push/server";
import {
  statusDeductsStock,
  deliverySplit,
  DOOR_CHANGE_MAX,
  BULK_PAYMENT_LIMIT,
} from "@/lib/utils/orderHelpers";
import { settingsToMap, DEFAULT_SETTINGS } from "@/lib/utils/settings";
import type { OrderStatus, OrderType, PaymentMethod, PaymentStatus, Role } from "@/lib/types";

async function requireRole(roles: Role[]): Promise<{ id: string; role: Role } | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  const role = (data?.role ?? "user") as Role;
  return roles.includes(role) ? { id: user.id, role } : null;
}

export async function setOrderStatusAction(
  orderId: string,
  status: OrderStatus,
  otp_code?: string,
  cancel_reason?: string | null
) {
  const actor = await requireRole(["admin", "delivery"]);
  if (!actor) return { ok: false, error: "Not authorized." };

  // Read the order (service role) to enforce type/ownership rules.
  const admin = createAdminClient();
  const { data: order } = await admin
    .from("orders")
    .select("order_type, delivery_person_id, otp_code, status, is_manual")
    .eq("id", orderId)
    .single();
  if (!order) return { ok: false, error: "Order not found." };

  const isDelivery = order.order_type === "delivery";
  const isDispatchOrComplete = status === "out_for_delivery" || status === "delivered";
  const isAssignedToActor = order.delivery_person_id === actor.id;

  if (isDelivery && isDispatchOrComplete) {
    // Dispatch / completion of a delivery is reserved for whoever is assigned to
    // it — a delivery partner OR an admin who claimed it on the delivery page.
    if (!isAssignedToActor) {
      return { ok: false, error: "Only the assigned delivery partner can dispatch or complete this order." };
    }
  } else if (actor.role === "delivery") {
    // Delivery partners may only dispatch/complete their assigned orders (above);
    // they can't set any other status.
    return { ok: false, error: "Not allowed." };
  }

  // OTP completion only applies to online orders that actually have one. Manual /
  // walk-in orders are handed over in person, so an admin completes them directly.
  if (status === "delivered" && !order.is_manual && order.otp_code) {
    if (!otp_code || otp_code.trim().length !== 4) {
      return { ok: false, error: "Enter the 4-digit order OTP." };
    }
    if (order.otp_code !== otp_code.trim()) {
      return { ok: false, error: "Incorrect OTP. Please try again." };
    }
  }

  if (status === "cancelled" && !cancel_reason?.trim()) {
    return { ok: false, error: "Enter a cancellation reason." };
  }

  const result = await updateOrderStatus(orderId, status, cancel_reason);
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/delivery");
  return result;
}

/**
 * Complete a cash delivery when the partner had no change. `cash_received` is
 * what the customer actually handed over: the difference against the order total
 * lands in their wallet — a positive one as store credit, a negative one as a
 * debt they settle later. Capped at DOOR_CHANGE_MAX so a typo can't create a
 * large liability, and gated on the OTP like any other completion, so the
 * customer consents to the rounding at the moment they hand the code over.
 *
 * The order total is never rewritten (it feeds revenue and the shareholder
 * split); the cash taken is recorded separately in `cash_collected` and only
 * changes what this partner owes the shop at settlement.
 */
export async function completeCashDeliveryAction(
  orderId: string,
  otp_code: string,
  cash_received: number
): Promise<{ ok: boolean; error?: string; delta?: number }> {
  const actor = await requireRole(["admin", "delivery"]);
  if (!actor) return { ok: false, error: "Not authorized." };

  const admin = createAdminClient();
  const { data: order } = await admin
    .from("orders")
    .select(
      "id, order_number, order_type, delivery_person_id, otp_code, status, is_manual, payment_method, total_amount, user_id, customer_name, customer_phone, customer_room"
    )
    .eq("id", orderId)
    .single();
  if (!order) return { ok: false, error: "Order not found." };

  if (order.order_type !== "delivery") return { ok: false, error: "Not a delivery order." };
  if (order.delivery_person_id !== actor.id) {
    return { ok: false, error: "Only the assigned delivery partner can complete this order." };
  }
  if (order.status === "delivered" || order.status === "cancelled") {
    return { ok: false, error: "This order is already closed." };
  }
  // Only cash changes hands at the door. UPI and wallet-paid orders are settled
  // to the exact amount already, so there is no change to round.
  if ((order.payment_method ?? "").toLowerCase() !== "cash") {
    return { ok: false, error: "Only cash orders can settle change as credit." };
  }

  if (!order.is_manual && order.otp_code) {
    if (!otp_code || otp_code.trim().length !== 4) {
      return { ok: false, error: "Enter the 4-digit order OTP." };
    }
    if (order.otp_code !== otp_code.trim()) {
      return { ok: false, error: "Incorrect OTP. Please try again." };
    }
  }

  const total = Number(order.total_amount);
  const received = Number(cash_received);
  if (!Number.isFinite(received) || received < 0) {
    return { ok: false, error: "Enter the cash received." };
  }
  const delta = Math.round((received - total) * 100) / 100;
  if (Math.abs(delta) > DOOR_CHANGE_MAX) {
    return {
      ok: false,
      error: `The difference can't be more than ₹${DOOR_CHANGE_MAX}. Collect the exact amount or use the shop QR.`,
    };
  }

  const moves = Math.abs(delta) >= 0.005;
  const owner = moves ? await resolveOrderWalletOwner(order) : null;
  if (moves && !owner) return { ok: false, error: "No account to hold the difference." };

  const result = await updateOrderStatus(orderId, "delivered");
  if (!result.ok) return result;

  await admin
    .from("orders")
    .update({
      cash_collected: received,
      amount_paid: total,
      payment_status: "paid",
      updated_at: new Date().toISOString(),
    })
    .eq("id", orderId);

  if (moves && owner) {
    const res = await adjustWallet({
      owner,
      amount: delta,
      // Overpaid change kept as credit is exactly the existing "change" case; a
      // shortfall is a tab, which the ledger records as an adjustment.
      type: delta > 0 ? "change" : "adjustment",
      method: "cash",
      actorId: actor.id,
      orderId,
      note:
        delta > 0
          ? `No change on order ${order.order_number} — kept as credit`
          : `Short cash on order ${order.order_number} — owed to the shop`,
      // A shortfall is allowed to push the wallet negative (customer owes).
      allowNegative: true,
    });
    if (!res.ok) {
      // The handover already happened and the order is delivered — don't undo
      // that, but make it loud so an admin can apply the wallet move by hand.
      return {
        ok: false,
        error: `Delivered, but the wallet update failed (${res.error}). Ask an admin to adjust it manually.`,
      };
    }
  }

  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/delivery");
  revalidatePath("/delivery");
  return { ok: true, delta };
}

export async function claimDeliveryOrderAction(orderId: string) {
  const actor = await requireRole(["delivery", "admin"]);
  if (!actor) return { ok: false, error: "Not authorized." };

  const admin = createAdminClient();
  const { data: order, error } = await admin
    .from("orders")
    .select("order_type, status, delivery_person_id, delivery_fee")
    .eq("id", orderId)
    .single();

  if (error || !order) return { ok: false, error: error?.message ?? "Order not found." };
  if (order.order_type !== "delivery") return { ok: false, error: "Only delivery orders can be claimed." };
  if (order.delivery_person_id) return { ok: false, error: "Order already claimed." };
  if (order.status === "delivered" || order.status === "cancelled") {
    return { ok: false, error: "This order can no longer be claimed." };
  }

  // Whoever delivers the order — delivery partner OR an admin who claimed it —
  // always earns the delivery-person share from settings. The split set at
  // order creation (person 8 / shop 2) is kept regardless of payment method
  // (cash collected at the door, or UPI paid to the shop QR).

  // Take the order first. The `delivery_person_id IS NULL` guard makes this
  // atomic: a second partner racing for the same order matches zero rows.
  const { data: claimed, error: updErr } = await admin
    .from("orders")
    .update({ delivery_person_id: actor.id, updated_at: new Date().toISOString() })
    .eq("id", orderId)
    .is("delivery_person_id", null)
    .select("id");

  if (updErr) return { ok: false, error: updErr.message };
  if (!claimed?.length) return { ok: false, error: "Order already claimed." };

  // Claiming a pending order also confirms it — and confirming is what takes the
  // items off the shelf. This must go through updateOrderStatus: setting
  // `status` on the row here (as this used to) skipped the pending → confirmed
  // stock deduction entirely, so delivered orders never reduced stock.
  // Payment is NOT auto-marked: a delivery is paid at the door, not on claim.
  if (order.status === "pending") {
    const res = await updateOrderStatus(orderId, "confirmed", null, { markPaid: false });
    if (!res.ok) return res;
  }

  revalidatePath("/admin/orders");
  revalidatePath("/delivery");
  return { ok: true };
}

/**
 * The partner can't take the order after all (bike trouble, off shift, wrong end
 * of campus). Hands it straight back to the pool — the order itself is untouched
 * apart from losing its partner, so anyone else can claim it seconds later. This
 * is deliberately NOT a cancellation: the customer keeps their order, and only
 * the admins are told, so nobody is alarmed by a handover the shop can absorb.
 *
 * A partner who'd already picked the goods up is stepped back to "confirmed" —
 * "out for delivery" with no one carrying it is a lie to the customer. Stock
 * stays deducted (both statuses deduct) and payment is untouched: nothing was
 * collected, so `markPaid` must stay off.
 */
export async function releaseDeliveryOrderAction(orderId: string, reason?: string) {
  const actor = await requireRole(["delivery", "admin"]);
  if (!actor) return { ok: false, error: "Not authorized." };

  const admin = createAdminClient();
  const { data: order, error } = await admin
    .from("orders")
    .select("id, order_number, status, delivery_person_id, customer_name, total_amount")
    .eq("id", orderId)
    .single();

  if (error || !order) return { ok: false, error: error?.message ?? "Order not found." };
  if (order.status === "delivered" || order.status === "cancelled") {
    return { ok: false, error: "This order is already closed." };
  }
  if (!order.delivery_person_id) return { ok: false, error: "This order isn't claimed." };
  // An admin can pull any order back; a partner only the one they're carrying.
  if (actor.role !== "admin" && order.delivery_person_id !== actor.id) {
    return { ok: false, error: "Only the assigned delivery partner can drop this order." };
  }

  // Guarded on the current holder so two taps (or an admin reassigning at the
  // same moment) can't strip a partner who has since taken it over.
  const { data: released, error: updErr } = await admin
    .from("orders")
    .update({ delivery_person_id: null, updated_at: new Date().toISOString() })
    .eq("id", orderId)
    .eq("delivery_person_id", order.delivery_person_id)
    .select("id");

  if (updErr) return { ok: false, error: updErr.message };
  if (!released?.length) return { ok: false, error: "This order has already moved on." };

  if (order.status === "out_for_delivery") {
    await updateOrderStatus(orderId, "confirmed", null, { markPaid: false });
  }

  // Tell the admins who dropped it and why, and put it back in front of the
  // other partners — an unclaimed order that nobody sees just sits there.
  try {
    const { data: people } = await admin
      .from("profiles")
      .select("id, role, full_name")
      .in("role", ["admin", "delivery"]);
    const who = (people ?? []).find((p) => p.id === actor.id)?.full_name?.trim() || "A partner";
    const note = reason?.trim();

    await sendPushToUsers(
      (people ?? []).filter((p) => p.role === "admin").map((p) => p.id),
      {
        title: "Delivery dropped",
        body: `${who} released ${order.order_number}${note ? ` — ${note}` : ""}`,
        url: `/admin/orders/${orderId}`,
        tag: `order-${order.order_number}`,
      }
    );

    await sendPushToUsers(
      (people ?? []).filter((p) => p.role === "delivery" && p.id !== actor.id).map((p) => p.id),
      {
        title: "Delivery available again 🛵",
        body: `${order.customer_name} · ₹${Number(order.total_amount).toFixed(0)} — tap to claim`,
        url: "/delivery",
        tag: `order-${order.order_number}`,
      }
    );
  } catch {
    // Best-effort — the order is already back in the pool.
  }

  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/orders");
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/delivery");
  return { ok: true };
}

/**
 * Last resort for the partner holding the order: nothing on it can be delivered
 * (the shelf is empty, not just short — a short order is fixed with
 * reportOutOfStockAction). Goes through updateOrderStatus so the stock is put
 * back and any wallet credit is refunded, and the reason is stamped on the order
 * with the partner's name so an admin can see who called it and why.
 */
export async function cancelDeliveryOrderAction(orderId: string, reason: string) {
  const actor = await requireRole(["delivery", "admin"]);
  if (!actor) return { ok: false, error: "Not authorized." };

  const trimmed = reason?.trim() ?? "";
  if (trimmed.length < 3) return { ok: false, error: "Enter a reason for the cancellation." };

  const admin = createAdminClient();
  const { data: order, error } = await admin
    .from("orders")
    .select("id, order_number, status, delivery_person_id, user_id, customer_name")
    .eq("id", orderId)
    .single();

  if (error || !order) return { ok: false, error: error?.message ?? "Order not found." };
  if (order.status === "delivered" || order.status === "cancelled") {
    return { ok: false, error: "This order is already closed." };
  }
  if (actor.role !== "admin" && order.delivery_person_id !== actor.id) {
    return { ok: false, error: "Only the assigned delivery partner can cancel this order." };
  }

  const { data: profile } = await admin
    .from("profiles")
    .select("full_name")
    .eq("id", actor.id)
    .single();
  const who = profile?.full_name?.trim() || "Delivery partner";

  const result = await updateOrderStatus(orderId, "cancelled", `${trimmed} — cancelled by ${who}`);
  if (!result.ok) return result;

  try {
    if (order.user_id) {
      await sendPushToUsers([order.user_id], {
        title: "Order cancelled 😔",
        body: `${order.order_number} — ${trimmed}. Anything you paid is back in your wallet.`,
        url: `/orders/${orderId}`,
        tag: `order-${order.order_number}`,
      });
    }
    const { data: admins } = await admin.from("profiles").select("id").eq("role", "admin");
    await sendPushToUsers(
      (admins ?? []).map((p) => p.id),
      {
        title: "Delivery cancelled",
        body: `${who} cancelled ${order.order_number} — ${trimmed}`,
        url: `/admin/orders/${orderId}`,
        tag: `order-${order.order_number}`,
      }
    );
  } catch {
    // Best-effort — the order is already cancelled.
  }

  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/orders");
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/delivery");
  return { ok: true };
}

/**
 * Customer paid the shop's UPI at the door (the delivery person couldn't accept
 * UPI). The order's OTP is the shared proof: a correct OTP — read out by the
 * customer only after they've paid — marks the order PAID (UPI) and delivered in
 * one step. Reserved for whoever is assigned to the delivery.
 */
export async function confirmUpiToShopAction(orderId: string, otp_code: string) {
  const actor = await requireRole(["admin", "delivery"]);
  if (!actor) return { ok: false, error: "Not authorized." };

  const admin = createAdminClient();
  const { data: order } = await admin
    .from("orders")
    .select("order_type, delivery_person_id, otp_code, status, is_manual")
    .eq("id", orderId)
    .single();
  if (!order) return { ok: false, error: "Order not found." };

  if (order.order_type !== "delivery") {
    return { ok: false, error: "Only delivery orders use shop-UPI payment." };
  }
  if (order.delivery_person_id !== actor.id) {
    return { ok: false, error: "Only the assigned delivery partner can confirm this payment." };
  }
  if (order.status === "delivered" || order.status === "cancelled") {
    return { ok: false, error: "This order is already closed." };
  }
  // OTP is the proof. Online orders always carry one; only skip if there is none.
  if (order.otp_code) {
    if (!otp_code || otp_code.trim().length !== 4) {
      return { ok: false, error: "Enter the customer's 4-digit OTP." };
    }
    if (order.otp_code !== otp_code.trim()) {
      return { ok: false, error: "Incorrect OTP. Please try again." };
    }
  }

  // Mark paid via UPI, then complete the delivery (stock handling lives there).
  const { error: payErr } = await admin
    .from("orders")
    .update({ payment_method: "upi", payment_status: "paid", updated_at: new Date().toISOString() })
    .eq("id", orderId);
  if (payErr) return { ok: false, error: payErr.message };

  const result = await updateOrderStatus(orderId, "delivered");
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/delivery");
  return result;
}

/**
 * A delivery partner (or admin) trims an order at pickup because something on it
 * isn't on the shelf. Deliberately NOT a general item editor: quantities may only
 * go DOWN, and prices, product swaps and new lines stay admin-only — a partner
 * standing at the shelf should be able to fix what they can't supply and nothing
 * more. Totals are recomputed, anything already overpaid goes back to the
 * customer's wallet, and the customer is told what changed.
 *
 * Stock is intentionally NOT returned: the units weren't on the shelf, so the
 * count the order already took off is the count that reflects reality. An
 * admin corrects the shelf figure if it turns out otherwise.
 */
export async function reportOutOfStockAction(
  orderId: string,
  lines: { id: string; quantity: number }[]
): Promise<{ ok: boolean; error?: string; removed?: string[]; refunded?: number }> {
  const actor = await requireRole(["admin", "delivery"]);
  if (!actor) return { ok: false, error: "Not authorized." };

  const admin = createAdminClient();
  const { data: order } = await admin
    .from("orders")
    .select(
      "id, order_number, status, delivery_person_id, user_id, customer_name, customer_phone, customer_room, amount_paid, total_amount"
    )
    .eq("id", orderId)
    .single();
  if (!order) return { ok: false, error: "Order not found." };

  if (order.status === "delivered" || order.status === "cancelled") {
    return { ok: false, error: "This order is already closed." };
  }
  // An admin can fix any order; a partner only the one they're carrying.
  if (actor.role !== "admin" && order.delivery_person_id !== actor.id) {
    return { ok: false, error: "Only the assigned delivery partner can change this order." };
  }

  const { data: existing } = await admin
    .from("order_items")
    .select("id, product_name, quantity, unit_price")
    .eq("order_id", orderId);
  const current = (existing ?? []) as {
    id: string;
    product_name: string;
    quantity: number;
    unit_price: number;
  }[];
  if (!current.length) return { ok: false, error: "This order has no items." };

  const wanted = new Map<string, number>();
  for (const line of lines) {
    const item = current.find((c) => c.id === line.id);
    if (!item) return { ok: false, error: "That item isn't on this order." };
    const qty = Math.floor(Number(line.quantity));
    if (!Number.isFinite(qty) || qty < 0) return { ok: false, error: "Invalid quantity." };
    if (qty > item.quantity) return { ok: false, error: "Quantities can only be reduced." };
    wanted.set(line.id, qty);
  }

  // Everything left over keeps the quantity it already had.
  const next = current.map((it) => ({ ...it, next: wanted.get(it.id) ?? it.quantity }));
  if (next.every((it) => it.next === 0)) {
    return { ok: false, error: "Nothing would be left — cancel the order instead." };
  }
  const changed = next.filter((it) => it.next !== it.quantity);
  if (!changed.length) return { ok: true, removed: [] };

  for (const it of next) {
    if (it.next === 0) {
      const { error } = await admin.from("order_items").delete().eq("id", it.id).eq("order_id", orderId);
      if (error) return { ok: false, error: error.message };
    } else if (it.next !== it.quantity) {
      const { error } = await admin
        .from("order_items")
        .update({ quantity: it.next, total_price: it.next * Number(it.unit_price) })
        .eq("id", it.id)
        .eq("order_id", orderId);
      if (error) return { ok: false, error: error.message };
    }
  }

  const { error: recalcErr } = await admin.rpc("recompute_order_totals", { p_order_id: orderId });
  if (recalcErr) return { ok: false, error: recalcErr.message };

  // A shrunken order may now cost less than what's already been collected —
  // typically a wallet-paid order. Hand the difference back as store credit.
  const { data: after } = await admin
    .from("orders")
    .select("total_amount")
    .eq("id", orderId)
    .single();
  const newTotal = Number(after?.total_amount ?? 0);
  const paid = Number(order.amount_paid ?? 0);
  const overpaid = Math.round((paid - newTotal) * 100) / 100;
  let refunded = 0;

  if (overpaid >= 0.005) {
    const owner = await resolveOrderWalletOwner(order);
    if (owner) {
      const res = await adjustWallet({
        owner,
        amount: overpaid,
        type: "refund",
        actorId: actor.id,
        orderId,
        note: "Item unavailable — difference refunded",
      });
      if (res.ok) refunded = overpaid;
    }
    await admin
      .from("orders")
      .update({
        // Collected now matches the smaller total, so the order is square again.
        amount_paid: newTotal,
        payment_status: "paid",
        updated_at: new Date().toISOString(),
      })
      .eq("id", orderId);
  }

  const removed = changed.map((it) =>
    it.next === 0 ? it.product_name : `${it.product_name} ×${it.quantity} → ×${it.next}`
  );

  // Tell the customer before they wonder why their total moved.
  if (order.user_id) {
    await sendPushToUsers([order.user_id], {
      title: "Item unavailable 😔",
      body: `${removed.join(", ")} — your total is now ₹${newTotal.toFixed(0)}${
        refunded > 0 ? `, ₹${refunded.toFixed(0)} back in your wallet` : ""
      }`,
      url: `/orders/${orderId}`,
      tag: `order-${order.order_number}`,
    });
  }

  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/orders");
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/delivery");
  return { ok: true, removed, refunded };
}

/**
 * Admin edits an order's line items: swap a flavour, fix qty/price, ADD a brand
 * new line, or remove one. Existing rows carry an `id` (matched + updated);
 * rows without an `id` are inserted; any existing item the admin dropped from
 * the list is deleted. The order's subtotal/total are recomputed afterwards,
 * and the customer's order page updates live (it subscribes to realtime).
 *
 * Stock moves with the edit: if the order is already holding stock (any
 * non-pending, non-cancelled status) the NET difference per product is applied,
 * so an added line comes off the shelf and a removed one goes back. A pending
 * order isn't holding anything yet, so its lines change freely and the eventual
 * confirm deducts the final quantities.
 */
export async function updateOrderItemsAction(
  orderId: string,
  items: { id?: string | null; product_id?: string | null; product_name: string; quantity: number; unit_price: number }[]
) {
  if (!(await requireRole(["admin"]))) return { ok: false, error: "Not authorized." };
  if (!items.length) return { ok: false, error: "An order must have at least one item." };
  const admin = createAdminClient();

  const { data: order } = await admin.from("orders").select("status").eq("id", orderId).single();
  if (!order) return { ok: false, error: "Order not found." };
  const holdsStock = statusDeductsStock(order.status as OrderStatus);

  // Anything currently on the order but not resubmitted gets removed.
  const { data: existing } = await admin
    .from("order_items")
    .select("id, product_id, quantity")
    .eq("order_id", orderId);
  const currentRows = (existing ?? []) as { id: string; product_id: string | null; quantity: number }[];
  const keepIds = new Set(items.filter((i) => i.id).map((i) => i.id as string));
  const toDelete = currentRows.map((r) => r.id).filter((id) => !keepIds.has(id));

  // Net stock movement per product: every quantity currently held goes back on
  // the shelf, every quantity the edit asks for comes off it. Rows that didn't
  // change cancel out to zero and are skipped. An existing row keeps its
  // product_id (only name/qty/price are editable), so it's read from the DB row.
  const rowProduct = new Map(currentRows.map((r) => [r.id, r.product_id]));
  const deltas = new Map<string, number>();
  const bump = (pid: string | null | undefined, by: number) => {
    if (!pid) return;
    deltas.set(pid, (deltas.get(pid) ?? 0) + by);
  };
  if (holdsStock) {
    for (const r of currentRows) bump(r.product_id, r.quantity);
    for (const it of items) {
      const qty = Math.max(1, Math.floor(it.quantity));
      bump(it.id ? rowProduct.get(it.id) : it.product_id, -qty);
    }
  }

  // Cost snapshot for brand-new lines: read the product's live cost so profit
  // reports stay accurate (matches how createOrder snapshots cost at order time).
  const newProductIds = [...new Set(items.filter((i) => !i.id && i.product_id).map((i) => i.product_id as string))];
  const costMap = new Map<string, number>();
  if (newProductIds.length) {
    const { data: prods } = await admin.from("products").select("id, cost_price").in("id", newProductIds);
    for (const p of prods ?? []) costMap.set(p.id, Number(p.cost_price) || 0);
  }

  for (const it of items) {
    const qty = Math.max(1, Math.floor(it.quantity));
    const unit = Math.max(0, Number(it.unit_price) || 0);
    const name = it.product_name.trim() || "Item";
    if (it.id) {
      const { error } = await admin
        .from("order_items")
        .update({ product_name: name, quantity: qty, unit_price: unit, total_price: qty * unit })
        .eq("id", it.id)
        .eq("order_id", orderId);
      if (error) return { ok: false, error: error.message };
    } else {
      const { error } = await admin.from("order_items").insert({
        order_id: orderId,
        product_id: it.product_id ?? null,
        product_name: name,
        quantity: qty,
        unit_price: unit,
        total_price: qty * unit,
        cost_price: it.product_id ? costMap.get(it.product_id) ?? 0 : 0,
      });
      if (error) return { ok: false, error: error.message };
    }
  }

  if (toDelete.length) {
    const { error } = await admin.from("order_items").delete().in("id", toDelete).eq("order_id", orderId);
    if (error) return { ok: false, error: error.message };
  }

  const { error: recalcErr } = await admin.rpc("recompute_order_totals", { p_order_id: orderId });
  if (recalcErr) return { ok: false, error: recalcErr.message };

  // Items are already written, so a stock failure here is reported but doesn't
  // roll the edit back — the admin is told to correct the shelf figure.
  const stock = await applyStockDeltas(admin, deltas);

  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/products");
  revalidatePath("/orders");
  revalidatePath(`/orders/${orderId}`);
  if (!stock.ok) {
    return { ok: true, warning: `Items saved, but stock did not update: ${stock.error}` };
  }
  return { ok: true };
}

export async function assignDeliveryAction(orderId: string, deliveryPersonId: string | null) {
  const actor = await requireRole(["admin"]);
  if (!actor) return { ok: false, error: "Not authorized." };
  const admin = createAdminClient();
  const { error } = await admin
    .from("orders")
    .update({ delivery_person_id: deliveryPersonId, updated_at: new Date().toISOString() })
    .eq("id", orderId);
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/delivery");
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function setPaymentStatusAction(orderId: string, status: PaymentStatus) {
  const actor = await requireRole(["admin", "delivery"]);
  if (!actor) return { ok: false, error: "Not authorized." };
  const admin = createAdminClient();
  // Keep amount_paid consistent: full when marked paid, zero when reverted to
  // pending. (Partial amounts are set via the manual-order / partial flow.)
  const patch: Record<string, unknown> = { payment_status: status, updated_at: new Date().toISOString() };
  if (status === "paid" || status === "pending") {
    const { data: order } = await admin.from("orders").select("total_amount").eq("id", orderId).single();
    patch.amount_paid = status === "paid" ? Number(order?.total_amount ?? 0) : 0;
  }
  const { error } = await admin.from("orders").update(patch).eq("id", orderId);
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  return error ? { ok: false, error: error.message } : { ok: true };
}

/**
 * Mark many orders at once — the bulk twin of `setPaymentStatusAction`, so a
 * day's worth of cash can be settled in one round trip instead of one per row.
 *
 * `amount_paid` is kept consistent the same way (full when paid, zero when
 * reverted to pending); orders that share a total are updated together, so this
 * costs a handful of queries rather than one per order.
 */
export async function setPaymentStatusBulkAction(orderIds: string[], status: PaymentStatus) {
  const actor = await requireRole(["admin", "delivery"]);
  if (!actor) return { ok: false, error: "Not authorized." };

  const ids = [...new Set(orderIds.filter(Boolean))];
  if (ids.length === 0) return { ok: false, error: "No orders selected." };
  if (ids.length > BULK_PAYMENT_LIMIT)
    return { ok: false, error: `Too many orders at once — select ${BULK_PAYMENT_LIMIT} or fewer.` };

  const admin = createAdminClient();
  const now = new Date().toISOString();

  const done = (count: number) => {
    revalidatePath("/admin/orders");
    revalidatePath("/admin/orders/[id]", "page");
    revalidatePath("/admin/reports");
    return { ok: true as const, count };
  };

  // "partial" implies no particular amount, so it's a plain status write.
  if (status === "partial") {
    const { error } = await admin
      .from("orders")
      .update({ payment_status: status, updated_at: now })
      .in("id", ids);
    return error ? { ok: false, error: error.message } : done(ids.length);
  }

  if (status === "pending") {
    const { error } = await admin
      .from("orders")
      .update({ payment_status: status, amount_paid: 0, updated_at: now })
      .in("id", ids);
    return error ? { ok: false, error: error.message } : done(ids.length);
  }

  // Paid: `amount_paid` differs per order, so group the ids by total and write
  // one update per distinct amount.
  const { data: rows, error: readError } = await admin
    .from("orders")
    .select("id, total_amount")
    .in("id", ids);
  if (readError) return { ok: false, error: readError.message };
  if (!rows?.length) return { ok: false, error: "Orders not found." };

  const byTotal = new Map<number, string[]>();
  for (const row of rows) {
    const total = Number(row.total_amount ?? 0);
    const group = byTotal.get(total);
    if (group) group.push(row.id);
    else byTotal.set(total, [row.id]);
  }

  const results = await Promise.all(
    [...byTotal].map(([total, groupIds]) =>
      admin
        .from("orders")
        .update({ payment_status: "paid", amount_paid: total, updated_at: now })
        .in("id", groupIds)
    )
  );
  const failed = results.find((r) => r.error);
  if (failed?.error) return { ok: false, error: failed.error.message };
  return done(rows.length);
}

/**
 * Record an order's payment as a cash / UPI / wallet mix — the same model the
 * manual-order form uses, so an order can be corrected after the fact with the
 * exact breakdown rather than a single method label.
 *
 * The wallet is the balancing item: whatever the cash and UPI legs don't cover
 * is debited from the customer's store credit, and anything over the total is
 * parked there as change. The `credit` argument is what the admin typed, used
 * to derive the stored method and to check the wallet can cover it — the actual
 * movement is always `(cash + upi) − total`, so the three legs can't disagree
 * with the order's books.
 */
export async function setOrderPaymentAction(
  orderId: string,
  legs: { cash?: number; upi?: number; credit?: number },
  opts?: { keepChange?: boolean }
) {
  const actor = await requireRole(["admin"]);
  if (!actor) return { ok: false, error: "Not authorized." };

  const admin = createAdminClient();
  const { data: order } = await admin
    .from("orders")
    .select("total_amount, payment_method, user_id, customer_name, customer_phone, customer_room, order_number")
    .eq("id", orderId)
    .single();
  if (!order) return { ok: false, error: "Order not found." };

  const total = Number(order.total_amount);
  const cashHanded = Math.max(Number(legs.cash) || 0, 0);
  const upi = Math.max(Number(legs.upi) || 0, 0);
  const typedCredit = Math.max(Number(legs.credit) || 0, 0);
  // "Cash received" is what the customer handed over. Anything above what the
  // cash had to cover went back as change, unless the admin chose to keep it
  // as store credit, so it never turns into credit by accident.
  const cash = opts?.keepChange ? cashHanded : Math.min(cashHanded, Math.max(total - upi, 0));
  const collected = cash + upi;

  const method: PaymentMethod =
    typedCredit > 0 ? "credit" : cash > 0 && upi > 0 ? "split" : upi > 0 ? "upi" : "cash";

  const oldMethod = (order.payment_method ?? "").toLowerCase();
  const owner = await resolveOrderWalletOwner(order);
  const now = new Date().toISOString();

  if (typedCredit > 0 && !owner) {
    return { ok: false, error: "No customer wallet to charge. Add a name or phone to this order first." };
  }

  // Legacy credit charges were written as `order_payment` rows, which the
  // adjustment ledger below doesn't net against — release them first so the
  // order isn't charged twice.
  if (oldMethod === "credit" && owner) await refundOrderCredit(orderId, actor.id);

  if (owner) {
    const gap = collected - total;
    const rec = await reconcileOrderAdjustment({
      owner,
      orderId,
      targetNet: gap,
      actorId: actor.id,
      note: ({ applied }) =>
        settlementNote({
          orderNumber: order.order_number,
          paidBy: paidByLabel({ cash, upi }),
          target: gap,
          applied,
          debit: "paid from store credit",
        }),
    });
    if (!rec.ok) return { ok: false, error: rec.error };
  }

  // With a wallet in play the order is always fully settled — the leftover lives
  // on the customer. Without one, the shortfall stays an order-level partial.
  const settled = !!owner || collected >= total;
  const paid = owner ? total : Math.min(collected, total);
  const status: PaymentStatus = settled ? "paid" : paid > 0 ? "partial" : "pending";

  const { error } = await admin
    .from("orders")
    .update({
      payment_method: method,
      paid_cash: cash,
      paid_upi: upi,
      amount_paid: paid,
      payment_status: status,
      updated_at: now,
    })
    .eq("id", orderId);

  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/customers");
  revalidatePath("/admin/reports");
  if (order.user_id) revalidatePath(`/admin/users/${order.user_id}`);
  return error ? { ok: false, error: error.message } : { ok: true };
}

/**
 * Record how much was actually handed over for an order, and settle the rest
 * against the customer's store credit (two-way): overpaid cash becomes credit,
 * an underpayment becomes a debt the customer owes. The order is then marked
 * settled — the leftover balance lives on the customer, not the order.
 *
 * Falls back to plain partial tracking on the order itself when there's no
 * customer to tie credit to, or when the order is paid by store credit already
 * (that wallet relationship is owned by the credit/refund flow).
 */
export async function setAmountPaidAction(orderId: string, amount: number) {
  const actor = await requireRole(["admin", "delivery"]);
  if (!actor) return { ok: false, error: "Not authorized." };
  const admin = createAdminClient();
  const { data: order } = await admin
    .from("orders")
    .select("total_amount, user_id, customer_name, customer_phone, customer_room, payment_method, order_number")
    .eq("id", orderId)
    .single();
  if (!order) return { ok: false, error: "Order not found." };

  const total = Number(order.total_amount);
  const typed = Math.max(Number(amount) || 0, 0);
  const method = (order.payment_method ?? "").toLowerCase();
  const isCredit = method === "credit";
  const owner = isCredit ? null : await resolveOrderWalletOwner(order);

  // No customer wallet (or a credit order): keep the old order-level partial.
  if (!owner) {
    const paid = Math.min(typed, total);
    const status: PaymentStatus = paid >= total ? "paid" : paid > 0 ? "partial" : "pending";
    const { error } = await admin
      .from("orders")
      .update({ amount_paid: paid, payment_status: status, updated_at: new Date().toISOString() })
      .eq("id", orderId);
    revalidatePath("/admin/orders");
    revalidatePath(`/admin/orders/${orderId}`);
    return error ? { ok: false, error: error.message } : { ok: true };
  }

  // Move the gap vs the total onto the customer's wallet (+ credit / − debt).
  const rec = await reconcileOrderAdjustment({
    owner,
    orderId,
    targetNet: typed - total,
    actorId: actor.id,
    note: ({ applied }) =>
      settlementNote({
        orderNumber: order.order_number,
        paidBy: typed > 0 ? paidByLabel(method === "upi" ? { upi: typed } : method === "cash" ? { cash: typed } : { other: typed }) : null,
        target: typed - total,
        applied,
        debit: "owed by customer",
      }),
  });
  if (!rec.ok) return { ok: false, error: rec.error };

  const { error } = await admin
    .from("orders")
    .update({ amount_paid: total, payment_status: "paid", updated_at: new Date().toISOString() })
    .eq("id", orderId);
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/customers");
  if (order.user_id) revalidatePath(`/admin/users/${order.user_id}`);
  return error ? { ok: false, error: error.message } : { ok: true };
}

/**
 * Change an order's type (pickup ⇄ delivery). Admin only. Recomputes the
 * delivery fee / earnings split and the order total to match the new type.
 */
export async function setOrderTypeAction(orderId: string, orderType: OrderType) {
  if (!(await requireRole(["admin"]))) return { ok: false, error: "Not authorized." };
  if (orderType !== "pickup" && orderType !== "delivery") {
    return { ok: false, error: "Invalid order type." };
  }

  const admin = createAdminClient();
  const { data: order } = await admin
    .from("orders")
    .select("id, subtotal")
    .eq("id", orderId)
    .single();
  if (!order) return { ok: false, error: "Order not found." };

  const settings = settingsToMap((await admin.from("settings").select("key, value")).data);
  const split = deliverySplit({ ...DEFAULT_SETTINGS, ...settings }, orderType, Number(order.subtotal));

  const { error } = await admin
    .from("orders")
    .update({
      order_type: orderType,
      delivery_fee: split.delivery_fee,
      delivery_person_earning: split.delivery_person_earning,
      admin_delivery_earning: split.admin_delivery_earning,
      total_amount: Number(order.subtotal) + split.delivery_fee,
      updated_at: new Date().toISOString(),
    })
    .eq("id", orderId);

  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath(`/orders/${orderId}`);
  return error ? { ok: false, error: error.message } : { ok: true };
}

/**
 * Edit an order's (walk-in) customer details — name, phone, room. Admin only.
 * Updates the denormalised fields stored on the order itself.
 */
export async function updateOrderCustomerAction(
  orderId: string,
  data: { customer_name: string; customer_phone?: string | null; customer_room?: string | null }
) {
  if (!(await requireRole(["admin"]))) return { ok: false, error: "Not authorized." };
  const name = data.customer_name?.trim();
  if (!name) return { ok: false, error: "Customer name is required." };

  const admin = createAdminClient();
  const { error } = await admin
    .from("orders")
    .update({
      customer_name: name,
      customer_phone: data.customer_phone?.trim() || null,
      customer_room: data.customer_room?.trim() || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", orderId);

  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  return error ? { ok: false, error: error.message } : { ok: true };
}

/**
 * Change an order's payment method (admin only). Mirrors the manual-order
 * choices: cash / upi / split / credit (wallet) / bank transfer / other.
 *
 * - split    — records the cash/UPI breakdown (UPI = total − cash), order paid.
 * - credit   — charges the whole order to the customer's store credit (may push
 *              the wallet into debt), order paid. Leaving credit refunds it.
 * - others   — relabel only; the split breakdown is cleared.
 */
export async function setPaymentMethodAction(
  orderId: string,
  method: string,
  opts?: { paidCash?: number }
) {
  const actor = await requireRole(["admin"]);
  if (!actor) return { ok: false, error: "Not authorized." };
  const normalized = method.trim().toLowerCase();
  const ALLOWED = ["cash", "upi", "split", "credit", "bank transfer", "other"];
  if (!ALLOWED.includes(normalized)) return { ok: false, error: "Invalid payment method." };

  const admin = createAdminClient();
  const { data: order } = await admin
    .from("orders")
    .select("total_amount, payment_method, user_id, customer_name, customer_phone, customer_room, order_number")
    .eq("id", orderId)
    .single();
  if (!order) return { ok: false, error: "Order not found." };

  const total = Number(order.total_amount);
  const oldMethod = (order.payment_method ?? "").toLowerCase();
  const now = new Date().toISOString();

  // Pay the whole order from the customer's store credit.
  if (normalized === "credit") {
    const owner = await resolveOrderWalletOwner(order);
    if (!owner) {
      return { ok: false, error: "No customer wallet to charge. Add a name or phone to this order first." };
    }
    // Reset any earlier credit charge so we debit exactly the total once.
    await reconcileOrderAdjustment({ owner, orderId, targetNet: 0, actorId: actor.id });
    await refundOrderCredit(orderId, actor.id);
    if (total > 0) {
      const debit = await reconcileOrderAdjustment({
        owner,
        orderId,
        targetNet: -total,
        actorId: actor.id,
        note: `Order ${order.order_number} paid by store credit`,
      });
      if (!debit.ok) return { ok: false, error: debit.error };
    }
    const { error } = await admin
      .from("orders")
      .update({
        payment_method: "credit",
        paid_cash: 0,
        paid_upi: 0,
        amount_paid: total,
        payment_status: "paid",
        updated_at: now,
      })
      .eq("id", orderId);
    revalidatePath("/admin/orders");
    revalidatePath(`/admin/orders/${orderId}`);
    revalidatePath("/admin/customers");
    revalidatePath("/admin/reports");
    if (order.user_id) revalidatePath(`/admin/users/${order.user_id}`);
    return error ? { ok: false, error: error.message } : { ok: true };
  }

  // Switching away from credit returns whatever it charged back to the wallet.
  if (oldMethod === "credit") {
    const owner = await resolveOrderWalletOwner(order);
    if (owner) await reconcileOrderAdjustment({ owner, orderId, targetNet: 0, actorId: actor.id });
    await refundOrderCredit(orderId, actor.id);
  }

  const patch: Record<string, unknown> = {
    payment_method: normalized,
    paid_cash: 0,
    paid_upi: 0,
    updated_at: now,
  };
  if (normalized === "split") {
    const cash = Math.min(Math.max(Number(opts?.paidCash) || 0, 0), total);
    patch.paid_cash = cash;
    patch.paid_upi = Math.max(total - cash, 0);
    patch.amount_paid = total;
    patch.payment_status = "paid";
  } else if (oldMethod === "credit") {
    // We just released the wallet charge — record the order as paid by the new
    // method so it isn't left looking unpaid.
    patch.amount_paid = total;
    patch.payment_status = "paid";
  }

  const { error } = await admin.from("orders").update(patch).eq("id", orderId);
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/customers");
  revalidatePath("/admin/reports");
  if (order.user_id) revalidatePath(`/admin/users/${order.user_id}`);
  return error ? { ok: false, error: error.message } : { ok: true };
}

/**
 * Permanently delete an order (and its items, via ON DELETE CASCADE). If the
 * order had deducted stock (any non-pending, non-cancelled status), the stock is
 * restored first so inventory stays correct. Admin only — irreversible.
 */
export async function deleteOrderAction(orderId: string) {
  const actor = await requireRole(["admin"]);
  if (!actor) return { ok: false, error: "Not authorized." };
  const admin = createAdminClient();

  const { data: order, error } = await admin
    .from("orders")
    .select("id, status, order_items(product_id, quantity)")
    .eq("id", orderId)
    .single();
  if (error || !order) return { ok: false, error: error?.message ?? "Order not found." };

  // Put stock back if this order was holding it.
  if (statusDeductsStock(order.status as OrderStatus)) {
    const items = (order.order_items ?? []) as { product_id: string | null; quantity: number }[];
    await adjustStockForItems(admin, items, 1);
  }

  // Refund any store credit charged to this order BEFORE deleting it (the
  // ledger's order_id link is cleared on delete, so we must reverse it first).
  await refundOrderCredit(orderId, actor.id);

  const { error: delErr } = await admin.from("orders").delete().eq("id", orderId);
  if (delErr) return { ok: false, error: delErr.message };

  revalidatePath("/admin/orders");
  revalidatePath("/admin");
  return { ok: true };
}

/** How long after an identical walk-in order a repeat is treated as suspect. */
const DUPLICATE_WINDOW_MINUTES = 5;

/** Same products, same quantities — order-independent. */
function itemSignature(items: { product_id: string; quantity: number }[]): string {
  return items
    .map((i) => `${i.product_id}:${i.quantity}`)
    .sort()
    .join("|");
}

/**
 * A walk-in order for the same customer with the same basket, minutes old.
 *
 * Creating a manual order takes a couple of seconds of server work, and for
 * most of that the screen looks unchanged — so a sale that seems not to have
 * registered gets entered a second time, and the shop loses the stock twice.
 * Six such pairs sat in the first 1,225 orders. This makes the second attempt
 * ask instead of silently booking, without ever blocking a genuine repeat sale.
 */
async function findRecentDuplicate(
  admin: ReturnType<typeof createAdminClient>,
  input: { customer_name: string; items: { product_id: string; quantity: number }[] }
): Promise<{ order_number: string; created_at: string } | null> {
  const name = input.customer_name?.trim().toLowerCase();
  if (!name || !input.items?.length) return null;

  const since = new Date(Date.now() - DUPLICATE_WINDOW_MINUTES * 60_000).toISOString();
  const { data } = await admin
    .from("orders")
    .select("order_number, created_at, customer_name, order_items(product_id, quantity)")
    .eq("is_manual", true)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(50);

  const want = itemSignature(input.items);
  const rows =
    (data as
      | {
          order_number: string;
          created_at: string;
          customer_name: string | null;
          order_items: { product_id: string; quantity: number }[];
        }[]
      | null) ?? [];

  for (const o of rows) {
    if ((o.customer_name ?? "").trim().toLowerCase() !== name) continue;
    if (itemSignature(o.order_items ?? []) === want)
      return { order_number: o.order_number, created_at: o.created_at };
  }
  return null;
}

export async function createManualOrderAction(
  input: Omit<CreateOrderInput, "confirm" | "is_manual"> & {
    payment_pending?: boolean;
    /** When payment is pending, how much the customer paid up front (0 = none). */
    amount_paid?: number;
    /** Cash overpaid with no change available — credited to the customer's wallet. */
    overpay_to_wallet?: number;
    /** Set once the admin has confirmed a flagged repeat really is a second sale. */
    allow_duplicate?: boolean;
  }
): Promise<CreateOrderResult & { duplicate?: { order_number: string; created_at: string } }> {
  const actor = await requireRole(["admin"]);
  if (!actor) return { ok: false, error: "Not authorized." };

  const { payment_pending, amount_paid, overpay_to_wallet, allow_duplicate, ...orderInput } = input;

  if (!allow_duplicate) {
    const dup = await findRecentDuplicate(createAdminClient(), {
      customer_name: input.customer_name,
      items: input.items ?? [],
    });
    if (dup)
      return {
        ok: false,
        error: `${dup.order_number} already has this exact basket for ${input.customer_name.trim()}.`,
        duplicate: dup,
      };
  }

  // Walk-in orders are handed over on the spot: create confirmed + paid, then
  // mark completed so it lands fully done (no OTP — manual orders skip it).
  const res = await createOrder({ ...orderInput, is_manual: true, confirm: true });
  if (!res.ok || !res.order) return res;

  await updateOrderStatus(res.order.id, "delivered");

  const total = Number(res.order.total_amount);
  const admin = createAdminClient();

  // Remember the walk-in customer (best-effort) and get their id so we can move
  // wallet credit. Matched by name (case-insensitive): a new name is added, an
  // existing one is merged — filling in a phone/room we didn't have before.
  // An order billed to an app user already has a wallet (their profile's), so
  // skip the directory entirely rather than shadowing them with a walk-in row.
  const customerId = orderInput.user_id
    ? null
    : await upsertCustomerByName(input.customer_name, input.customer_phone, input.customer_room);
  const walletOwner: WalletOwner | null = orderInput.user_id
    ? { profileId: orderInput.user_id }
    : customerId
      ? { customerId }
      : null;

  if (orderInput.payment_method === "credit") {
    // Wallet covered its share (debited by createOrder). The cash/UPI shortfall is
    // collected at the counter — but maybe not in full, so honor the amount the
    // form says was actually paid (defaults to the whole total when unspecified).
    // The wallet portion is always collected, so never record less than that.
    // On a pay-later order the wallet paid only `credit_amount`, not the rest.
    const walletPaid = Math.min(
      Math.max(total - Number(res.order.paid_cash ?? 0) - Number(res.order.paid_upi ?? 0), 0),
      orderInput.credit_amount != null ? Math.max(Number(orderInput.credit_amount) || 0, 0) : Infinity
    );
    const paid = Math.min(Math.max(amount_paid != null ? Number(amount_paid) : total, walletPaid), total);
    const status: PaymentStatus = paid >= total ? "paid" : paid > 0 ? "partial" : "pending";
    await admin
      .from("orders")
      .update({ payment_status: status, amount_paid: paid, updated_at: new Date().toISOString() })
      .eq("id", res.order.id);
  } else if (payment_pending) {
    // The goods are handed over but payment isn't fully collected. Record how
    // much was paid now (could be 0, or a partial amount) so the balance is clear.
    const paid = Math.min(Math.max(Number(amount_paid) || 0, 0), total);
    const status = paid >= total ? "paid" : paid > 0 ? "partial" : "pending";
    await admin
      .from("orders")
      .update({ payment_status: status, amount_paid: paid, updated_at: new Date().toISOString() })
      .eq("id", res.order.id);
  } else {
    // Fully paid on the spot — record the whole total as collected.
    await admin
      .from("orders")
      .update({ amount_paid: total, updated_at: new Date().toISOString() })
      .eq("id", res.order.id);
  }

  // Cash overpaid and no change to return → park the difference as store credit
  // in the customer's wallet (the original "give credit instead of change" case).
  const overpay = Math.max(Number(overpay_to_wallet) || 0, 0);
  if (overpay > 0 && walletOwner) {
    await adjustWallet({
      owner: walletOwner,
      amount: overpay,
      type: "change",
      method: "cash",
      actorId: actor.id,
      note: `Change from order ${res.order.order_number} kept as credit`,
    });
  }

  revalidatePath("/admin/orders/new");
  revalidatePath("/admin/orders");
  revalidatePath("/admin/customers");
  return { ...res, order: { ...res.order, status: "delivered" as OrderStatus } };
}

/**
 * The wallet that an order's balance belongs to: the signed-in customer's
 * profile when the order has a `user_id`, otherwise the walk-in customer matched
 * (or created) by name. Returns null when there's nothing to tie credit to.
 */
async function resolveOrderWalletOwner(order: {
  user_id?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  customer_room?: string | null;
}): Promise<WalletOwner | null> {
  if (order.user_id) return { profileId: order.user_id };
  const customerId = await upsertCustomerByName(
    order.customer_name ?? "",
    order.customer_phone,
    order.customer_room
  );
  return customerId ? { customerId } : null;
}

/**
 * Save/merge a walk-in customer into the `customers` directory. Phone is
 * optional (the table requires NOT NULL, so we store an empty string when none
 * is given). Never throws — a failure here must not fail the completed order.
 */
async function upsertCustomerByName(
  name: string,
  phone?: string | null,
  room?: string | null
): Promise<string | null> {
  const trimmed = name?.trim();
  if (!trimmed) return null;
  const admin = createAdminClient();
  try {
    // ilike with no wildcards is an exact, case-insensitive match.
    const { data: matches } = await admin
      .from("customers")
      .select("id, phone, room_number")
      .ilike("name", trimmed)
      .limit(1);
    const existing = matches?.[0];

    if (existing) {
      const patch: Record<string, unknown> = {};
      if (phone?.trim() && !existing.phone?.trim()) patch.phone = phone.trim();
      if (room?.trim() && room.trim() !== (existing.room_number ?? "")) patch.room_number = room.trim();
      if (Object.keys(patch).length) {
        patch.updated_at = new Date().toISOString();
        await admin.from("customers").update(patch).eq("id", existing.id);
      }
      return existing.id;
    }
    const { data: inserted } = await admin
      .from("customers")
      .insert({
        name: trimmed,
        phone: phone?.trim() || "",
        room_number: room?.trim() || null,
      })
      .select("id")
      .single();
    return inserted?.id ?? null;
  } catch {
    // Directory bookkeeping only — swallow errors so the order still succeeds.
    return null;
  }
}
