/**
 * Public Supabase config. Accepts the current key name
 * (NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, `sb_publishable_...`) and the legacy
 * anon key name so either dashboard key works.
 *
 * Returns null when Supabase is not configured; the app then serves local seed
 * data so it runs (and tests pass) without credentials.
 */
export function getSupabasePublicConfig(): { url: string; key: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return { url, key };
}

/**
 * Absolute site origin for auth redirects and metadata. Tolerates a value typed
 * without a scheme ("auxdrop.com") or with a trailing slash, and ignores an
 * unparseable one, so a typo in Vercel env vars can't fail the build.
 */
export function getSiteUrl(env: NodeJS.ProcessEnv = process.env): string {
  const candidates = [
    env.NEXT_PUBLIC_SITE_URL,
    env.VERCEL_ENV === "production" ? env.VERCEL_PROJECT_PRODUCTION_URL : undefined,
    env.VERCEL_URL,
  ];
  for (const raw of candidates) {
    const value = raw?.trim();
    if (!value) continue;
    const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    try {
      return new URL(withScheme).origin;
    } catch {
      console.warn(`[env] Ignoring invalid site URL: ${value}`);
    }
  }
  return "http://localhost:3000";
}
