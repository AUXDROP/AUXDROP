import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { getBackendMode, hasSupabaseSecretKey } from "../backend";
import { createSupabaseAdminClient } from "../supabase/admin";
import { createSupabaseServerClient } from "../supabase/server";
import { getAdminContext } from "../moderation/backend-for-user";
import { createLocalMarketingBackend } from "./local-backend";
import { createSupabaseMarketingBackend } from "./supabase-backend";
import type { MarketingBackend } from "./service";
import type { SessionUser } from "../types";

/** The n8n workflows' shared secret (Authorization: Bearer <token>). 32+ characters or the endpoints stay off. */
export const MIN_TOKEN_LENGTH = 32;

export function automationToken(env: NodeJS.ProcessEnv = process.env): string | null {
  const t = env.AUTOMATION_API_TOKEN?.trim();
  return t && t.length >= MIN_TOKEN_LENGTH ? t : null;
}

export type TokenCheck = "ok" | "not_configured" | "unauthorized";

/** Constant-time check of the bearer token (hashes first so lengths don't leak). */
export function checkAutomationToken(header: string | null, env: NodeJS.ProcessEnv = process.env): TokenCheck {
  const expected = automationToken(env);
  if (!expected) return "not_configured";
  const m = /^Bearer\s+(.+)$/i.exec(header?.trim() ?? "");
  if (!m) return "unauthorized";
  const a = createHash("sha256").update((m[1] ?? "").trim()).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b) ? "ok" : "unauthorized";
}

/** Server-side backend for the automation endpoints and the public opt-out (secret key; RLS bypassed). */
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
