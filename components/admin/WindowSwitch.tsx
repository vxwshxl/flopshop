"use client";

import { usePathname, useRouter } from "next/navigation";
import { Segmented } from "@/components/admin/DataTable";

/** Season / 90 days / All switch for long lists, kept in the URL as `?window=`. */
export function WindowSwitch({ value, hasSeason }: { value: "season" | "90d" | "all"; hasSeason: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  return (
    <Segmented
      value={value}
      onChange={(v) => router.push(`${pathname}?window=${v}`)}
      options={[
        ...(hasSeason ? [{ value: "season" as const, label: "Season" }] : []),
        { value: "90d", label: "90 days" },
        { value: "all", label: "All" },
      ]}
    />
  );
}
