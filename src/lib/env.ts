/**
 * Public Supabase config. Accepts the current key name
 * (NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, `sb_publishable_...`) and the legacy
 * anon key name so either dashboard key works.
 *
 * Returns null when Supabase is not configured; the app then serves local seed
 * data so it runs (and tests pass) without credentials.
 */
export function getSupabasePublicConfig(
  env: NodeJS.ProcessEnv = process.env,
): { url: string; key: string } | null {
  const url = supabaseUrlFrom(env);
  const key = supabasePublicKeyFrom(env);
  if (!url || !key) return null;
  return { url, key };
}

/*
 * Accepted names. NEXT_PUBLIC_* are canonical; the unprefixed names are what
 * the Vercel ↔ Supabase setup may already hold (SUPABASE_URL,
 * SUPABASE_ANON_KEY, SITE_URL). next.config.ts copies the unprefixed public
 * ones onto NEXT_PUBLIC_* at build time so the browser bundle gets them too.
 * The service-role / secret key is NEVER copied to a NEXT_PUBLIC_ name.
 *
 * Each name is read with a literal `process.env.X` (or `env.X`) so Next can
 * inline NEXT_PUBLIC_ values into client and middleware bundles.
 */
export function supabaseUrlFrom(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return (
    nonEmpty(env === process.env ? process.env.NEXT_PUBLIC_SUPABASE_URL : env.NEXT_PUBLIC_SUPABASE_URL) ??
    nonEmpty(env.SUPABASE_URL)
  );
}

export function supabasePublicKeyFrom(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const inlined = env === process.env;
  return (
    nonEmpty(inlined ? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY : env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) ??
    nonEmpty(inlined ? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY : env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ??
    nonEmpty(env.SUPABASE_PUBLISHABLE_KEY) ??
    nonEmpty(env.SUPABASE_ANON_KEY)
  );
}

/** Server-only secret key: new sb_secret_ name or legacy service_role JWT. */
export function supabaseSecretKeyFrom(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return nonEmpty(env.SUPABASE_SECRET_KEY) ?? nonEmpty(env.SUPABASE_SERVICE_ROLE_KEY);
}

function nonEmpty(v: string | undefined): string | undefined {
  const t = v?.trim();
  return t ? t : undefined;
}

/**
 * Absolute site origin for auth redirects and metadata. Tolerates a value typed
 * without a scheme ("auxdrop.com") or with a trailing slash, and ignores an
 * unparseable one, so a typo in Vercel env vars can't fail the build.
 */
export function getSiteUrl(env: NodeJS.ProcessEnv = process.env): string {
  const candidates = [
    env.NEXT_PUBLIC_SITE_URL,
    env.SITE_URL,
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
