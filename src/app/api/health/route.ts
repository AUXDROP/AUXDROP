import { NextResponse } from "next/server";
import { getSupabasePublicConfig } from "@/lib/env";
import { getBackendMode, hasSupabaseSecretKey } from "@/lib/backend";

export const dynamic = "force-dynamic";

/** Uptime check. Reports whether Supabase env vars are present (never their values). */
export function GET() {
  return NextResponse.json({
    status: "ok",
    supabaseConfigured: getSupabasePublicConfig() !== null,
    // Publishing + account deletion need the server-only secret key.
    secretKeyConfigured: hasSupabaseSecretKey(),
    backend: getBackendMode(),
    commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
  });
}
