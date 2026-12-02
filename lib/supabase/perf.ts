/**
 * Optional timing for server-side Supabase calls. With PERF_LOG=1 in the
 * server env every REST/auth call is logged with its duration and start time,
 * so a slow page can be traced to the call holding it up. Off: plain fetch.
 */
export const perfFetch: typeof fetch | undefined =
  process.env.PERF_LOG === "1"
    ? async (input, init) => {
        const start = performance.now();
        try {
          return await fetch(input, init);
        } finally {
          const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
          const path = url.replace(/^https?:\/\/[^/]+/, "").split("?")[0];
          console.log(`[perf] ${Math.round(performance.now() - start)}ms ${init?.method ?? "GET"} ${path} @${Math.round(start)}`);
        }
      }
    : undefined;
