import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseSecretKeyFrom, supabaseUrlFrom } from "../env";

/**
 * Service-role client: bypasses RLS. Server-only (the `server-only` import
 * makes any client-component import fail the build). Use for admin
 * moderation, storage cleanup on account deletion, and similar tasks.
 */
export function createSupabaseAdminClient() {
  const url = supabaseUrlFrom();
  const key = supabaseSecretKeyFrom();
  if (!url || !key) {
    throw new Error("SUPABASE_SECRET_KEY (or legacy SUPABASE_SERVICE_ROLE_KEY) is not set.");
  }
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
