"use client";

import { useSettings } from "@/lib/hooks/useSettings";

/** Live "shop is closed" banner — appears/disappears in real time with the shop status. */
export function ShopClosedBanner() {
  const { isOpen } = useSettings();
  if (isOpen) return null;

  return (
    <div className="px-4 py-2 text-center text-sm font-medium bg-danger/10 text-danger">
      The shop is currently closed. You can browse but not place orders.
    </div>
  );
}
