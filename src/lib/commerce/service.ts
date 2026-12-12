/**
 * Selling on AUXDROP (Stage 5), independent of the backend:
 *  - pack checkout (Stripe Checkout, destination charge to the creator's
 *    Connect Express account, AUXDROP keeps platform_fee_bps: 10% or 5% Pro),
 *  - commission payments (same split),
 *  - payouts onboarding, Creator Pro subscription, and webhook handling.
 * Orders are written only by the server; an order becomes 'paid' only when
 * Stripe says so (webhook), or at once for a free pack. In the local demo
 * backend a "demo" gateway stands in for Stripe and nothing is charged.
 */
import type { Result } from "../publish/service";
import type { CreatorPlan, DisputeOutcome, OrderKind, OrderStatus, PayoutStatus, PlanStatus } from "../types";
import type { CommissionNotifier } from "../commissions/service";
import { feeBpsFor, formatUsd, splitAmount } from "./fees";

export interface SalePack {
  id: string;
  slug: string;
  title: string;
  creatorId: string;
  priceCents: number | null;
  /** Published, not hidden, creator not hidden. */
  visible: boolean;
  fileCount: number;
}

export interface NewOrder {
  kind: OrderKind;
  buyerId: string;
  creatorId: string;
  packId: string | null;
  commissionId: string | null;
  title: string;
  amountCents: number;
  feeBps: number;
  platformFeeCents: number;
  creatorPayoutCents: number;
  status: "pending" | "paid";
}

export interface PayoutRow {
  stripeAccountId: string;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
}

/** What the dispute handlers need to know about an order. */
export interface DisputeOrder {
  id: string;
  kind: OrderKind;
  status: OrderStatus;
  creatorId: string | null;
  title: string;
  amountCents: number;
  creatorPayoutCents: number;
  disputeId: string | null;
  disputeOutcome: DisputeOutcome | null;
  transferReversedAt: string | null;
}

export interface PlanPatch {
  plan?: "free" | "pro";
  status?: PlanStatus;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  currentPeriodEnd?: string | null;
}

/** Privileged data access (secret key in Supabase mode). */
export interface CommerceStore {
  getSalePack(slug: string): Promise<SalePack | null>;
  getPayout(userId: string): Promise<PayoutRow | null>;
  savePayout(userId: string, row: PayoutRow): Promise<void>;
  findPayoutUserByAccount(accountId: string): Promise<string | null>;
  isPro(userId: string): Promise<boolean>;
  findPaidPackOrder(buyerId: string, packId: string): Promise<{ id: string } | null>;
  createOrder(row: NewOrder): Promise<{ id: string }>;
  setCheckoutSession(orderId: string, sessionId: string): Promise<void>;
  /**
   * pending -> paid. Returns the order, null if unknown or not pending, or
   * "duplicate" when the buyer already owns this pack (a second checkout was
   * paid): the order stays pending so the caller can refund it.
   */
  markOrderPaid(
    orderId: string,
    paymentIntentId: string | null,
  ): Promise<{ kind: OrderKind; commissionId: string | null; amountCents: number } | "duplicate" | null>;
  /**
   * Moves a pending or paid order to failed (Checkout couldn't start), refunded
   * (AUXDROP refunded a payment it couldn't honour), or back to pending (that
   * refund failed, so Stripe's retry of the event tries again).
   */
  setOrderStatus(orderId: string, status: "pending" | "failed" | "refunded", paymentIntentId?: string | null): Promise<void>;
  setOrderStatusByPaymentIntent(paymentIntentId: string, status: OrderStatus): Promise<void>;
  expireOrderBySession(sessionId: string): Promise<void>;
  findOrderByPaymentIntent(paymentIntentId: string): Promise<DisputeOrder | null>;
  /**
   * paid -> disputed, recording the dispute. Refused (false) when the order
   * isn't paid or this same dispute already closed (events out of order).
   */
  openDispute(orderId: string, disputeId: string, stripeStatus: string): Promise<boolean>;
  /**
   * Records the outcome once (true only for the call that recorded it), then
   * sets the status: anything but lost turns disputed back to paid; lost turns
   * paid or disputed into refunded. The status step runs on every call, so a
   * retry after a crash between the two still finishes.
   */
  closeDispute(orderId: string, disputeId: string, stripeStatus: string, outcome: DisputeOutcome): Promise<boolean>;
  markTransferReversed(orderId: string): Promise<void>;
  /** Why this buyer can't buy this pack again: an open dispute, or a dispute they lost. */
  packDisputeBlock(buyerId: string, packId: string): Promise<"disputed" | "lost" | null>;
  getCommissionForPayment(id: string): Promise<{ id: string; studioId: string; creatorId: string; title: string; status: string; quoteCents: number | null; paymentMode: string | null } | null>;
  /**
   * quoted + auxdrop + quote still equals the amount paid -> active, paid_at = now.
   * Returns false when nothing changed (already paid, cancelled, declined, or re-quoted).
   */
  markCommissionPaid(id: string, amountCents: number): Promise<boolean>;
  getPlan(userId: string): Promise<(CreatorPlan & { stripeCustomerId: string | null; stripeSubscriptionId: string | null }) | null>;
  savePlan(userId: string, patch: PlanPatch): Promise<void>;
  findPlanUserByCustomer(customerId: string): Promise<string | null>;
}

export interface CheckoutRequest {
  orderId: string;
  title: string;
  description: string;
  amountCents: number;
  platformFeeCents: number;
  destinationAccount: string;
  buyerEmail: string;
  successUrl: string;
  cancelUrl: string;
}

export interface PaymentGateway {
  /** stripe = real; demo = local backend stand-in (no money moves); off = not configured. */
  mode: "stripe" | "demo" | "off";
  /** Which Creator Pro billing intervals have a Stripe price. */
  proIntervals: ProInterval[];
  createConnectedAccount(user: { id: string; email: string }): Promise<string>;
  onboardingLink(accountId: string, returnUrl: string, refreshUrl: string): Promise<string>;
  retrieveAccount(accountId: string): Promise<Omit<PayoutRow, "stripeAccountId">>;
  dashboardLink(accountId: string): Promise<string>;
  createCheckout(req: CheckoutRequest): Promise<{ id: string; url: string }>;
  createProCheckout(req: { userId: string; email: string; customerId: string | null; interval: ProInterval; successUrl: string; cancelUrl: string }): Promise<{ url: string }>;
  billingPortal(customerId: string, returnUrl: string): Promise<string>;
  /** Full refund that also takes back the creator's transfer and AUXDROP's fee. */
  refund(paymentIntentId: string): Promise<void>;
  /**
   * After a lost dispute: reverses what is left of the charge's transfer to the
   * creator (Stripe debits the platform for the dispute, not the creator).
   * Idempotent per dispute.
   */
  reverseDisputedTransfer(chargeId: string, disputeId: string): Promise<void>;
}

export type ProInterval = "month" | "year";

export interface Buyer {
  id: string;
  email: string;
}

const PURCHASES = "/account/purchases";

export function payoutStatus(row: PayoutRow | null): PayoutStatus {
  return {
    connected: !!row,
    chargesEnabled: !!row?.chargesEnabled,
    payoutsEnabled: !!row?.payoutsEnabled,
    detailsSubmitted: !!row?.detailsSubmitted,
  };
}

/** Starts a pack purchase. Returns where to send the browser (Stripe Checkout, or the purchases page). */
export async function startPackCheckout(
  store: CommerceStore,
  gateway: PaymentGateway,
  buyer: Buyer,
  slug: string,
  siteUrl: string,
): Promise<Result<{ url: string }>> {
  const pack = await store.getSalePack(slug);
  if (!pack || !pack.visible) return { ok: false, error: "Pack not found." };
  if (pack.creatorId === buyer.id) return { ok: false, error: "This is your own pack. Download it from Files & pricing." };
  if (pack.priceCents === null) return { ok: false, error: "This pack isn't sold on AUXDROP." };
  if (pack.fileCount < 1) return { ok: false, error: "The creator hasn't uploaded the files yet." };
  if (await store.findPaidPackOrder(buyer.id, pack.id)) return { ok: true, url: `${PURCHASES}?pack=${pack.slug}` };
  const block = await store.packDisputeBlock(buyer.id, pack.id);
  if (block === "disputed") return { ok: false, error: "Your payment for this pack is disputed with your bank, so it can't be bought again until that's settled." };
  if (block === "lost") return { ok: false, error: "This pack can't be bought again on this account after a chargeback." };

  if (pack.priceCents === 0) {
    await store.createOrder({
      kind: "pack",
      buyerId: buyer.id,
      creatorId: pack.creatorId,
      packId: pack.id,
      commissionId: null,
      title: pack.title,
      amountCents: 0,
      feeBps: 0,
      platformFeeCents: 0,
      creatorPayoutCents: 0,
      status: "paid",
    });
    return { ok: true, url: `${PURCHASES}?pack=${pack.slug}` };
  }

  return paidCheckout(store, gateway, buyer, {
    kind: "pack",
    creatorId: pack.creatorId,
    packId: pack.id,
    commissionId: null,
    title: pack.title,
    description: "Sound pack license and download on AUXDROP",
    amountCents: pack.priceCents,
    successUrl: `${siteUrl}${PURCHASES}?pack=${pack.slug}&paid=1`,
    cancelUrl: `${siteUrl}/packs/${pack.slug}`,
  });
}

/** Studio pays a quoted commission through AUXDROP. */
export async function startCommissionCheckout(
  store: CommerceStore,
  gateway: PaymentGateway,
  studio: Buyer,
  commissionId: string,
  siteUrl: string,
): Promise<Result<{ url: string }>> {
  const c = await store.getCommissionForPayment(commissionId);
  if (!c || c.studioId !== studio.id) return { ok: false, error: "Commission not found." };
  if (c.status !== "quoted" || c.paymentMode !== "auxdrop" || !c.quoteCents) {
    return { ok: false, error: "This quote isn't waiting for payment on AUXDROP." };
  }
  return paidCheckout(store, gateway, studio, {
    kind: "commission",
    creatorId: c.creatorId,
    packId: null,
    commissionId: c.id,
    title: c.title,
    description: "Custom audio commission on AUXDROP",
    amountCents: c.quoteCents,
    successUrl: `${siteUrl}/account/commissions/${c.id}?paid=1`,
    cancelUrl: `${siteUrl}/account/commissions/${c.id}`,
  });
}

async function paidCheckout(
  store: CommerceStore,
  gateway: PaymentGateway,
  buyer: Buyer,
  o: {
    kind: OrderKind;
    creatorId: string;
    packId: string | null;
    commissionId: string | null;
    title: string;
    description: string;
    amountCents: number;
    successUrl: string;
    cancelUrl: string;
  },
): Promise<Result<{ url: string }>> {
  if (gateway.mode === "off") return { ok: false, error: "Checkout isn't switched on yet. Try again soon, or ask the creator." };
  const payout = await store.getPayout(o.creatorId);
  if (!payout?.chargesEnabled) return { ok: false, error: "The creator hasn't finished setting up payouts yet." };

  const feeBps = feeBpsFor(await store.isPro(o.creatorId));
  const split = splitAmount(o.amountCents, feeBps);
  const order = await store.createOrder({
    kind: o.kind,
    buyerId: buyer.id,
    creatorId: o.creatorId,
    packId: o.packId,
    commissionId: o.commissionId,
    title: o.title,
    amountCents: o.amountCents,
    feeBps,
    ...split,
    status: "pending",
  });
  let session: { id: string; url: string };
  try {
    session = await gateway.createCheckout({
    orderId: order.id,
    title: o.title,
    description: o.description,
    amountCents: o.amountCents,
    platformFeeCents: split.platformFeeCents,
    destinationAccount: payout.stripeAccountId,
    buyerEmail: buyer.email,
    successUrl: o.successUrl,
    cancelUrl: o.cancelUrl,
    });
  } catch (e) {
    // Don't leave a pending order behind. Stripe refuses destination charges to
    // accounts whose onboarding lapsed: re-read the account and say so plainly.
    await store.setOrderStatus(order.id, "failed");
    const status = await refreshPayout(store, gateway, o.creatorId).catch(() => null);
    if (status && !status.chargesEnabled) return { ok: false, error: "The creator hasn't finished setting up payouts yet." };
    throw e;
  }
  await store.setCheckoutSession(order.id, session.id);
  if (gateway.mode === "demo") {
    // Local demo: no money moves; complete the order as the webhook would.
    await completeOrder(store, order.id, null, null);
  }
  return { ok: true, url: session.url };
}

type Refund = (paymentIntentId: string) => Promise<void>;

/**
 * Marks an order paid. A payment that can't be honoured is refunded in full:
 * a second checkout for a pack the buyer already owns, or a commission that
 * was already paid, cancelled, declined, or re-quoted while Checkout was open.
 */
async function completeOrder(store: CommerceStore, orderId: string, paymentIntentId: string | null, refund: Refund | null) {
  const order = await store.markOrderPaid(orderId, paymentIntentId);
  if (order === null) return;
  if (order !== "duplicate") {
    if (order.kind !== "commission" || !order.commissionId) return;
    if (await store.markCommissionPaid(order.commissionId, order.amountCents)) return;
  }
  if (!paymentIntentId || !refund) {
    console.error("[stripe] payment for order", orderId, "can't be honoured and needs a manual refund");
    return;
  }
  try {
    await refund(paymentIntentId);
  } catch (e) {
    if (order !== "duplicate") await store.setOrderStatus(orderId, "pending");
    throw e;
  }
  await store.setOrderStatus(orderId, "refunded", paymentIntentId);
}

/** Creates (once) the creator's Express account and returns a Stripe onboarding link. */
export async function connectPayouts(
  store: CommerceStore,
  gateway: PaymentGateway,
  user: { id: string; email: string },
  siteUrl: string,
): Promise<Result<{ url: string }>> {
  if (gateway.mode === "off") return { ok: false, error: "Payouts aren't switched on yet." };
  let row = await store.getPayout(user.id);
  if (!row) {
    const accountId = await gateway.createConnectedAccount(user);
    row = { stripeAccountId: accountId, chargesEnabled: false, payoutsEnabled: false, detailsSubmitted: false };
    await store.savePayout(user.id, row);
  }
  const back = `${siteUrl}/account/selling`;
  const url = await gateway.onboardingLink(row.stripeAccountId, `${back}?connected=1`, `${back}?refresh=1`);
  if (gateway.mode === "demo") await refreshPayout(store, gateway, user.id);
  return { ok: true, url };
}

export async function refreshPayout(store: CommerceStore, gateway: PaymentGateway, userId: string): Promise<PayoutStatus> {
  const row = await store.getPayout(userId);
  if (!row || gateway.mode === "off") return payoutStatus(row);
  const fresh = { stripeAccountId: row.stripeAccountId, ...(await gateway.retrieveAccount(row.stripeAccountId)) };
  await store.savePayout(userId, fresh);
  return payoutStatus(fresh);
}

export async function startProCheckout(
  store: CommerceStore,
  gateway: PaymentGateway,
  user: { id: string; email: string },
  interval: ProInterval,
  siteUrl: string,
): Promise<Result<{ url: string }>> {
  if (gateway.mode === "off" || !gateway.proIntervals.includes(interval)) return { ok: false, error: "Creator Pro isn't available yet." };
  const plan = await store.getPlan(user.id);
  if (plan?.isPro) return { ok: false, error: "You're already on Creator Pro." };
  const { url } = await gateway.createProCheckout({
    userId: user.id,
    email: user.email,
    customerId: plan?.stripeCustomerId ?? null,
    interval,
    successUrl: `${siteUrl}/account/plan?upgraded=1`,
    cancelUrl: `${siteUrl}/account/plan`,
  });
  if (gateway.mode === "demo") await store.savePlan(user.id, { plan: "pro", status: "active", currentPeriodEnd: null });
  return { ok: true, url };
}

export async function openBillingPortal(store: CommerceStore, gateway: PaymentGateway, userId: string, siteUrl: string): Promise<Result<{ url: string }>> {
  const plan = await store.getPlan(userId);
  if (gateway.mode === "demo") {
    await store.savePlan(userId, { plan: "free", status: "canceled" });
    return { ok: true, url: "/account/plan" };
  }
  if (gateway.mode === "off" || !plan?.stripeCustomerId) return { ok: false, error: "No billing account yet." };
  return { ok: true, url: await gateway.billingPortal(plan.stripeCustomerId, `${siteUrl}/account/plan`) };
}

// ---------------------------------------------------------------------------
// Webhooks
// ---------------------------------------------------------------------------

export interface StripeEvent {
  id: string;
  type: string;
  data: { object: Record<string, unknown> };
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const meta = (o: Record<string, unknown>, k: string) => str((o.metadata as Record<string, unknown> | undefined)?.[k]);

function subscriptionPatch(sub: Record<string, unknown>): PlanPatch {
  const status = str(sub.status) ?? "inactive";
  const mapped: PlanStatus =
    status === "active" || status === "trialing" || status === "past_due" ? status : status === "canceled" ? "canceled" : "inactive";
  const end = typeof sub.current_period_end === "number" ? new Date(sub.current_period_end * 1000).toISOString() : null;
  return {
    plan: mapped === "active" || mapped === "trialing" || mapped === "past_due" ? "pro" : "free",
    status: mapped,
    stripeSubscriptionId: str(sub.id),
    stripeCustomerId: str(sub.customer),
    currentPeriodEnd: end,
  };
}

const PRO_STATUSES: readonly PlanStatus[] = ["active", "trialing", "past_due"];
const CLOSED_DISPUTE: readonly DisputeOutcome[] = ["won", "lost", "warning_closed", "prevented"];

export interface WebhookDeps {
  /** gateway.reverseDisputedTransfer; null when Stripe isn't live. */
  reverseTransfer?: ((chargeId: string, disputeId: string) => Promise<void>) | null;
  /** Emails the creator. Failures are logged and never fail the webhook. */
  notifier?: CommissionNotifier | null;
  siteUrl?: string;
}

async function notifyCreator(deps: WebhookDeps, toUserId: string | null, subject: string, text: string) {
  if (!deps.notifier || !toUserId) return;
  try {
    await deps.notifier.notify({ toUserId, replyToUserId: null, subject, text });
  } catch (e) {
    console.error("[stripe] dispute email failed:", e instanceof Error ? e.message : e);
  }
}

function disputeEmail(order: DisputeOrder, phase: "opened" | DisputeOutcome, siteUrl: string): { subject: string; text: string } {
  const what = order.kind === "commission" ? `the commission "${order.title}"` : `"${order.title}"`;
  const payout = formatUsd(order.creatorPayoutCents);
  const link = `${siteUrl}/account/selling`;
  if (phase === "opened") {
    return {
      subject: `[AUXDROP] A buyer disputed a payment for ${order.title}`,
      text:
        `A buyer asked their bank to reverse their ${formatUsd(order.amountCents)} payment for ${what}.\n\n` +
        (order.kind === "pack" ? "Their downloads are paused while the bank reviews it.\n" : "") +
        `If the bank sides with the buyer, your ${payout} share of this sale is taken back. If AUXDROP wins, nothing changes for you.\n` +
        `We'll email you again when it's decided.\n\nYour sales: ${link}\n`,
    };
  }
  if (phase === "lost") {
    return {
      subject: `[AUXDROP] Dispute lost: ${order.title}`,
      text:
        `The bank decided the dispute over ${what} in the buyer's favour.\n\n` +
        `The order is now refunded and your ${payout} share has been taken back from your Stripe balance.` +
        (order.kind === "pack" ? " The buyer's access to the pack is closed for good.\n" : "\n") +
        `\nYour sales: ${link}\n`,
    };
  }
  return {
    subject: `[AUXDROP] Dispute closed: ${order.title}`,
    text:
      `The dispute over ${what} closed in AUXDROP's favour. You keep your ${payout} share` +
      (order.kind === "pack" ? " and the buyer's downloads are back on.\n" : ".\n") +
      `\nYour sales: ${link}\n`,
  };
}

/** charge.dispute.created / charge.dispute.closed. Safe to replay and to receive out of order. */
async function handleDispute(store: CommerceStore, event: StripeEvent, deps: WebhookDeps): Promise<"handled" | "ignored"> {
  const o = event.data.object;
  const disputeId = str(o.id);
  const pi = str(o.payment_intent);
  const status = str(o.status) ?? "";
  if (!disputeId || !pi) return "ignored";
  const order = await store.findOrderByPaymentIntent(pi);
  // Not an AUXDROP order (e.g. a Creator Pro invoice): nothing to freeze.
  if (!order) return "ignored";
  const siteUrl = deps.siteUrl ?? "https://auxdrop.com";

  if (event.type === "charge.dispute.created") {
    // The close for this dispute already arrived: don't freeze again.
    if (order.disputeId === disputeId && order.disputeOutcome) return "handled";
    if (await store.openDispute(order.id, disputeId, status)) {
      const m = disputeEmail(order, "opened", siteUrl);
      await notifyCreator(deps, order.creatorId, m.subject, m.text);
    }
    return "handled";
  }

  const outcome = (CLOSED_DISPUTE as readonly string[]).includes(status) ? (status as DisputeOutcome) : null;
  if (!outcome) return "ignored";
  const recorded = await store.closeDispute(order.id, disputeId, status, outcome);
  if (recorded) {
    const m = disputeEmail(order, outcome, siteUrl);
    await notifyCreator(deps, order.creatorId, m.subject, m.text);
  }
  if (outcome === "lost" && !order.transferReversedAt && order.creatorPayoutCents > 0) {
    const charge = str(o.charge);
    if (!deps.reverseTransfer || !charge) {
      console.error("[stripe] lost dispute", disputeId, "needs the creator transfer reversed by hand");
      return "handled";
    }
    // Throws on failure: the webhook returns 500 and Stripe's retry tries again.
    await deps.reverseTransfer(charge, disputeId);
    await store.markTransferReversed(order.id);
  }
  return "handled";
}

/**
 * Applies one verified Stripe event. Idempotent: replays change nothing.
 * `refund` (the gateway's) is used when a payment arrives that can't be honoured.
 */
export async function handleStripeEvent(
  store: CommerceStore,
  event: StripeEvent,
  refund: Refund | null = null,
  deps: WebhookDeps = {},
): Promise<"handled" | "ignored"> {
  const o = event.data.object;
  switch (event.type) {
    case "charge.dispute.created":
    case "charge.dispute.closed":
      return handleDispute(store, event, deps);
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      if (o.mode === "subscription") {
        const userId = meta(o, "auxdrop_user_id") ?? str(o.client_reference_id);
        if (!userId) return "ignored";
        const subId = str(o.subscription);
        const current = await store.getPlan(userId);
        const paid = o.payment_status === "paid" || o.payment_status === "no_payment_required";
        // customer.subscription.* events carry the real status. A late or retried
        // checkout event must not switch a cancelled subscription back on.
        const alreadyTracked = !!subId && current?.stripeSubscriptionId === subId && current.status !== "inactive";
        if (!paid || alreadyTracked) {
          await store.savePlan(userId, { stripeCustomerId: str(o.customer), stripeSubscriptionId: subId });
        } else {
          await store.savePlan(userId, { plan: "pro", status: "active", stripeCustomerId: str(o.customer), stripeSubscriptionId: subId });
        }
        return "handled";
      }
      const orderId = meta(o, "order_id");
      if (!orderId || o.payment_status !== "paid") return "ignored";
      await completeOrder(store, orderId, str(o.payment_intent), refund);
      return "handled";
    }
    case "checkout.session.expired":
    case "checkout.session.async_payment_failed": {
      const id = str(o.id);
      if (id) await store.expireOrderBySession(id);
      return "handled";
    }
    case "charge.refunded": {
      const pi = str(o.payment_intent);
      if (pi && o.refunded === true) await store.setOrderStatusByPaymentIntent(pi, "refunded");
      return pi ? "handled" : "ignored";
    }
    case "account.updated": {
      const acct = str(o.id);
      const userId = acct ? await store.findPayoutUserByAccount(acct) : null;
      if (!acct || !userId) return "ignored";
      await store.savePayout(userId, {
        stripeAccountId: acct,
        chargesEnabled: o.charges_enabled === true,
        payoutsEnabled: o.payouts_enabled === true,
        detailsSubmitted: o.details_submitted === true,
      });
      return "handled";
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const patch = subscriptionPatch(event.type === "customer.subscription.deleted" ? { ...o, status: "canceled" } : o);
      const userId = meta(o, "auxdrop_user_id") ?? (patch.stripeCustomerId ? await store.findPlanUserByCustomer(patch.stripeCustomerId) : null);
      if (!userId) return "ignored";
      // An old subscription ending must not cancel a newer one that is live.
      const current = await store.getPlan(userId);
      if (
        current?.stripeSubscriptionId &&
        patch.stripeSubscriptionId &&
        current.stripeSubscriptionId !== patch.stripeSubscriptionId &&
        PRO_STATUSES.includes(current.status) &&
        !PRO_STATUSES.includes(patch.status!)
      ) {
        return "ignored";
      }
      await store.savePlan(userId, patch);
      return "handled";
    }
    default:
      return "ignored";
  }
}
