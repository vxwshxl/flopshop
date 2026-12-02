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
      className={`focus-ring flex items-center gap-1.5 rounded-full border px-2 py-1 sm:gap-2 sm:px-2.5 text-[11px] font-bold tracking-wide transition-colors disabled:opacity-60 ${
        open
          ? "border-green-500/40 bg-green-500/10 text-green-400 hover:bg-green-500/20"
          : "border-red-500/40 bg-red-500/10 text-red-400 hover:bg-red-500/20"
      }`}
    >
      <span>{open ? "OPEN" : "CLOSED"}</span>
      {/* Track 28×16 with 2px padding; the 12px knob travels the 12px left inside it. */}
      <span
        aria-hidden
        className={`flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors ${open ? "bg-green-500" : "bg-red-500"}`}
      >
        <span
          className={`size-3 rounded-full bg-white shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            open ? "translate-x-3" : "translate-x-0"
          }`}
        />
      </span>
    </button>
  );
}
