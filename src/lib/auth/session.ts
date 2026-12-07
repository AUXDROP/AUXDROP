import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { getBackendMode } from "../backend";
import { createSupabaseServerClient } from "../supabase/server";
import type { SessionUser } from "../types";
import { LOCAL_SESSION_COOKIE, localSessionUser, verifySessionToken } from "./local";

/**
 * The signed-in user for this request, or null. Cached per request so the
 * nav and the page can both call it.
 */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  // Read cookies first in every mode so pages that check the user always
  // render per request (never prerendered at build time).
  const jar = await cookies();
  const mode = getBackendMode();
  if (mode === "local") {
    return localSessionUser(verifySessionToken(jar.get(LOCAL_SESSION_COOKIE)?.value));
  }
  if (mode !== "supabase") return null;

  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  // getUser() validates the JWT with Supabase Auth (never trust getSession() on the server).
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  const { data: profile } = await supabase
    .from("profiles")
    .select("username, display_name")
    .eq("id", data.user.id)
    .maybeSingle();
  const meta = data.user.user_metadata ?? {};
  return {
    id: data.user.id,
    email: data.user.email ?? "",
    username: profile?.username ?? String(meta.username ?? ""),
    displayName: profile?.display_name ?? String(meta.display_name ?? meta.username ?? ""),
  };
});
