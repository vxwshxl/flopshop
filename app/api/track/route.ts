import { NextResponse, type NextRequest } from "next/server";
import { isBot, pageName, trackVisit } from "@/lib/visits";

/**
 * POST { path, first }: one page view from a browser (components/PageTracker).
 * Bot user agents are skipped here; the proxy already counted them.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { path?: unknown; first?: unknown };
  const path = typeof body.path === "string" && body.path.startsWith("/") ? body.path : null;
  if (!path) return new NextResponse(null, { status: 400 });
  if (!isBot(req.headers.get("user-agent"))) await trackVisit(pageName(path), false, body.first === true);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
