/**
 * Optional request timing. With PERF_LOG=1 in the server env, every outgoing
 * fetch (Supabase REST/auth calls) is logged with its duration, so a slow page
 * can be traced to the call that holds it up. Off by default: zero cost.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.PERF_LOG !== "1") return;
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const start = performance.now();
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    try {
      return await original(input, init);
    } finally {
      const path = url.replace(/^https?:\/\/[^/]+/, "").split("?")[0];
      console.log(`[perf] ${Math.round(performance.now() - start)}ms ${init?.method ?? "GET"} ${path} @${Math.round(start)}`);
    }
  }) as typeof fetch;
}
