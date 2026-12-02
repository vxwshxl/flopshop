import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Order, OrderItem, Profile } from "@/lib/types";

export type OrderRow = Order & {
  order_items?: OrderItem[];
  delivery_person?: Pick<Profile, "id" | "full_name"> | null;
};

export interface OrdersPage {
  rows: OrderRow[];
  total: number;
  all: number;
  counts: Record<string, number>;
  revenue: number;
  owed: number;
}

export type OrdersParams = Record<string, string | undefined>;

/** One page of orders, filtered and sorted by the database (admin_orders_page). */
export async function loadOrdersPage(sp: OrdersParams, defaults: { per?: number } = {}): Promise<OrdersPage> {
  const supabase = await createClient();
  const per = Math.min(Math.max(Number(sp.per) || defaults.per || 25, 1), 500);
  const page = Math.max(Number(sp.page) || 1, 1);
  const { data, error } = await supabase.rpc("admin_orders_page", {
    p: {
      q: sp.q ?? "",
      status: sp.status ?? "all",
      pay: sp.pay ?? "all",
      from: sp.from ?? sp.day ?? "",
      to: sp.to ?? sp.day ?? "",
      sort: sp.sort === "order" ? "date" : sp.sort ?? "date",
      dir: sp.dir ?? "desc",
      limit: per,
      offset: (page - 1) * per,
      user_id: sp.user ?? "",
    },
  });
  if (error) throw new Error(error.message);
  const r = data as { rows: OrderRow[]; total: number; all: number; counts: Record<string, number>; revenue: number; owed: number };
  return { rows: r.rows ?? [], total: Number(r.total), all: Number(r.all), counts: r.counts ?? {}, revenue: Number(r.revenue), owed: Number(r.owed) };
}
