import "server-only";
import { getBackendMode, hasSupabaseSecretKey } from "../backend";
import { getCurrentUser } from "../auth/session";
import { stripeEnv, stripeRequest } from "../commerce/stripe";
import { createSupabasePublicClient, createSupabaseServerClient } from "../supabase/server";
import type { SessionUser } from "../types";
import { isActiveStudio, type StudioPlan } from "./plan";
import { createLocalStudioBackend, createLocalStudioPlanStore, isLocalStudio, localStudioPlan } from "./local-backend";
import { createSupabaseStudioBackend, createSupabaseStudioPlanStore } from "./supabase-backend";
import type { StudioBackend, StudioGateway, StudioPlanStore } from "./service";

/** STRIPE_STUDIO_PRICE_ID: the $49/month recurring price in Stripe. */
export function studioPriceId(env: NodeJS.ProcessEnv = process.env): string | null {
  const v = env.STRIPE_STUDIO_PRICE_ID?.trim();
  return v ? v : null;
}

export function createStripeStudioGateway(secretKey: string, priceId: string | null): StudioGateway {
  return {
    mode: "stripe",
    available: !!priceId,
    async createStudioCheckout(r) {
      if (!priceId) throw new Error("STRIPE_STUDIO_PRICE_ID is not set");
      const s = await stripeRequest<{ url: string }>(secretKey, "POST", "checkout/sessions", {
        mode: "subscription",
        client_reference_id: r.userId,
        ...(r.customerId ? { customer: r.customerId } : { customer_email: r.email }),
        line_items: [{ price: priceId, quantity: 1 }],
        success_url: r.successUrl,
        cancel_url: r.cancelUrl,
        // auxdrop_plan routes the webhook to the Studio handler, never to Creator Pro.
        metadata: { auxdrop_user_id: r.userId, auxdrop_plan: "studio" },
        subscription_data: { metadata: { auxdrop_user_id: r.userId, auxdrop_plan: "studio" } },
      });
      return { url: s.url };
    },
    async billingPortal(customerId, returnUrl) {
      const p = await stripeRequest<{ url: string }>(secretKey, "POST", "billing_portal/sessions", { customer: customerId, return_url: returnUrl });
      return p.url;
    },
  };
}

const DEMO: StudioGateway = {
  mode: "demo",
  available: true,
  async createStudioCheckout(r) {
    return { url: r.successUrl.replace(/^https?:\/\/[^/]+/, "") };
  },
  async billingPortal(_c, returnUrl) {
    return returnUrl;
  },
};

const OFF: StudioGateway = {
  mode: "off",
  available: false,
  createStudioCheckout: () => Promise.reject(new Error("Payments are not configured")),
  billingPortal: () => Promise.reject(new Error("Payments are not configured")),
};

/** Same switch as the commerce gateway: Stripe in Supabase mode with keys, demo locally, otherwise off. */
export function getStudioGateway(): StudioGateway {
  const mode = getBackendMode();
  if (mode === "local") return DEMO;
  const { secretKey } = stripeEnv();
  if (mode === "supabase" && secretKey && hasSupabaseSecretKey()) return createStripeStudioGateway(secretKey, studioPriceId());
  return OFF;
}

export function studioPlanStore(): StudioPlanStore | null {
  const mode = getBackendMode();
  if (mode === "local") return createLocalStudioPlanStore();
  if (mode === "supabase" && hasSupabaseSecretKey()) return createSupabaseStudioPlanStore();
  return null;
}

type Ctx = { ok: true; user: SessionUser; backend: StudioBackend } | { ok: false; error: string; signedOut?: boolean };

export async function studioBackendForCurrentUser(): Promise<Ctx> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in first.", signedOut: true };
  const mode = getBackendMode();
  if (mode === "local") return { ok: true, user, backend: createLocalStudioBackend(user.id) };
  if (mode === "supabase") {
    const client = await createSupabaseServerClient();
    if (!client) return { ok: false, error: "Supabase is not configured." };
    return { ok: true, user, backend: createSupabaseStudioBackend(client, user.id) };
  }
  return { ok: false, error: "Accounts aren't connected on this deployment yet." };
}

/** The signed-in user's own Studio plan (RLS: users read only their row). */
export async function getStudioPlan(userId: string): Promise<StudioPlan> {
  const mode = getBackendMode();
  if (mode === "local") {
    const { stripeCustomerId: _c, stripeSubscriptionId: _s, ...plan } = localStudioPlan(userId);
    return plan;
  }
  const none: StudioPlan = { plan: "free", status: "inactive", currentPeriodEnd: null, isStudio: false, hasBillingAccount: false };
  if (mode !== "supabase") return none;
  const client = await createSupabaseServerClient();
  // Before the migration is applied the table is missing: treat everyone as free.
  const { data, error } = (await client?.from("studio_plans").select("plan, status, current_period_end, stripe_customer_id").eq("user_id", userId).maybeSingle()) ?? { data: null, error: null };
  if (error || !data) return none;
  return {
    plan: data.plan === "studio" ? "studio" : "free",
    status: data.status,
    currentPeriodEnd: data.current_period_end ?? null,
    isStudio: isActiveStudio(data.plan, data.status),
    hasBillingAccount: !!data.stripe_customer_id,
  };
}

/** Public: which of these users show the Studio marker. Empty set on any error (e.g. before the migration). */
export async function getStudioMemberIds(ids: string[]): Promise<Set<string>> {
  const unique = [...new Set(ids.filter(Boolean))].slice(0, 500);
  if (!unique.length) return new Set();
  const mode = getBackendMode();
  if (mode === "local") return new Set(unique.filter(isLocalStudio));
  if (mode !== "supabase") return new Set();
  const client = await createSupabasePublicClient();
  const { data, error } = (await client?.rpc("studio_member_ids", { p_ids: unique })) ?? { data: null, error: null };
  if (error || !Array.isArray(data)) return new Set();
  return new Set((data as unknown[]).map((r) => (typeof r === "string" ? r : (r as { studio_member_ids?: string }).studio_member_ids ?? "")).filter(Boolean));
}

export async function isStudioMember(userId: string): Promise<boolean> {
  return (await getStudioMemberIds([userId])).has(userId);
}
