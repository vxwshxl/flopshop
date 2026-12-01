"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { createClient } from "@/lib/supabase/client";
import { useSettings } from "@/lib/hooks/useSettings";

/**
 * Compact yellow open/closed switch for the admin header — a one-tap shortcut
 * for the full toggle in Settings. Reads live status from the shared settings
 * provider (so it stays in sync with the badge) and writes back to the same
 * `shop_is_open` setting.
 */
export function ShopStatusHeaderToggle() {
  const router = useRouter();
  const { isOpen } = useSettings();
  const [open, setOpen] = useState(isOpen);
  const [saving, setSaving] = useState(false);
  // The value we just wrote. While set, we ignore the (briefly stale) live
  // `isOpen` so the switch doesn't flicker back before realtime catches up.
  const pendingRef = useRef<boolean | null>(null);

  useEffect(() => {
    if (pendingRef.current !== null) {
      // Only adopt the live value once it agrees with what we wrote.
      if (isOpen === pendingRef.current) pendingRef.current = null;
      else return;
    }
    setOpen(isOpen);
  }, [isOpen]);

  async function toggle() {
    if (saving) return;
    const next = !open;
    setOpen(next);
    pendingRef.current = next;
    setSaving(true);

    const supabase = createClient();
    const { error } = await supabase
      .from("settings")
      .update({ value: next ? "true" : "false", updated_at: new Date().toISOString() })
      .eq("key", "shop_is_open");

    setSaving(false);
    if (error) {
      pendingRef.current = null;
      setOpen(!next);
      toast.error(`Could not update shop status: ${error.message}`);
      return;
    }

    toast.success(`Shop is now ${next ? "open" : "closed"}`);
    router.refresh();
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={saving}
      role="switch"
      aria-checked={open}
      title={open ? "Shop is open. Tap to close" : "Shop is closed. Tap to open"}
      className="focus-ring flex h-9 items-center gap-2 rounded-control border border-line-2 px-2.5 text-[13px] text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-60"
    >
      <span className={`size-2 rounded-full ${open ? "bg-ok" : "bg-danger"}`} aria-hidden />
      <span className="hidden sm:inline">{open ? "Open" : "Closed"}</span>
      <span className={`relative h-4 w-7 rounded-full transition-colors ${open ? "bg-ok/80" : "bg-surface-3"}`}>
        <span
          className={`absolute top-0.5 size-3 rounded-full bg-white transition-transform duration-200 ${open ? "translate-x-3.5" : "translate-x-0.5"}`}
        />
      </span>
    </button>
  );
}
