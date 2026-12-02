"use server";

import { requireAdmin } from "@/lib/server/auth";
import { loadOrderFormData, type OrderFormData } from "@/lib/server/orderForm";

/** New-order form data, fetched after the Orders page has painted. */
export async function getOrderFormDataAction(): Promise<OrderFormData | null> {
  if (!(await requireAdmin())) return null;
  return loadOrderFormData();
}
