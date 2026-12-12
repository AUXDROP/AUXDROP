import { NextResponse } from "next/server";
import { getSupabasePublicConfig } from "@/lib/env";
import { getBackendMode, hasSupabaseSecretKey } from "@/lib/backend";
import { stripeEnv } from "@/lib/commerce/stripe";
import { paymentsMode } from "@/lib/commerce/gateway";
import { studioPriceId } from "@/lib/studio/context";
import { automationToken } from "@/lib/marketing/backend";
import { storageEnv } from "@/lib/storage/config";
import { processingEnv } from "@/lib/processing/config";

export const dynamic = "force-dynamic";

/** Uptime check. Reports whether Supabase env vars are present (never their values). */
export function GET() {
  return NextResponse.json({
    status: "ok",
    supabaseConfigured: getSupabasePublicConfig() !== null,
    // Publishing + account deletion need the server-only secret key.
    secretKeyConfigured: hasSupabaseSecretKey(),
    backend: getBackendMode(),
    // Stage 5: checkout, payouts, Creator Pro (names only, never values).
    stripeConfigured: !!stripeEnv().secretKey,
    stripeWebhookConfigured: !!stripeEnv().webhookSecret,
    stripeProPrices: [stripeEnv().proPriceId && "month", stripeEnv().proYearlyPriceId && "year"].filter(Boolean),
    stripeStudioPrice: !!studioPriceId(),
    payments: paymentsMode(),
    // n8n marketing workflows (AUTOMATION_API_TOKEN, 32+ characters).
    automationConfigured: !!automationToken(),
    // Storage + FFmpeg worker (booleans only).
    storage: storageEnv().active,
    r2Configured: !!storageEnv().r2,
    r2PublicUrlConfigured: !!storageEnv().r2PublicUrl,
    processingConfigured: !!processingEnv(),
    commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
  });
}
