import { NextResponse, type NextRequest } from "next/server";
import { getBackendMode, hasSupabaseSecretKey } from "@/lib/backend";
import { getPaymentGateway } from "@/lib/commerce/gateway";
import { stripeEnv, verifyStripeSignature } from "@/lib/commerce/stripe";
import { createSupabaseCommerceStore } from "@/lib/commerce/supabase-store";
import { handleStripeEvent, type StripeEvent } from "@/lib/commerce/service";
import { getSiteUrl } from "@/lib/env";
import { createEmailNotifier } from "@/lib/notify/email";
import { handleStudioStripeEvent, isStudioEvent } from "@/lib/studio/service";
import { createSupabaseStudioPlanStore } from "@/lib/studio/supabase-backend";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Stripe webhook: the only way an order becomes 'paid' (besides free packs).
 * Verifies the Stripe-Signature header against STRIPE_WEBHOOK_SECRET on the
 * raw body, then applies the event with the secret-key client. Returns 500 on
 * a processing error so Stripe retries.
 */
export async function POST(request: NextRequest) {
  const { webhookSecret } = stripeEnv();
  if (getBackendMode() !== "supabase" || !webhookSecret || !hasSupabaseSecretKey()) {
    return NextResponse.json({ error: "Webhook not configured" }, { status: 503 });
  }
  const raw = await request.text();
  if (raw.length > 1_000_000) return NextResponse.json({ error: "Too large" }, { status: 413 });
  if (!verifyStripeSignature(raw, request.headers.get("stripe-signature"), webhookSecret)) {
    return NextResponse.json({ error: "Bad signature" }, { status: 400 });
  }
  let event: StripeEvent;
  try {
    event = JSON.parse(raw) as StripeEvent;
  } catch {
    return NextResponse.json({ error: "Bad JSON" }, { status: 400 });
  }
  try {
    // AUXDROP Studio subscriptions (metadata auxdrop_plan=studio) never reach the Creator Pro handler.
    if (isStudioEvent(event)) {
      const result = await handleStudioStripeEvent(createSupabaseStudioPlanStore(), event);
      return NextResponse.json({ received: true, result });
    }
    const gateway = getPaymentGateway();
    const refund = gateway.mode === "stripe" ? (pi: string) => gateway.refund(pi) : null;
    const result = await handleStripeEvent(createSupabaseCommerceStore(), event, refund, {
      reverseTransfer: gateway.mode === "stripe" ? (charge, dispute) => gateway.reverseDisputedTransfer(charge, dispute) : null,
      notifier: createEmailNotifier(),
      siteUrl: getSiteUrl(),
    });
    return NextResponse.json({ received: true, result });
  } catch (e) {
    console.error("[stripe] webhook failed:", event.type, (e as Error).message);
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
