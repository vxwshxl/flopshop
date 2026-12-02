import { type NextFetchEvent, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { isBot, pageName, trackVisit } from "@/lib/visits";

// Next.js 16 renamed the "middleware" convention to "proxy".
export async function proxy(request: NextRequest, event: NextFetchEvent) {
  // Bots rarely run scripts, so their page views are counted here (browsers
  // count from the page: components/PageTracker). In the background: the
  // response never waits on it.
  // Requests made on the server itself (the deploy's warm-up) aren't visits.
  const local = (request.headers.get("host") ?? "").startsWith("127.0.0.1");
  if (!local && request.method === "GET" && !request.headers.has("rsc") && isBot(request.headers.get("user-agent"))) {
    event.waitUntil(trackVisit(pageName(request.nextUrl.pathname), true));
  }
  return await updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except static assets, image files, and the
     * /auth/* routes. The auth routes (signout, OAuth callback) write session
     * cookies themselves; running the session-refreshing proxy on them re-sets
     * the auth cookie and clobbers sign-out's deletion, so the user never
     * actually gets logged out.
     *
     * Every path that DOES match costs an `auth.getUser()` round-trip plus a
     * profiles lookup, so the PWA/static files below (service worker, manifest,
     * icons, fonts, robots) are excluded too — none of them are access-gated.
     */
    "/((?!_next/static|_next/image|favicon.ico|api/track|api/earnings|sw.js|manifest.json|robots.txt|sitemap.xml|auth/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|woff2?|ttf|txt|xml)$).*)",
  ],
};
