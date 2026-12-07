import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { getSupabasePublicConfig } from "../env";

/**
 * Supabase client for Server Components, Server Actions, and Route Handlers.
 * Acts as the signed-in user (RLS applies). Null when Supabase is not configured.
 */
export async function createSupabaseServerClient() {
  const cfg = getSupabasePublicConfig();
  if (!cfg) return null;
  const cookieStore = await cookies();
  return createServerClient(cfg.url, cfg.key, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component: cookies are read-only there.
          // Session refresh happens in middleware/Route Handlers instead.
        }
      },
    },
  });
}

/**
 * Anonymous, cookie-free client for public reads (Explore). Lets pages stay
 * statically cacheable instead of opting into per-request rendering.
 */
export async function createSupabasePublicClient() {
  const cfg = getSupabasePublicConfig();
  if (!cfg) return null;
  const { createClient } = await import("@supabase/supabase-js");
  return createClient(cfg.url, cfg.key, { auth: { persistSession: false } });
}
