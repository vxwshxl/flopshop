"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { Select } from "@/components/ui/input";
import { DASHBOARD_RANGES, type DashboardRange } from "@/lib/constants/dashboard";

export { DASHBOARD_RANGES, type DashboardRange };

export function DashboardRangeSelect({
  value,
  hasSeason = false,
  fallback = "all",
}: {
  value: DashboardRange;
  hasSeason?: boolean;
  /** The range used when the URL has none — kept out of the URL. */
  fallback?: DashboardRange;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const pathname = usePathname();

  function onChange(next: string) {
    const sp = new URLSearchParams(params.toString());
    if (next === fallback) sp.delete("range");
    else sp.set("range", next);
    const qs = sp.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} className="w-44">
      {Object.entries(DASHBOARD_RANGES)
        .filter(([key]) => key !== "season" || hasSeason)
        .map(([key, { label }]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
    </Select>
  );
}
