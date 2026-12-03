"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { StatusPage } from "@/components/StatusPage";
import { reloadIfStaleBuild } from "@/lib/utils/staleBuild";

export default function Error({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    // Surface the error for logging/observability.
    console.error(error);
    // A tab still on the previous deploy's JavaScript recovers with one reload.
    reloadIfStaleBuild(error);
  }, [error]);

  return (
    <StatusPage
      code="500"
      title="Something went wrong"
      message="An unexpected error occurred on our end. Please try again in a moment."
      icon={<AlertTriangle className="h-10 w-10" strokeWidth={2.2} />}
      action={
        <>
          <button
            onClick={() => retry()}
            className="rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-black transition hover:bg-white/90"
          >
            Try again
          </button>
          <Link
            href="/"
            className="rounded-xl border border-white/15 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-white/5"
          >
            Back to shop
          </Link>
        </>
      }
    />
  );
}
