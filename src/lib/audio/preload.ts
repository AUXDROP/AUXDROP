/**
 * Speculative preloading: when someone hovers or focuses a preview, fetch the
 * first 256 KB of its file so pressing play starts at once. Skipped on
 * data-saver or 2G connections, done at most once per file, and capped per
 * page session so browsing a grid never downloads whole catalogs.
 */
export const PRELOAD_BYTES = 256 * 1024;
export const MAX_PRELOADS = 24;

const done = new Set<string>();

interface NetInfo {
  saveData?: boolean;
  effectiveType?: string;
}

export function shouldPreload(conn: NetInfo | undefined, count: number): boolean {
  if (count >= MAX_PRELOADS) return false;
  if (conn?.saveData) return false;
  if (conn?.effectiveType && /(^|-)2g$/.test(conn.effectiveType)) return false;
  return true;
}

/** Fire-and-forget. Returns true when a request was started. */
export function preloadPreview(url: string | null | undefined, fetcher: typeof fetch = globalThis.fetch): boolean {
  if (!url || typeof window === "undefined" || done.has(url)) return false;
  const conn = (navigator as Navigator & { connection?: NetInfo }).connection;
  if (!shouldPreload(conn, done.size)) return false;
  done.add(url);
  void fetcher(url, {
    headers: { Range: `bytes=0-${PRELOAD_BYTES - 1}` },
    priority: "low",
  } as RequestInit)
    // Read a partial (206) body so it lands in the HTTP cache; never pull a whole file
    // from a server that ignored the Range header.
    .then(async (r) => {
      if (r.status === 206) await r.arrayBuffer();
      else await r.body?.cancel();
    })
    .catch(() => done.delete(url));
  return true;
}

/** Test helper. */
export function resetPreloads() {
  done.clear();
}
