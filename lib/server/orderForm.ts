import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Customer, Product } from "@/lib/types";
import type { ManualOrderUser } from "@/components/admin/ManualOrderForm";

/** What one account still owes on orders: unpaid and part-paid balances. */
export interface Dues {
  amount: number;
  count: number;
}

export interface OrderFormData {
  products: Product[];
  customers: Customer[];
  users: ManualOrderUser[];
  /** Wallet balance per account id (customer or profile). */
  balances: Record<string, number>;
  /** Order dues per account id (customer or profile). */
  dues: Record<string, Dues>;
}

const key = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

type OwingOrder = { user_id: string | null; customer_name: string; total_amount: number; amount_paid: number | null };

/** Group unpaid order balances by account: user id, or the walk-in of the same name. */
export function groupDues(owing: OwingOrder[], customers: Pick<Customer, "id" | "name">[]): Record<string, Dues> {
  const customerByName = new Map<string, string>();
  for (const c of customers) if (!customerByName.has(key(c.name))) customerByName.set(key(c.name), c.id);
  const dues: Record<string, Dues> = {};
  for (const o of owing) {
    const left = Math.max(Number(o.total_amount) - Number(o.amount_paid ?? 0), 0);
    if (left <= 0.004) continue;
    const owner = o.user_id ?? customerByName.get(key(o.customer_name));
    if (!owner) continue;
    const d = dues[owner] ?? { amount: 0, count: 0 };
    d.amount += left;
    d.count += 1;
    dues[owner] = d;
  }
  return dues;
}

/** Unpaid and part-paid orders, for `groupDues`. */
export async function loadOwingOrders(): Promise<OwingOrder[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("orders")
    .select("user_id, customer_name, total_amount, amount_paid")
    .neq("status", "cancelled")
    .in("payment_status", ["pending", "partial"]);
  return (data as OwingOrder[] | null) ?? [];
}

/**
 * Everything the new-order form needs, in one round of parallel queries.
 * Dues tie an unpaid order to an account by its user id, or — for walk-ins,
 * who have no id on the order — by the saved customer of the same name.
 */
export async function loadOrderFormData(): Promise<OrderFormData> {
  const supabase = await createClient();
  const [{ data: products }, { data: customers }, { data: users }, { data: walletRows }, { data: owing }] = await Promise.all([
    supabase.from("products").select("*").eq("is_active", true).order("name"),
    supabase.from("customers").select("*").order("name"),
    supabase
      .from("profiles")
      .select("id, full_name, email, phone, room_number, hostel_block")
      .eq("is_active", true)
      .order("full_name"),
    supabase.from("wallets").select("customer_id, profile_id, balance"),
    supabase
      .from("orders")
      .select("user_id, customer_name, total_amount, amount_paid")
      .neq("status", "cancelled")
      .in("payment_status", ["pending", "partial"]),
  ]);

  const balances: Record<string, number> = {};
  for (const w of (walletRows as { customer_id: string | null; profile_id: string | null; balance: number }[] | null) ?? []) {
    const owner = w.customer_id ?? w.profile_id;
    if (owner) balances[owner] = Number(w.balance);
  }

  const dues = groupDues((owing as OwingOrder[] | null) ?? [], (customers as Customer[] | null) ?? []);

  return {
    products: (products as Product[]) ?? [],
    customers: (customers as Customer[]) ?? [],
    users: (users as ManualOrderUser[]) ?? [],
    balances,
    dues,
  };
}
