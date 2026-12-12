import { NextResponse } from "next/server";
import { getSupabasePublicConfig } from "@/lib/env";
import { getBackendMode, hasSupabaseSecretKey } from "@/lib/backend";
import { stripeEnv } from "@/lib/commerce/stripe";
import { paymentsMode } from "@/lib/commerce/gateway";
import { studioPriceId } from "@/lib/studio/context";
import { claudeDraftsEnabled, cronSecret, discordWebhookUrl, redditCredentials } from "@/lib/marketing/cron/config";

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
    // In-app lead jobs (Vercel Cron): CRON_SECRET (16+ characters) turns them on.
    cronConfigured: !!cronSecret(),
    redditConfigured: !!redditCredentials(),
    discordAlertsConfigured: !!discordWebhookUrl(),
    claudeDrafts: claudeDraftsEnabled(),
    commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
  });
}
