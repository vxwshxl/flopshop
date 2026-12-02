import { createServerClient } from "@supabase/ssr";
import { perfFetch } from "@/lib/supabase/perf";
import { NextResponse, type NextRequest } from "next/server";
import type { Role } from "@/lib/types";

/**
 * Refreshes the Supabase auth session and enforces access rules:
 *  - /admin/*               → admin only
 *  - /delivery/*            → delivery or admin
 *  - /orders/*, /checkout   → any authenticated user
 *  - banned users           → redirected to /banned everywhere
 *  - incomplete profiles    → redirected to /profile until phone/room/hostel set
 */
export async function updateSession(request: NextRequest) {
  // Site-wide maintenance switch (ops env var). Serve a friendly 503 on every
  // route except the maintenance page itself.
  if (process.env.MAINTENANCE_MODE === "1" && request.nextUrl.pathname !== "/maintenance") {
    const url = request.nextUrl.clone();
    url.pathname = "/maintenance";
    return NextResponse.rewrite(url, { status: 503 });
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: perfFetch ? { fetch: perfFetch } : undefined,
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  const needsAdmin = path.startsWith("/admin");
  const needsDelivery = path.startsWith("/delivery");
  const needsAuth =
    path.startsWith("/orders") || path.startsWith("/checkout") || needsAdmin || needsDelivery;

  const redirectTo = (pathname: string, withRedirectParam = false) => {
    const url = request.nextUrl.clone();
    url.pathname = pathname;
    url.search = "";
    if (withRedirectParam) url.searchParams.set("redirect", path);
    return NextResponse.redirect(url);
  };

  if (needsAuth && !user) {
    return redirectTo("/login", true);
  }

  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role, phone, room_number, hostel_block")
      .eq("id", user.id)
      .single();

    const role = (profile?.role ?? "user") as Role;

    // Banned users are walled off to /banned (the sign-out route lives under
    // /auth/* which the proxy matcher excludes, so they can still sign out).
    if (role === "banned") {
      return path === "/banned" ? response : redirectTo("/banned");
    }
    // A non-banned user landing on /banned doesn't belong there.
    if (path === "/banned") return redirectTo("/");

    if (needsAdmin && role !== "admin") return redirectTo("/403");

    // An admin opening the site fresh (typed address, bookmark, home-screen
    // app) lands on the order form. Only a top-level load the user started
    // themselves (Sec-Fetch-Site: none) counts, so the sidebar's link to the
    // store and links from inside the site still show the storefront.
    if (
      role === "admin" &&
      path === "/" &&
      request.method === "GET" &&
      !request.headers.has("rsc") &&
      request.headers.get("sec-fetch-mode") === "navigate" &&
      request.headers.get("sec-fetch-site") === "none"
    ) {
      return redirectTo("/admin/orders/new");
    }
    if (needsDelivery && role !== "delivery" && role !== "admin") return redirectTo("/403");

    // Profile completion gate: the storefront (home, products, checkout, cart,
    // orders) is blocked for ANY signed-in user until phone + room + hostel are
    // filled. Staff dashboards (/admin, /delivery), the profile page itself, the
    // API (so the save can complete) and the banned page stay reachable.
    const profileIncomplete =
      !profile?.phone?.trim() || !profile?.room_number?.trim() || !profile?.hostel_block?.trim();
    const profileSafePath =
      path === "/profile" ||
      path.startsWith("/api") ||
      path.startsWith("/admin") ||
      path.startsWith("/delivery") ||
      path === "/banned";
    if (profileIncomplete && !profileSafePath) {
      return redirectTo("/profile");
    }
  }

  return response;
}
