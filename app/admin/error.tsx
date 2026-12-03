"use client";

import { useEffect } from "react";
import { AlertTriangle, RefreshCw, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { reloadIfStaleBuild } from "@/lib/utils/staleBuild";

/**
 * Admin-scoped error boundary. Without it, a failed server render inside
 * /admin bubbles to the root boundary and blows away the whole shell (navbar,
 * sidebar, the lot) for what is usually a transient Supabase fetch hiccup or a
 * stale client bundle talking to a newer deployment.
 *
 * `retry()` re-fetches and re-renders the segment — the right fix for a one-off
 * server error (`reset()` would only re-render what already failed). A tab on a
 * stale build reloads itself once; "Reload page" is the manual escape hatch.
 */
export default function AdminError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    console.error("[admin] segment render failed", { digest: error.digest, error });
    reloadIfStaleBuild(error);
  }, [error]);

  return (
    <div className="mx-auto mt-8 max-w-md rounded-panel border border-line bg-surface p-6 text-center">
      <AlertTriangle className="mx-auto size-5 text-warn" />
      <h2 className="mt-3 text-base font-medium text-fg">This page didn&apos;t load</h2>
      <p className="mt-1 text-sm text-fg-2">Something failed while loading this section. Retrying usually fixes it.</p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <Button onClick={() => retry()}>
          <RotateCcw /> Try again
        </Button>
        <Button variant="outline" onClick={() => window.location.reload()}>
          <RefreshCw /> Reload page
        </Button>
      </div>
      {error.digest && <p className="mt-4 font-mono text-[11px] text-fg-3">ref {error.digest}</p>}
    </div>
  );
}
