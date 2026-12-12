/** In-memory CommerceStore (local demo + tests). Mirrors the orders/payouts/plans tables. */
import { randomUUID } from "node:crypto";
import { isLocallyHidden, localStore } from "../local/store";
import type { CreatorPlan } from "../types";
import type { CommerceStore } from "./service";

export function isLocalPro(userId: string): boolean {
  const p = localStore().plans.get(userId);
  return !!p && p.plan === "pro" && (p.status === "active" || p.status === "trialing");
}

export function localPlan(userId: string): CreatorPlan & { stripeCustomerId: string | null; stripeSubscriptionId: string | null } {
  const p = localStore().plans.get(userId);
  return {
    plan: p?.plan ?? "free",
    status: p?.status ?? "inactive",
    currentPeriodEnd: p?.currentPeriodEnd ?? null,
    isPro: isLocalPro(userId),
    hasBillingAccount: !!p?.stripeCustomerId,
    stripeCustomerId: p?.stripeCustomerId ?? null,
    stripeSubscriptionId: p?.stripeSubscriptionId ?? null,
  };
}

/** Mirrors orders_one_paid_pack: one paid or disputed order per buyer + pack. */
function holdsPack(buyerId: string, packId: string): boolean {
  return [...localStore().orders.values()].some(
    (x) => x.kind === "pack" && x.buyerId === buyerId && x.packId === packId && (x.status === "paid" || x.status === "disputed"),
  );
}

export function createLocalCommerceStore(): CommerceStore {
  const s = localStore();
  return {
    async getSalePack(slug) {
      const p = [...s.packs.values()].find((x) => x.slug === slug);
      if (!p) return null;
      const fileCount = [...s.packFiles.values()].filter((f) => f.packId === p.id).length;
      return {
        id: p.id,
        slug: p.slug,
        title: p.title,
        creatorId: p.creatorId,
        priceCents: p.priceCents ?? null,
        visible: !isLocallyHidden("pack", p.id, p.creatorId),
        fileCount,
      };
    },
    async getPayout(userId) {
      return s.payouts.get(userId) ?? null;
    },
    async savePayout(userId, row) {
      s.payouts.set(userId, { ...row });
    },
    async findPayoutUserByAccount(acct) {
      for (const [uid, p] of s.payouts) if (p.stripeAccountId === acct) return uid;
      return null;
    },
    async isPro(userId) {
      return isLocalPro(userId);
    },
    async findPaidPackOrder(buyerId, packId) {
      const o = [...s.orders.values()].find((x) => x.kind === "pack" && x.buyerId === buyerId && x.packId === packId && x.status === "paid");
      return o ? { id: o.id } : null;
    },
    async createOrder(row) {
      if (row.platformFeeCents + row.creatorPayoutCents !== row.amountCents) throw new Error("orders_split_adds_up");
      if (row.status === "paid" && row.kind === "pack" && row.packId && holdsPack(row.buyerId, row.packId)) {
        throw new Error("orders_one_paid_pack");
      }
      const id = randomUUID();
      const now = new Date().toISOString();
      s.orders.set(id, {
        id,
        kind: row.kind,
        buyerId: row.buyerId,
        creatorId: row.creatorId,
        packId: row.packId,
        commissionId: row.commissionId,
        title: row.title,
        amountCents: row.amountCents,
        feeBps: row.feeBps,
        platformFeeCents: row.platformFeeCents,
        creatorPayoutCents: row.creatorPayoutCents,
        status: row.status,
        checkoutSessionId: null,
        paymentIntentId: null,
        licenseKey: randomUUID().replace(/-/g, ""),
        createdAt: now,
        paidAt: row.status === "paid" ? now : null,
      });
      return { id };
    },
    async setCheckoutSession(orderId, sessionId) {
      const o = s.orders.get(orderId);
      if (o) o.checkoutSessionId = sessionId;
    },
    async markOrderPaid(orderId, pi) {
      const o = s.orders.get(orderId);
      if (!o || o.status !== "pending") return null;
      if (o.kind === "pack" && o.buyerId && o.packId && holdsPack(o.buyerId, o.packId)) return "duplicate";
      o.status = "paid";
      o.paidAt = new Date().toISOString();
      o.paymentIntentId = pi;
      return { kind: o.kind, commissionId: o.commissionId, amountCents: o.amountCents };
    },
    async setOrderStatus(orderId, status, pi) {
      const o = s.orders.get(orderId);
      if (!o || (o.status !== "pending" && o.status !== "paid")) return;
      o.status = status;
      if (status === "pending") o.paidAt = null;
      if (pi) o.paymentIntentId = pi;
    },
    async setOrderStatusByPaymentIntent(pi, status) {
      for (const o of s.orders.values()) if (o.paymentIntentId === pi) o.status = status;
    },
    async expireOrderBySession(sessionId) {
      for (const o of s.orders.values()) if (o.checkoutSessionId === sessionId && o.status === "pending") o.status = "expired";
    },
    async findOrderByPaymentIntent(pi) {
      const o = [...s.orders.values()].find((x) => x.paymentIntentId === pi);
      return o
        ? {
            id: o.id,
            kind: o.kind,
            status: o.status,
            creatorId: o.creatorId,
            title: o.title,
            amountCents: o.amountCents,
            creatorPayoutCents: o.creatorPayoutCents,
            disputeId: o.disputeId ?? null,
            disputeOutcome: o.disputeOutcome ?? null,
            transferReversedAt: o.transferReversedAt ?? null,
          }
        : null;
    },
    async openDispute(orderId, disputeId, stripeStatus) {
      const o = s.orders.get(orderId);
      if (!o || o.status !== "paid") return false;
      if (o.disputeOutcome && o.disputeId === disputeId) return false;
      const now = new Date().toISOString();
      Object.assign(o, { status: "disputed", disputeId, disputeStatus: stripeStatus, disputeOutcome: null, disputedAt: now, disputeClosedAt: null });
      return true;
    },
    async closeDispute(orderId, disputeId, stripeStatus, outcome) {
      const o = s.orders.get(orderId);
      if (!o) return false;
      let recorded = false;
      if (!o.disputeOutcome) {
        Object.assign(o, { disputeId, disputeStatus: stripeStatus, disputeOutcome: outcome, disputeClosedAt: new Date().toISOString() });
        recorded = true;
      }
      if (outcome === "lost" && (o.status === "paid" || o.status === "disputed")) o.status = "refunded";
      else if (outcome !== "lost" && o.status === "disputed") o.status = "paid";
      return recorded;
    },
    async markTransferReversed(orderId) {
      const o = s.orders.get(orderId);
      if (o && !o.transferReversedAt) o.transferReversedAt = new Date().toISOString();
    },
    async packDisputeBlock(buyerId, packId) {
      const mine = [...s.orders.values()].filter((x) => x.kind === "pack" && x.buyerId === buyerId && x.packId === packId);
      if (mine.some((x) => x.status === "disputed")) return "disputed";
      return mine.some((x) => x.disputeOutcome === "lost") ? "lost" : null;
    },
    async getCommissionForPayment(id) {
      const c = s.commissions.get(id);
      return c
        ? { id: c.id, studioId: c.studioId, creatorId: c.creatorId, title: c.title, status: c.status, quoteCents: c.quoteCents, paymentMode: c.paymentMode }
        : null;
    },
    async markCommissionPaid(id, amountCents) {
      const c = s.commissions.get(id);
      if (!c || c.status !== "quoted" || c.paymentMode !== "auxdrop" || c.quoteCents !== amountCents) return false;
      c.status = "active";
      c.paidAt = new Date().toISOString();
      c.updatedAt = c.paidAt;
      return true;
    },
    async getPlan(userId) {
      return localPlan(userId);
    },
    async savePlan(userId, patch) {
      const cur = s.plans.get(userId) ?? { plan: "free" as const, status: "inactive" as const, stripeCustomerId: null, stripeSubscriptionId: null, currentPeriodEnd: null };
      s.plans.set(userId, {
        plan: patch.plan ?? cur.plan,
        status: patch.status ?? cur.status,
        stripeCustomerId: patch.stripeCustomerId !== undefined ? patch.stripeCustomerId : cur.stripeCustomerId,
        stripeSubscriptionId: patch.stripeSubscriptionId !== undefined ? patch.stripeSubscriptionId : cur.stripeSubscriptionId,
        currentPeriodEnd: patch.currentPeriodEnd !== undefined ? patch.currentPeriodEnd : cur.currentPeriodEnd,
      });
    },
    async findPlanUserByCustomer(customerId) {
      for (const [uid, p] of s.plans) if (p.stripeCustomerId === customerId) return uid;
      return null;
    },
  };
}
