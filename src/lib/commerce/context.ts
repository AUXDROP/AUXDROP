import "server-only";
import { getBackendMode, hasSupabaseSecretKey } from "../backend";
import { getCurrentUser } from "../auth/session";
import { createSupabaseServerClient } from "../supabase/server";
import type { SessionUser } from "../types";
import { createLocalCommerceStore } from "./local-store";
import { createSupabaseCommerceStore } from "./supabase-store";
import type { CommerceStore } from "./service";
import type { PackFileBackend } from "../pack-files/service";
import { createLocalPackFileBackend } from "../pack-files/local-backend";
import { createSupabasePackFileBackend } from "../pack-files/supabase-backend";
import type { CommissionBackend } from "../commissions/service";
import { createLocalCommissionBackend } from "../commissions/local-backend";
import { createSupabaseCommissionBackend } from "../commissions/supabase-backend";

type Ctx<T> = { ok: true; user: SessionUser; backend: T } | { ok: false; error: string; signedOut?: boolean };

const NOT_CONNECTED = "Accounts aren't connected on this deployment yet.";

/** Server-side commerce data (secret key in Supabase mode); null when it can't run here. */
export function commerceStore(): CommerceStore | null {
  const mode = getBackendMode();
  if (mode === "local") return createLocalCommerceStore();
  if (mode === "supabase" && hasSupabaseSecretKey()) return createSupabaseCommerceStore();
  return null;
}

export async function packFileBackendForCurrentUser(): Promise<Ctx<PackFileBackend>> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in first.", signedOut: true };
  const mode = getBackendMode();
  if (mode === "local") return { ok: true, user, backend: createLocalPackFileBackend(user.id) };
  if (mode === "supabase") {
    if (!hasSupabaseSecretKey()) return { ok: false, error: "File hosting needs SUPABASE_SECRET_KEY on the server." };
    const client = await createSupabaseServerClient();
    if (!client) return { ok: false, error: "Supabase is not configured." };
    return { ok: true, user, backend: createSupabasePackFileBackend(client, user.id) };
  }
  return { ok: false, error: NOT_CONNECTED };
}

export async function commissionBackendForCurrentUser(): Promise<Ctx<CommissionBackend>> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in to hire creators.", signedOut: true };
  const mode = getBackendMode();
  if (mode === "local") return { ok: true, user, backend: createLocalCommissionBackend(user.id) };
  if (mode === "supabase") {
    const client = await createSupabaseServerClient();
    if (!client) return { ok: false, error: "Supabase is not configured." };
    return { ok: true, user, backend: createSupabaseCommissionBackend(client, user.id) };
  }
  return { ok: false, error: NOT_CONNECTED };
}
