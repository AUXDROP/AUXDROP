import { getSupabasePublicConfig } from "./env";

/**
 * Which backend serves auth, publishing, and reads.
 *
 * - "supabase": NEXT_PUBLIC_SUPABASE_URL + publishable key are set.
 * - "local":    no Supabase keys, and either not a production build or
 *               AUXDROP_LOCAL_DEMO=1 (used by the Playwright suite). Accounts,
 *               projects, and uploads live in server memory and vanish on
 *               restart. Seed projects are always shown alongside.
 * - "none":     production build without Supabase keys (e.g. a Vercel deploy
 *               before Supabase is connected). Explore shows seed data; sign-in
 *               and publishing explain that accounts are not connected yet.
 */
export type BackendMode = "supabase" | "local" | "none";

export function getBackendMode(env: NodeJS.ProcessEnv = process.env): BackendMode {
  const configured =
    !!env.NEXT_PUBLIC_SUPABASE_URL &&
    !!(env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  if (configured) return "supabase";
  if (env.AUXDROP_LOCAL_DEMO === "1" || env.NODE_ENV !== "production") return "local";
  return "none";
}

/** Server-only secret key (new sb_secret_ name or legacy service_role). */
export function hasSupabaseSecretKey(env: NodeJS.ProcessEnv = process.env): boolean {
  return !!(env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY);
}

export { getSupabasePublicConfig };
