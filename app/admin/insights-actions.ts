"use server";

import { createClient } from "@/lib/supabase/server";
import { requireAdmin, type ActionResult } from "@/lib/server/auth";
import type { SliceDetail, DuesDetail, LowStockRow, CalendarData } from "@/components/admin/dashboard/types";

/**
 * The data behind the dashboard's "click for detail" sheets. Every figure is
 * added up by Postgres; these only pass the answer through.
 */

const UUID = /^[0-9a-f-]{36}$/i;
const validTime = (v: string | null) => (v && !Number.isNaN(Date.parse(v)) ? v : null);

export async function getSliceAction(input: { since: string | null; until: string | null; category?: string | null }): Promise<ActionResult<{ data: SliceDetail }>> {
  if (!(await requireAdmin())) return { ok: false, error: "Not authorized" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_insights", {
    p_since: validTime(input.since),
    p_until: validTime(input.until),
    p_category: input.category && UUID.test(input.category) ? input.category : null,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, data: data as SliceDetail };
}

export async function getDuesAction(): Promise<ActionResult<{ data: DuesDetail }>> {
  if (!(await requireAdmin())) return { ok: false, error: "Not authorized" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_dues_detail");
  if (error) return { ok: false, error: error.message };
  return { ok: true, data: data as DuesDetail };
}

export async function getLowStockAction(): Promise<ActionResult<{ data: LowStockRow[] }>> {
  if (!(await requireAdmin())) return { ok: false, error: "Not authorized" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_low_stock");
  if (error) return { ok: false, error: error.message };
  return { ok: true, data: (data as LowStockRow[]) ?? [] };
}

/** Every day since the first order, for the calendar's "All" view. */
export async function getAllDaysAction(): Promise<ActionResult<{ data: CalendarData }>> {
  if (!(await requireAdmin())) return { ok: false, error: "Not authorized" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_daily", { p_from: null, p_to: null });
  if (error) return { ok: false, error: error.message };
  return { ok: true, data: data as CalendarData };
}
