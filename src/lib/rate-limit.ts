/**
 * Fixed-window rate limiter.
 *
 * The in-memory store is per server instance, which is fine for local dev and
 * as a first line of defense on Vercel. The authoritative limits for writes
 * live in Postgres (enforce_hourly_limit triggers in the migration), so a
 * cold start or a second instance cannot be used to bypass them.
 */

export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

export const RATE_LIMITS = {
  upload: { limit: 10, windowMs: 60 * 60 * 1000 },
  submission: { limit: 10, windowMs: 60 * 60 * 1000 },
  report: { limit: 20, windowMs: 60 * 60 * 1000 },
  auth: { limit: 10, windowMs: 10 * 60 * 1000 },
  pack: { limit: 10, windowMs: 60 * 60 * 1000 },
  inquiry: { limit: 10, windowMs: 24 * 60 * 60 * 1000 },
  // AUXDROP Studio members (src/lib/studio/plan.ts; the DB triggers repeat these).
  inquiryStudio: { limit: 30, windowMs: 24 * 60 * 60 * 1000 },
  commissionStudio: { limit: 15, windowMs: 24 * 60 * 60 * 1000 },
  // Stage 5
  packFiles: { limit: 30, windowMs: 60 * 60 * 1000 },
  checkout: { limit: 20, windowMs: 60 * 60 * 1000 },
  download: { limit: 60, windowMs: 60 * 60 * 1000 },
  commission: { limit: 5, windowMs: 24 * 60 * 60 * 1000 },
  commissionMessage: { limit: 60, windowMs: 60 * 60 * 1000 },
  // Creator Pro analytics beacons: per visitor IP, plus one count per IP + metric + subject per 30 min.
  stats: { limit: 300, windowMs: 60 * 60 * 1000 },
  statsDedupe: { limit: 1, windowMs: 30 * 60 * 1000 },
  // Marketing automation: n8n calls (per instance) and public opt-out requests per IP.
  automation: { limit: 600, windowMs: 60 * 60 * 1000 },
  optOut: { limit: 5, windowMs: 60 * 60 * 1000 },
} satisfies Record<string, RateLimitRule>;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

export function createRateLimiter(rule: RateLimitRule, now: () => number = Date.now) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return {
    check(key: string): RateLimitResult {
      const t = now();
      let b = buckets.get(key);
      if (!b || t >= b.resetAt) {
        b = { count: 0, resetAt: t + rule.windowMs };
        buckets.set(key, b);
      }
      if (b.count >= rule.limit) {
        return { allowed: false, remaining: 0, resetAt: b.resetAt };
      }
      b.count += 1;
      return { allowed: true, remaining: rule.limit - b.count, resetAt: b.resetAt };
    },
    reset() {
      buckets.clear();
    },
  };
}

/** Process-wide limiters (per server instance; see note above). */
const KEY = Symbol.for("auxdrop.rateLimiters");
type G = typeof globalThis & { [KEY]?: Record<keyof typeof RATE_LIMITS, ReturnType<typeof createRateLimiter>> };

export function limiter(name: keyof typeof RATE_LIMITS) {
  const g = globalThis as G;
  // A dev server that started before a limiter was added keeps its old set across hot reloads.
  if (g[KEY] && Object.keys(RATE_LIMITS).some((k) => !(k in g[KEY]!))) g[KEY] = undefined;
  g[KEY] ??= Object.fromEntries(
    Object.entries(RATE_LIMITS).map(([k, rule]) => [k, createRateLimiter(rule)]),
  ) as Record<keyof typeof RATE_LIMITS, ReturnType<typeof createRateLimiter>>;
  return g[KEY][name];
}
