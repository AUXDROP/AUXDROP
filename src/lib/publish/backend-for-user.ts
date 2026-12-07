import "server-only";
import { getBackendMode, hasSupabaseSecretKey } from "../backend";
import { getCurrentUser } from "../auth/session";
import { createSupabaseServerClient } from "../supabase/server";
import type { SessionUser } from "../types";
import { createLocalPublishBackend } from "./local-backend";
import { createSupabasePublishBackend } from "./supabase-backend";
import type { PublishBackend } from "./service";

export type BackendForUser =
  | { ok: true; user: SessionUser; backend: PublishBackend }
  | { ok: false; error: string };

export async function publishBackendForCurrentUser(): Promise<BackendForUser> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in to publish." };
  const mode = getBackendMode();
  if (mode === "local") return { ok: true, user, backend: createLocalPublishBackend(user.id) };
  if (mode === "supabase") {
    if (!hasSupabaseSecretKey()) {
      return { ok: false, error: "Uploads need SUPABASE_SECRET_KEY on the server (see CLAUDE.md §9)." };
    }
    const client = await createSupabaseServerClient();
    if (!client) return { ok: false, error: "Supabase is not configured." };
    return { ok: true, user, backend: createSupabasePublishBackend(client, user.id) };
  }
  return { ok: false, error: "Publishing isn't connected on this deployment yet." };
}
