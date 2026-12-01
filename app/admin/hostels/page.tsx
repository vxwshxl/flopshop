import { createClient } from "@/lib/supabase/server";
import { HostelsManager } from "@/components/admin/HostelsManager";
import type { Hostel } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HostelsPage() {
  const supabase = await createClient();
  const [{ data }, { data: profiles }, { data: customers }] = await Promise.all([
    supabase.from("hostels").select("*").order("name"),
    supabase.from("profiles").select("hostel_block"),
    supabase.from("customers").select("hostel_block"),
  ]);
  const hostels = (data as Hostel[]) ?? [];
  const byName = new Map(hostels.map((h) => [h.name.trim().toLowerCase(), h.id]));
  const usage: Record<string, number> = {};
  for (const r of [...((profiles as { hostel_block: string | null }[]) ?? []), ...((customers as { hostel_block: string | null }[]) ?? [])]) {
    const id = byName.get((r.hostel_block ?? "").trim().toLowerCase());
    if (id) usage[id] = (usage[id] ?? 0) + 1;
  }
  return <HostelsManager hostels={hostels} usage={usage} />;
}
