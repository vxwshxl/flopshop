"use client";

import { NameDirectory } from "@/components/admin/NameDirectory";
import { createSupplierAction, deleteSupplierAction, updateSupplierAction } from "@/app/admin/suppliers/actions";
import type { Supplier } from "@/lib/types";

export function SuppliersManager({ suppliers, usage }: { suppliers: Supplier[]; usage?: Record<string, number> }) {
  return (
    <NameDirectory
      title="Suppliers"
      description="Shops and wholesalers you restock from. They appear in the purchase form"
      noun="supplier"
      placeholder="e.g. City Wholesale"
      rows={suppliers}
      usage={usage}
      usageLabel="Purchases"
      create={createSupplierAction}
      update={updateSupplierAction}
      remove={deleteSupplierAction}
    />
  );
}
