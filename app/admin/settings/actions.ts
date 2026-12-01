"use server";

import { createClient } from "@/lib/supabase/server";
import { sendPushToUsers } from "@/lib/push/server";

/**
 * Sends a test push notification to the signed-in admin's own enabled devices,
 * so they can confirm notifications are working end-to-end.
 */
export async function sendTestNotificationAction() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, full_name")
    .eq("id", user.id)
    .single();
  if (profile?.role !== "admin") return { ok: false, error: "Not authorized." };

  // No point sending if this user hasn't enabled alerts on any device yet.
  const { count } = await supabase
    .from("push_subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id);
  if (!count) {
    return { ok: false, error: "Enable alerts first using the bell icon in the top bar." };
  }

  const who = profile.full_name?.trim() || user.email || "admin";
  await sendPushToUsers([user.id], {
    title: "Test Notification",
    body: `Triggered by ${who}`,
    url: "/admin/orders",
    tag: "flopshop-test",
  });
  return { ok: true };
}

/**
 * Starts a new season: snapshots every product's stock and sets it to zero,
 * books the counted opening cash and UPI, and makes the books count from now.
 * Runs as the signed-in admin so the database function can check the role.
 */
export async function startSeasonAction(input: { name: string; openingCash: number; openingUpi: number; note?: string }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false as const, error: "Not authenticated." };
  const name = input.name?.trim();
  if (!name) return { ok: false as const, error: "Name the season." };
  const cash = Number(input.openingCash) || 0;
  const upi = Number(input.openingUpi) || 0;
  if (cash < 0 || upi < 0) return { ok: false as const, error: "Opening balances can't be negative." };

  const { data, error } = await supabase.rpc("start_new_season", {
    p_name: name,
    p_opening_cash: cash,
    p_opening_upi: upi,
    p_note: input.note?.trim() || null,
  });
  if (error) return { ok: false as const, error: error.message };
  const { revalidatePath } = await import("next/cache");
  for (const p of ["/admin", "/admin/settings", "/admin/cashbook", "/admin/products", "/admin/orders", "/admin/reports"]) revalidatePath(p);
  return { ok: true as const, id: data as string };
}
