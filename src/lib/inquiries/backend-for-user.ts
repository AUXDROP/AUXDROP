import "server-only";
import { getBackendMode } from "../backend";
import { getCurrentUser } from "../auth/session";
import { createSupabaseServerClient } from "../supabase/server";
import type { SessionUser } from "../types";
import { createLocalInquiryBackend } from "./local-backend";
import { createSupabaseInquiryBackend } from "./supabase-backend";
import type { InquiryBackend } from "./service";

export type InquiryContext = { ok: true; user: SessionUser; backend: InquiryBackend } | { ok: false; error: string; signedOut?: boolean };

export async function inquiryBackendForCurrentUser(): Promise<InquiryContext> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in to contact creators.", signedOut: true };
  const mode = getBackendMode();
  if (mode === "local") return { ok: true, user, backend: createLocalInquiryBackend(user.id) };
  if (mode === "supabase") {
    const client = await createSupabaseServerClient();
    if (!client) return { ok: false, error: "Supabase is not configured." };
    return { ok: true, user, backend: createSupabaseInquiryBackend(client, user.id) };
  }
  return { ok: false, error: "Accounts aren't connected on this deployment yet." };
}
