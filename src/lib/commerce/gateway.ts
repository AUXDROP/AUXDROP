import "server-only";
import { getBackendMode, hasSupabaseSecretKey } from "../backend";
import type { PaymentGateway } from "./service";
import { stripeEnv, stripeRequest } from "./stripe";

/** Stripe Connect (Express accounts, destination charges) through the REST API. */
export function createStripeGateway(secretKey: string, prices: { month: string | null; year: string | null }): PaymentGateway {
  const call = <T>(method: "GET" | "POST", path: string, params = {}, idempotencyKey?: string) =>
    stripeRequest<T>(secretKey, method, path, params, { idempotencyKey });
  return {
    mode: "stripe",
    proIntervals: (["month", "year"] as const).filter((i) => !!prices[i]),
    async createConnectedAccount(user) {
      const acct = await call<{ id: string }>(
        "POST",
        "accounts",
        {
          type: "express",
          email: user.email,
          capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
          business_profile: { product_description: "Game audio packs and commissions sold on AUXDROP" },
          metadata: { auxdrop_user_id: user.id },
        },
        `acct-${user.id}`,
      );
      return acct.id;
    },
    async onboardingLink(accountId, returnUrl, refreshUrl) {
      const link = await call<{ url: string }>("POST", "account_links", {
        account: accountId,
        return_url: returnUrl,
        refresh_url: refreshUrl,
        type: "account_onboarding",
      });
      return link.url;
    },
    async retrieveAccount(accountId) {
      const a = await call<{ charges_enabled?: boolean; payouts_enabled?: boolean; details_submitted?: boolean }>("GET", `accounts/${encodeURIComponent(accountId)}`);
      return { chargesEnabled: !!a.charges_enabled, payoutsEnabled: !!a.payouts_enabled, detailsSubmitted: !!a.details_submitted };
    },
    async dashboardLink(accountId) {
      const l = await call<{ url: string }>("POST", `accounts/${encodeURIComponent(accountId)}/login_links`);
      return l.url;
    },
    async createCheckout(r) {
      const s = await call<{ id: string; url: string }>(
        "POST",
        "checkout/sessions",
        {
          mode: "payment",
          client_reference_id: r.orderId,
          customer_email: r.buyerEmail,
          success_url: r.successUrl,
          cancel_url: r.cancelUrl,
          line_items: [
            {
              quantity: 1,
              price_data: { currency: "usd", unit_amount: r.amountCents, product_data: { name: r.title.slice(0, 200), description: r.description } },
            },
          ],
          payment_intent_data: {
            application_fee_amount: r.platformFeeCents,
            transfer_data: { destination: r.destinationAccount },
            metadata: { order_id: r.orderId },
          },
          metadata: { order_id: r.orderId },
        },
        `checkout-${r.orderId}`,
      );
      return { id: s.id, url: s.url };
    },
    async createProCheckout(r) {
      const price = prices[r.interval];
      if (!price) throw new Error(`No Creator Pro price for ${r.interval}`);
      const s = await call<{ url: string }>("POST", "checkout/sessions", {
        mode: "subscription",
        client_reference_id: r.userId,
        ...(r.customerId ? { customer: r.customerId } : { customer_email: r.email }),
        line_items: [{ price, quantity: 1 }],
        success_url: r.successUrl,
        cancel_url: r.cancelUrl,
        metadata: { auxdrop_user_id: r.userId },
        subscription_data: { metadata: { auxdrop_user_id: r.userId } },
      });
      return { url: s.url };
    },
    async billingPortal(customerId, returnUrl) {
      const p = await call<{ url: string }>("POST", "billing_portal/sessions", { customer: customerId, return_url: returnUrl });
      return p.url;
    },
    async refund(paymentIntentId) {
      // Destination charge: take back the creator's transfer and AUXDROP's fee too.
      await call(
        "POST",
        "refunds",
        { payment_intent: paymentIntentId, reverse_transfer: true, refund_application_fee: true, metadata: { auxdrop_reason: "duplicate_or_stale_payment" } },
        `refund-${paymentIntentId}`,
      );
    },
    async reverseDisputedTransfer(chargeId, disputeId) {
      const charge = await call<{ transfer?: { id: string; amount: number; amount_reversed: number } | string | null }>(
        "GET",
        `charges/${encodeURIComponent(chargeId)}`,
        { expand: ["transfer"] },
      );
      const t = charge.transfer;
      if (!t || typeof t === "string") return; // no destination transfer on this charge
      const left = t.amount - t.amount_reversed;
      if (left <= 0) return; // already reversed (e.g. by an earlier refund)
      await call(
        "POST",
        `transfers/${encodeURIComponent(t.id)}/reversals`,
        { amount: left, metadata: { auxdrop_reason: "dispute_lost", dispute_id: disputeId } },
        `dispute-reversal-${disputeId}`,
      );
    },
  };
}

/** Local demo backend only: behaves like Stripe without moving money. */
export function createDemoGateway(): PaymentGateway {
  let n = 0;
  return {
    mode: "demo",
    proIntervals: ["month", "year"],
    async createConnectedAccount(user) {
      return `acct_demo${user.id.replace(/-/g, "").slice(0, 16)}`;
    },
    async onboardingLink(_a, returnUrl) {
      return returnUrl.replace(/^https?:\/\/[^/]+/, "");
    },
    async retrieveAccount() {
      return { chargesEnabled: true, payoutsEnabled: true, detailsSubmitted: true };
    },
    async dashboardLink() {
      return "/account/selling?demo=1";
    },
    async createCheckout(r) {
      n += 1;
      return { id: `cs_demo_${Date.now()}_${n}`, url: r.successUrl.replace(/^https?:\/\/[^/]+/, "") };
    },
    async createProCheckout(r) {
      return { url: r.successUrl.replace(/^https?:\/\/[^/]+/, "") };
    },
    async billingPortal(_c, returnUrl) {
      return returnUrl;
    },
    async refund() {},
    async reverseDisputedTransfer() {},
  };
}

const OFF: PaymentGateway = {
  mode: "off",
  proIntervals: [],
  createConnectedAccount: () => Promise.reject(new Error("Payments are not configured")),
  onboardingLink: () => Promise.reject(new Error("Payments are not configured")),
  retrieveAccount: () => Promise.reject(new Error("Payments are not configured")),
  dashboardLink: () => Promise.reject(new Error("Payments are not configured")),
  createCheckout: () => Promise.reject(new Error("Payments are not configured")),
  createProCheckout: () => Promise.reject(new Error("Payments are not configured")),
  billingPortal: () => Promise.reject(new Error("Payments are not configured")),
  refund: () => Promise.reject(new Error("Payments are not configured")),
  reverseDisputedTransfer: () => Promise.reject(new Error("Payments are not configured")),
};

/**
 * Supabase mode: Stripe when STRIPE_SECRET_KEY and the Supabase secret key are
 * set (orders are written with the secret key). Local demo backend: the demo
 * gateway (nothing is charged). Otherwise payments are off and the rest
 * of the site keeps working (free packs, external store links, direct-pay quotes).
 */
export function getPaymentGateway(): PaymentGateway {
  const env = stripeEnv();
  const mode = getBackendMode();
  if (mode === "supabase") {
    return env.secretKey && hasSupabaseSecretKey() ? createStripeGateway(env.secretKey, { month: env.proPriceId, year: env.proYearlyPriceId }) : OFF;
  }
  if (mode === "local") return createDemoGateway();
  return OFF;
}

export function paymentsMode(): PaymentGateway["mode"] {
  return getPaymentGateway().mode;
}
