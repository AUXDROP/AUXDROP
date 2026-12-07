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

export function getSiteUrl(): string {
  return (
    process.env.NEXT_PUBLIC_SITE_URL ??
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000")
  );
}
