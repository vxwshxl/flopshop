"use client";

import { useEffect } from "react";
import { AlertTriangle, RefreshCw, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Admin-scoped error boundary. Without it, a failed server render inside
 * /admin bubbles to the root boundary and blows away the whole shell (navbar,
 * sidebar, the lot) for what is usually a transient Supabase fetch hiccup or a
 * stale client bundle talking to a newer deployment.
 *
 * `reset()` re-runs the segment with the bundle already loaded — the right fix
 * for a one-off server error. A full reload is the escape hatch for the stale
 * deployment case, where retrying in place keeps hitting the same wall.
 */
export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[admin] segment render failed", { digest: error.digest, error });
  }, [error]);

  return (
    <div className="mx-auto mt-8 max-w-md rounded-panel border border-line bg-surface p-6 text-center">
      <AlertTriangle className="mx-auto size-5 text-warn" />
      <h2 className="mt-3 text-base font-medium text-fg">This page didn&apos;t load</h2>
      <p className="mt-1 text-sm text-fg-2">Something failed while loading this section. Retrying usually fixes it.</p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <Button onClick={reset}>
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
