import "server-only";
import { cache } from "react";
import { getBackendMode } from "../backend";
import { getCurrentUser } from "../auth/session";
import { createSupabaseServerClient } from "../supabase/server";
import type { SessionUser } from "../types";
import { createLocalModerationBackend } from "./local-backend";
import { createSupabaseModerationBackend } from "./supabase-backend";
import type { ModerationBackend } from "./service";

export type ModerationContext =
  | { ok: true; user: SessionUser; backend: ModerationBackend }
  | { ok: false; error: string; signedOut?: boolean };

/** Moderation backend acting as the signed-in user (no secret key needed). */
export async function moderationBackendForCurrentUser(): Promise<ModerationContext> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in to report content.", signedOut: true };
  const mode = getBackendMode();
  if (mode === "local") return { ok: true, user, backend: createLocalModerationBackend(user.id) };
  if (mode === "supabase") {
    const client = await createSupabaseServerClient();
    if (!client) return { ok: false, error: "Supabase is not configured." };
    return { ok: true, user, backend: createSupabaseModerationBackend(client, user.id) };
  }
  return { ok: false, error: "Accounts aren't connected on this deployment yet." };
}

/** The signed-in admin's context, or null (signed out, not an admin, or no backend). Cached per request. */
export const getAdminContext = cache(async (): Promise<Extract<ModerationContext, { ok: true }> | null> => {
  const ctx = await moderationBackendForCurrentUser();
  if (!ctx.ok) return null;
  return (await ctx.backend.isAdmin()) ? ctx : null;
});
