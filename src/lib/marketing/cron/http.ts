/** fetch with a timeout and one retry on network errors, 429 and 5xx (Vercel Cron itself never retries). */
export type Fetch = typeof fetch;

export async function fetchWithRetry(
  f: Fetch,
  url: string,
  init: RequestInit = {},
  opts: { attempts?: number; timeoutMs?: number; backoffMs?: number } = {},
): Promise<Response> {
  const attempts = opts.attempts ?? 2;
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, (opts.backoffMs ?? 1000) * i));
    try {
      const res = await f(url, { ...init, signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000) });
      if ((res.status === 429 || res.status >= 500) && i < attempts - 1) {
        last = new Error(`HTTP ${res.status}`);
        continue;
      }
      return res;
    } catch (e) {
      last = e;
    }
  }
  throw last instanceof Error ? last : new Error("request failed");
}
