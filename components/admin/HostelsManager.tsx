"use client";

import { NameDirectory } from "@/components/admin/NameDirectory";
import { createHostelAction, deleteHostelAction, updateHostelAction } from "@/app/admin/hostels/actions";
import type { Hostel } from "@/lib/types";

export function HostelsManager({ hostels, usage }: { hostels: Hostel[]; usage?: Record<string, number> }) {
  return (
    <NameDirectory
      title="Hostels"
      description="Blocks customers pick for room delivery"
      noun="hostel"
      placeholder="e.g. Heyansh House"
      rows={hostels}
      usage={usage}
      usageLabel="Residents"
      create={createHostelAction}
      update={updateHostelAction}
      remove={deleteHostelAction}
    />
  );
}
