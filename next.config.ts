import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from "next/constants";

/**
 * One id per build, used as both the build id and the deployment id. With a
 * deploymentId set, a tab still running the previous build's JavaScript does a
 * full reload on its next navigation instead of fetching chunks and server
 * actions that no longer exist after a deploy (the "This page didn't load"
 * screen that "Reload page" fixes).
 *
 * The build stamps the commit into .next/BUILD_ID; `next start` reads it back
 * from there, so the server always reports the id of the build it is actually
 * serving, even after the .next-prev rollback in deploy/deploy.sh.
 */
function buildStamp(phase: string): string | undefined {
  try {
    if (phase === PHASE_PRODUCTION_SERVER) {
      return readFileSync(path.join(process.cwd(), ".next", "BUILD_ID"), "utf8").trim() || undefined;
    }
    if (phase === PHASE_PRODUCTION_BUILD) {
      const sha = execSync("git rev-parse --short=12 HEAD", { cwd: process.cwd(), stdio: ["ignore", "pipe", "ignore"] })
        .toString()
        .trim();
      // The build id ends up in asset paths; Next avoids ids containing "ad" so ad
      // blockers don't eat them. Hex never contains "g", so swap "a" for it.
      return sha ? `b${sha.replace(/a/g, "g")}` : undefined;
    }
  } catch {
    // No git or no build yet: run without skew protection rather than fail.
  }
  return undefined;
}

export default function config(phase: string): NextConfig {
  const stamp = buildStamp(phase);
  return {
    ...(stamp && { deploymentId: stamp, generateBuildId: async () => stamp }),
    experimental: {
      // Tree-shake the barrel-file imports in these packages so a page that pulls
      // in three icons (or one chart) doesn't bundle the whole library.
      optimizePackageImports: ["recharts", "lucide-react", "date-fns"],
      // Keep visited pages in the client router for a short while, so going back
      // to a page you just left is instant. Realtime updates still refresh them.
      staleTimes: { dynamic: 30, static: 300 },
    },
    images: {
      // Render images directly (no /_next/image optimizer). This avoids the
      // 400 "url parameter is not allowed" errors for arbitrary remote hosts
      // (Google avatars, OpenFoodFacts, Supabase Storage) and keeps things simple.
      unoptimized: true,
      remotePatterns: [{ protocol: "https", hostname: "**" }],
    },
  };
}
