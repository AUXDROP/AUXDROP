import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "../supabase/admin";
import type { DisputeOutcome, OrderKind, OrderStatus, PlanStatus } from "../types";
import type { CommerceStore } from "./service";

/**
 * Supabase CommerceStore. Uses the secret-key client: orders, payout accounts,
 * and plans have no client write policies, so only the server (after its own
 * checks, or Stripe's webhook) can change them.
 */
export function createSupabaseCommerceStore(admin: SupabaseClient = createSupabaseAdminClient()): CommerceStore {
  const must = (error: { message: string } | null, what: string) => {
    if (error) throw new Error(`[commerce] ${what}: ${error.message}`);
  };
  return {
    async getSalePack(slug) {
      const { data } = await admin
        .from("packs")
        .select("id, slug, title, creator_id, price_cents, is_published, hidden_at, creator:profiles!packs_creator_id_fkey ( hidden_at )")
        .eq("slug", slug)
        .maybeSingle();
      if (!data) return null;
      const { count } = await admin.from("pack_files").select("id", { count: "exact", head: true }).eq("pack_id", data.id);
      const creator = data.creator as unknown as { hidden_at: string | null } | null;
      return {
        id: data.id as string,
        slug: data.slug as string,
        title: data.title as string,
        creatorId: data.creator_id as string,
        priceCents: (data.price_cents as number | null) ?? null,
        visible: data.is_published === true && !data.hidden_at && !creator?.hidden_at,
        fileCount: count ?? 0,
      };
    },
    async getPayout(userId) {
      const { data } = await admin.from("payout_accounts").select("*").eq("user_id", userId).maybeSingle();
      return data
        ? {
            stripeAccountId: data.stripe_account_id as string,
            chargesEnabled: data.charges_enabled === true,
            payoutsEnabled: data.payouts_enabled === true,
            detailsSubmitted: data.details_submitted === true,
          }
        : null;
    },
    async savePayout(userId, row) {
      const { error } = await admin.from("payout_accounts").upsert({
        user_id: userId,
        stripe_account_id: row.stripeAccountId,
        charges_enabled: row.chargesEnabled,
        payouts_enabled: row.payoutsEnabled,
        details_submitted: row.detailsSubmitted,
        updated_at: new Date().toISOString(),
      });
      must(error, "save payout");
    },
    async findPayoutUserByAccount(acct) {
      const { data } = await admin.from("payout_accounts").select("user_id").eq("stripe_account_id", acct).maybeSingle();
      return (data?.user_id as string | undefined) ?? null;
    },
    async isPro(userId) {
      const { data } = await admin.rpc("is_pro", { p_user_id: userId });
      return data === true;
    },
    async findPaidPackOrder(buyerId, packId) {
      const { data } = await admin.from("orders").select("id").eq("kind", "pack").eq("buyer_id", buyerId).eq("pack_id", packId).eq("status", "paid").maybeSingle();
      return data ? { id: data.id as string } : null;
    },
    async createOrder(row) {
      const { data, error } = await admin
        .from("orders")
        .insert({
          kind: row.kind,
          buyer_id: row.buyerId,
          creator_id: row.creatorId,
          pack_id: row.packId,
          commission_id: row.commissionId,
          title: row.title.slice(0, 200),
          amount_cents: row.amountCents,
          fee_bps: row.feeBps,
          platform_fee_cents: row.platformFeeCents,
          creator_payout_cents: row.creatorPayoutCents,
          status: row.status,
          paid_at: row.status === "paid" ? new Date().toISOString() : null,
        })
        .select("id")
        .single();
      must(error, "create order");
      return { id: data!.id as string };
    },
    async setCheckoutSession(orderId, sessionId) {
      const { error } = await admin.from("orders").update({ stripe_checkout_session_id: sessionId, updated_at: new Date().toISOString() }).eq("id", orderId);
      must(error, "set session");
    },
    async markOrderPaid(orderId, pi) {
      const { data, error } = await admin
        .from("orders")
        .update({ status: "paid", paid_at: new Date().toISOString(), stripe_payment_intent_id: pi, updated_at: new Date().toISOString() })
        .eq("id", orderId)
        .eq("status", "pending")
        .select("kind, commission_id, amount_cents")
        .maybeSingle();
      // A second paid order for the same pack hits orders_one_paid_pack: the buyer
      // already owns it, so the caller refunds this payment.
      if (error && /orders_one_paid_pack/.test(error.message)) return "duplicate";
      must(error, "mark paid");
      return data
        ? { kind: data.kind as "pack" | "commission", commissionId: (data.commission_id as string | null) ?? null, amountCents: data.amount_cents as number }
        : null;
    },
    async setOrderStatus(orderId, status, pi) {
      const patch: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
      if (status === "pending") patch.paid_at = null;
      if (pi) patch.stripe_payment_intent_id = pi;
      const { error } = await admin.from("orders").update(patch).eq("id", orderId).in("status", ["pending", "paid"]);
      must(error, "order status");
    },
    async setOrderStatusByPaymentIntent(pi, status) {
      const { error } = await admin.from("orders").update({ status, updated_at: new Date().toISOString() }).eq("stripe_payment_intent_id", pi);
      must(error, "order status");
    },
    async expireOrderBySession(sessionId) {
      const { error } = await admin
        .from("orders")
        .update({ status: "expired", updated_at: new Date().toISOString() })
        .eq("stripe_checkout_session_id", sessionId)
        .eq("status", "pending");
      must(error, "expire order");
    },
    async findOrderByPaymentIntent(pi) {
      const { data } = await admin
        .from("orders")
        .select("id, kind, status, creator_id, title, amount_cents, creator_payout_cents, stripe_dispute_id, dispute_outcome, transfer_reversed_at")
        .eq("stripe_payment_intent_id", pi)
        .maybeSingle();
      return data
        ? {
            id: data.id as string,
            kind: data.kind as OrderKind,
            status: data.status as OrderStatus,
            creatorId: (data.creator_id as string | null) ?? null,
            title: data.title as string,
            amountCents: data.amount_cents as number,
            creatorPayoutCents: data.creator_payout_cents as number,
            disputeId: (data.stripe_dispute_id as string | null) ?? null,
            disputeOutcome: (data.dispute_outcome as DisputeOutcome | null) ?? null,
            transferReversedAt: (data.transfer_reversed_at as string | null) ?? null,
          }
        : null;
    },
    async openDispute(orderId, disputeId, stripeStatus) {
      const now = new Date().toISOString();
      const { data, error } = await admin
        .from("orders")
        .update({
          status: "disputed",
          stripe_dispute_id: disputeId,
          dispute_status: stripeStatus.slice(0, 40),
          dispute_outcome: null,
          disputed_at: now,
          dispute_closed_at: null,
          updated_at: now,
        })
        .eq("id", orderId)
        .eq("status", "paid")
        .or(`dispute_outcome.is.null,stripe_dispute_id.neq.${disputeId.replace(/[^A-Za-z0-9_]/g, "")}`)
        .select("id");
      must(error, "open dispute");
      return (data?.length ?? 0) > 0;
    },
    async closeDispute(orderId, disputeId, stripeStatus, outcome) {
      const now = new Date().toISOString();
      const { data, error } = await admin
        .from("orders")
        .update({ stripe_dispute_id: disputeId, dispute_status: stripeStatus.slice(0, 40), dispute_outcome: outcome, dispute_closed_at: now, updated_at: now })
        .eq("id", orderId)
        .is("dispute_outcome", null)
        .select("id");
      must(error, "close dispute");
      const status =
        outcome === "lost"
          ? await admin.from("orders").update({ status: "refunded", updated_at: now }).eq("id", orderId).in("status", ["paid", "disputed"])
          : await admin.from("orders").update({ status: "paid", updated_at: now }).eq("id", orderId).eq("status", "disputed");
      must(status.error, "dispute status");
      return (data?.length ?? 0) > 0;
    },
    async markTransferReversed(orderId) {
      const now = new Date().toISOString();
      const { error } = await admin.from("orders").update({ transfer_reversed_at: now, updated_at: now }).eq("id", orderId).is("transfer_reversed_at", null);
      must(error, "transfer reversed");
    },
    async packDisputeBlock(buyerId, packId) {
      const { data } = await admin
        .from("orders")
        .select("status, dispute_outcome")
        .eq("kind", "pack")
        .eq("buyer_id", buyerId)
        .eq("pack_id", packId)
        .or("status.eq.disputed,dispute_outcome.eq.lost")
        .limit(5);
      const rows = (data ?? []) as { status: string; dispute_outcome: string | null }[];
      if (rows.some((r) => r.status === "disputed")) return "disputed";
      return rows.some((r) => r.dispute_outcome === "lost") ? "lost" : null;
    },
    async getCommissionForPayment(id) {
      const { data } = await admin.from("commissions").select("id, studio_id, creator_id, title, status, quote_cents, payment_mode").eq("id", id).maybeSingle();
      return data
        ? {
            id: data.id as string,
            studioId: data.studio_id as string,
            creatorId: data.creator_id as string,
            title: data.title as string,
            status: data.status as string,
            quoteCents: (data.quote_cents as number | null) ?? null,
            paymentMode: (data.payment_mode as string | null) ?? null,
          }
        : null;
    },
    async markCommissionPaid(id, amountCents) {
      const now = new Date().toISOString();
      const { data, error } = await admin
        .from("commissions")
        .update({ status: "active", paid_at: now, updated_at: now })
        .eq("id", id)
        .eq("status", "quoted")
        .eq("payment_mode", "auxdrop")
        .eq("quote_cents", amountCents)
        .select("id");
      must(error, "commission paid");
      return (data?.length ?? 0) > 0;
    },
    async getPlan(userId) {
      const { data } = await admin.from("creator_plans").select("*").eq("user_id", userId).maybeSingle();
      const status = ((data?.status as PlanStatus | undefined) ?? "inactive") as PlanStatus;
      const plan = (data?.plan as "free" | "pro" | undefined) ?? "free";
      return {
        plan,
        status,
        currentPeriodEnd: (data?.current_period_end as string | null) ?? null,
        isPro: plan === "pro" && (status === "active" || status === "trialing"),
        hasBillingAccount: !!data?.stripe_customer_id,
        stripeCustomerId: (data?.stripe_customer_id as string | null) ?? null,
        stripeSubscriptionId: (data?.stripe_subscription_id as string | null) ?? null,
      };
    },
    async savePlan(userId, patch) {
      const row: Record<string, unknown> = { user_id: userId, updated_at: new Date().toISOString() };
      if (patch.plan !== undefined) row.plan = patch.plan;
      if (patch.status !== undefined) row.status = patch.status;
      if (patch.stripeCustomerId !== undefined) row.stripe_customer_id = patch.stripeCustomerId;
      if (patch.stripeSubscriptionId !== undefined) row.stripe_subscription_id = patch.stripeSubscriptionId;
      if (patch.currentPeriodEnd !== undefined) row.current_period_end = patch.currentPeriodEnd;
      const { error } = await admin.from("creator_plans").upsert(row);
      must(error, "save plan");
    },
    async findPlanUserByCustomer(customerId) {
      const { data } = await admin.from("creator_plans").select("user_id").eq("stripe_customer_id", customerId).maybeSingle();
      return (data?.user_id as string | undefined) ?? null;
    },
  };
}
