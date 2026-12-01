import "server-only";
import { getAuthUser, getCurrentProfile } from "@/lib/supabase/queries";

/** The signed-in admin, or null. Shares the per-request cached lookups. */
export async function requireAdmin(): Promise<{ id: string } | null> {
  const [user, profile] = await Promise.all([getAuthUser(), getCurrentProfile()]);
  if (!user || profile?.role !== "admin") return null;
  return { id: user.id };
}

export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };
