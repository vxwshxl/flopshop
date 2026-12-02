"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

const SEEN = "flopshop-visitor";

/**
 * Counts a page view on every real navigation (/api/track). An effect never
 * runs on a prefetch, so only pages people actually open are counted. A
 * browser's first visit also counts a visitor (remembered in localStorage).
 */
export function PageTracker() {
  const pathname = usePathname();
  useEffect(() => {
    let first = false;
    try {
      first = !localStorage.getItem(SEEN);
      if (first) localStorage.setItem(SEEN, new Date().toISOString());
    } catch {}
    fetch("/api/track", {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: pathname, first }),
    }).catch(() => {});
  }, [pathname]);
  return null;
}
