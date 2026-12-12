import "server-only";
import { getBackendMode, hasSupabaseSecretKey } from "../backend";
import { createSupabaseAdminClient } from "../supabase/admin";
import { createSupabaseServerClient } from "../supabase/server";
import { getAdminContext } from "../moderation/backend-for-user";
import { createLocalMarketingBackend } from "./local-backend";
import { createSupabaseMarketingBackend } from "./supabase-backend";
import type { MarketingBackend } from "./service";
import type { SessionUser } from "../types";

/** Server-side backend for the cron jobs and the public opt-out (secret key; RLS bypassed). */
export function serverMarketingBackend(): MarketingBackend | null {
  const mode = getBackendMode();
  if (mode === "local") return createLocalMarketingBackend();
  if (mode === "supabase" && hasSupabaseSecretKey()) return createSupabaseMarketingBackend(createSupabaseAdminClient());
  return null;
}

/** The signed-in admin's backend (RLS: is_admin()). Null for everyone else. */
export async function adminMarketingBackend(): Promise<{ user: SessionUser; backend: MarketingBackend } | null> {
  const ctx = await getAdminContext();
  if (!ctx) return null;
  const mode = getBackendMode();
  if (mode === "local") return { user: ctx.user, backend: createLocalMarketingBackend() };
  const client = await createSupabaseServerClient();
  if (!client) return null;
  return { user: ctx.user, backend: createSupabaseMarketingBackend(client) };
}
