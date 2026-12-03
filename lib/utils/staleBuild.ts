// Recovery for a tab that is still running JavaScript from before the last
// deploy. Its chunks and server-action ids no longer exist on the server, so
// retrying in place keeps failing; one full reload fetches the new build.
// Used by the error boundaries (browser only).

const STALE_PATTERNS = [
  /ChunkLoadError/i,
  /Loading (CSS )?chunk [\w-]+ failed/i,
  /Failed to fetch dynamically imported module/i,
  /Importing a module script failed/i,
  /error loading dynamically imported module/i,
  /Failed to find Server Action/i,
  /Server Action .* was not found/i,
];

export function isStaleBuildError(error: unknown): boolean {
  if (!error) return false;
  const e = error as { name?: string; message?: string };
  const text = `${e.name ?? ""} ${e.message ?? String(error)}`;
  return STALE_PATTERNS.some((re) => re.test(text));
}

const KEY = "flopshop:stale-reload-at";
const WINDOW_MS = 30_000;

/**
 * Reloads the page once if `error` looks like a stale-build failure. Returns true
 * when a reload was started. Skips if we already reloaded for this within the
 * last 30 s, so a genuinely broken page shows its error instead of looping.
 */
export function reloadIfStaleBuild(error: unknown): boolean {
  if (typeof window === "undefined" || !isStaleBuildError(error)) return false;
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? 0);
    if (Date.now() - last < WINDOW_MS) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    // sessionStorage blocked (private mode etc.): still reload once per page load.
  }
  window.location.reload();
  return true;
}
