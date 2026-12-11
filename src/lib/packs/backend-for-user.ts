import "server-only";
import { getBackendMode } from "../backend";
import { getCurrentUser } from "../auth/session";
import { createSupabaseServerClient } from "../supabase/server";
import type { SessionUser } from "../types";
import { createLocalPackBackend } from "./local-backend";
import { createSupabasePackBackend } from "./supabase-backend";
import type { PackBackend } from "./service";

export type PackContext = { ok: true; user: SessionUser; backend: PackBackend } | { ok: false; error: string };

/** Pack backend acting as the signed-in user (no secret key needed: no uploads). */
export async function packBackendForCurrentUser(): Promise<PackContext> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in to list a pack." };
  const mode = getBackendMode();
  if (mode === "local") return { ok: true, user, backend: createLocalPackBackend(user.id) };
  if (mode === "supabase") {
    const client = await createSupabaseServerClient();
    if (!client) return { ok: false, error: "Supabase is not configured." };
    return { ok: true, user, backend: createSupabasePackBackend(client, user.id) };
  }
  return { ok: false, error: "Accounts aren't connected on this deployment yet." };
}
