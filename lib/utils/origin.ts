/**
 * The public origin of a request. Behind nginx, `request.url` carries the
 * internal address (http://127.0.0.1:3050), so redirects built from it would
 * send people to localhost. nginx forwards the real host and scheme.
 */
export function publicOrigin(request: Request): string {
  const h = request.headers;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (host && !host.startsWith("127.0.0.1") && !host.startsWith("localhost")) {
    const proto = h.get("x-forwarded-proto") ?? "https";
    return `${proto}://${host}`;
  }
  return new URL(request.url).origin;
}
