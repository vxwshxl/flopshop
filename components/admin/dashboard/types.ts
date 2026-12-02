import type { OrderStatus, OrderType } from "@/lib/types";

export interface MoneyMixData {
  cash: number;
  upi: number;
  wallet: number;
  owed: number;
}

export interface TopProduct {
  id: string | null;
  name: string;
  qty: number;
  revenue: number;
  profit: number;
}

export interface TopCustomer {
  name: string;
  user_id: string | null;
  n: number;
  spent: number;
}

export interface RecentOrder {
  id: string;
  order_number: string;
  customer_name: string;
  order_type: OrderType;
  status: OrderStatus;
  total_amount: number;
  created_at: string;
  payment_status: string;
}

export type OrderTypes = Partial<Record<OrderType, { n: number; revenue: number }>>;

/** One slice in detail (admin_insights). */
export interface SliceDetail {
  revenue: number;
  profit: number;
  orders: number;
  items: number;
  customers: number;
  mix: MoneyMixData | null;
  types: OrderTypes;
  hours: number[];
  products: TopProduct[];
  customers_top: TopCustomer[];
  recent: RecentOrder[];
}

export interface DuesDetail {
  total: number;
  orders: number;
  ages: { week: number; month: number; older: number };
  people: { name: string; user_id: string | null; room: string | null; n: number; owed: number; oldest: string }[];
  wallets: { name: string; debt: number }[];
}

export interface LowStockRow {
  id: string;
  name: string;
  stock: number;
  minimum: number;
  cost: number | null;
  sold_30d: number;
  last_sold: string | null;
}

/** What a click on the dashboard opens. Plain data, so server components can pass it. */
export type Lens =
  | { kind: "slice"; title: string; subtitle?: string; since: string | null; until: string | null; category?: string | null; ordersHref?: string }
  | { kind: "dues" }
  | { kind: "low" };

/** One day in the order calendar (admin_daily). Days without orders are absent. */
export interface CalendarDay {
  t: string;
  n: number;
  rev: number;
  profit: number;
}

export interface CalendarData {
  first: string | null;
  days: CalendarDay[];
}
