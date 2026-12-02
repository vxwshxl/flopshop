import {
  BarChart3,
  Bike,
  Bot,
  Calculator,
  CalendarDays,
  Clock,
  Coins,
  CreditCard,
  Eye,
  FileText,
  HandCoins,
  IndianRupee,
  Landmark,
  Package,
  PackageX,
  PieChart,
  Receipt,
  Settings2,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Banknote,
  Store,
  Tags,
  TrendingUp,
  Trophy,
  Truck,
  UserRound,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export type Hue = "gold" | "jade" | "sky" | "brick" | "plum" | "teal" | "rose";

/** Hues in the order charts and ranked lists use them. */
export const HUE_CYCLE: Hue[] = ["gold", "sky", "jade", "plum", "teal", "brick", "rose"];

/** The same hues as plain colours, for SVG charts. */
export const HUE_HEX: Record<Hue, string> = {
  gold: "#f5c518",
  jade: "#34c77b",
  sky: "#4aa3ff",
  brick: "#ff7a59",
  plum: "#a78bfa",
  teal: "#2ec4b6",
  rose: "#ff6b9a",
};

/**
 * Picks a figure's or panel's hue and icon from its label, so every page reads
 * the same way without each call site choosing: money in is gold, profit jade,
 * UPI sky, what's owed or running out brick, people plum. First match wins.
 */
const RULES: [RegExp, Hue, LucideIcon][] = [
  [/sales by category|categor/i, "plum", Tags],
  [/best seller/i, "gold", Trophy],
  [/money on hand/i, "gold", Wallet],
  [/how it was paid|payment/i, "sky", CreditCard],
  [/order activity|by day|this week|this month|all time|season/i, "jade", CalendarDays],
  [/shareholder|pay out profit|settlement/i, "plum", PieChart],
  [/collect|owed|owes|unpaid|debt|dues?\b|over 30/i, "brick", HandCoins],
  [/top customer|customer|people|users?\b|visitor|browser|buyers?/i, "plum", Users],
  [/out of stock|running low|low stock|minimum/i, "brick", PackageX],
  [/waiting|pending|approval|request/i, "gold", Clock],
  [/profit|margin/i, "jade", TrendingUp],
  [/revenue|^sales$|^spent|spent in total/i, "gold", IndianRupee],
  [/cost/i, "plum", Receipt],
  [/upi|bank/i, "sky", Smartphone],
  [/cash/i, "jade", Banknote],
  [/wallet|credit|top-up/i, "teal", Wallet],
  [/out for delivery|delivery|partner|online now|deliver/i, "teal", Bike],
  [/latest orders|orders?\b|delivered/i, "sky", ShoppingBag],
  [/page views?|views|impression|pages seen|by page/i, "sky", Eye],
  [/bots?\b/i, "plum", Bot],
  [/stock value|products?|items? sold|items?\b|stock/i, "teal", Package],
  [/purchase|bought/i, "gold", ShoppingCart],
  [/average/i, "plum", Calculator],
  [/withdraw/i, "brick", Landmark],
  [/invoice/i, "sky", FileText],
  [/shop|storefront/i, "gold", Store],
  [/pricing|free delivery/i, "teal", Truck],
  [/setting/i, "teal", Settings2],
  [/details|customer|profile/i, "plum", UserRound],
  [/coins?|amount|total/i, "gold", Coins],
  [/sales|chart|trend/i, "gold", BarChart3],
];

export function visualFor(label: unknown): { hue: Hue; icon: LucideIcon } | null {
  if (typeof label !== "string") return null;
  for (const [re, hue, icon] of RULES) if (re.test(label)) return { hue, icon };
  return null;
}
