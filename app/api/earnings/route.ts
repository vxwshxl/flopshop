import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";

/**
 * Earnings feed (contract v1, shared by every project that reports to
 * veeshal.me/api/earnings). GET with `Authorization: Bearer <EARNINGS_TOKEN>`:
 *
 *   { version: 1, project, currency, kind: "recurring" | "one_time",
 *     months: [{ month: "YYYY-MM", earned, gross?, revenue? }],
 *     labels: { earned, gross?, revenue? } }
 *
 * `earned` is what the developer makes (here: their shareholder cut of the
 * profit); `gross` is the figure it is a share of (the shop's net profit);
 * `revenue` is what customers paid for the month's orders.
 */
export const dynamic = "force-dynamic";

function authorized(req: NextRequest) {
  const want = process.env.EARNINGS_TOKEN;
  const got = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!want || !got) return false;
  const a = Buffer.from(got);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { data, error } = await createAdminClient().rpc("earnings_months");
  if (error) return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  const d = data as { share_percent: number | null; months: { month: string; earned: number; gross: number; revenue: number }[] };
  const share = Number(d.share_percent ?? 0);
  return NextResponse.json(
    {
      version: 1,
      project: "flopshop",
      currency: "INR",
      kind: "recurring",
      months: d.months.map((m) => ({ month: m.month, earned: Number(m.earned), gross: Number(m.gross), revenue: Number(m.revenue) })),
      labels: { earned: `My share (${share % 1 ? share : Math.round(share)}%)`, gross: "Shop net profit", revenue: "Shop revenue" },
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
