import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/paginate";
import { SuppliersManager } from "@/components/admin/SuppliersManager";
import type { Supplier } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function SuppliersPage() {
  const supabase = await createClient();
  const [{ data }, purchases] = await Promise.all([
    supabase.from("suppliers").select("*").order("name"),
    fetchAllRows<{ supplier: string | null }>((from, to) => supabase.from("purchases").select("supplier").order("id").range(from, to)),
  ]);
  const suppliers = (data as Supplier[]) ?? [];
  const byName = new Map(suppliers.map((s) => [s.name.trim().toLowerCase(), s.id]));
  const usage: Record<string, number> = {};
  for (const p of purchases) {
    const id = byName.get((p.supplier ?? "").trim().toLowerCase());
    if (id) usage[id] = (usage[id] ?? 0) + 1;
  }
  return <SuppliersManager suppliers={suppliers} usage={usage} />;
}
