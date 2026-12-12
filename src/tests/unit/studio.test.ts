// @vitest-environment node
import { describe, expect, it } from "vitest";
import { commissionDailyLimit, inquiryDailyLimit, isActiveStudio, STUDIO_PERKS } from "@/lib/studio/plan";
import { describeSavedQuery, normalizeSavedQuery, savedSearchHref } from "@/lib/studio/saved-search";
import { handleStudioStripeEvent, isStudioEvent, type StoredStudioPlan, type StudioPlanPatch, type StudioPlanStore } from "@/lib/studio/service";
import { friendlyInquiryError } from "@/lib/inquiries/service";
import { RATE_LIMITS } from "@/lib/rate-limit";

const USER = "00000000-0000-4000-a000-0000000000aa";

function memoryStore(): StudioPlanStore & { row: StoredStudioPlan | null } {
  const s = {
    row: null as StoredStudioPlan | null,
    async getStudioPlan() {
      return s.row;
    },
    async saveStudioPlan(_u: string, p: StudioPlanPatch) {
      const cur = s.row ?? { plan: "free", status: "inactive", currentPeriodEnd: null, isStudio: false, hasBillingAccount: false, stripeCustomerId: null, stripeSubscriptionId: null };
      const next = { ...cur, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) } as StoredStudioPlan;
      next.isStudio = isActiveStudio(next.plan, next.status);
      s.row = next;
    },
    async getCreatorCustomerId() {
      return null;
    },
  };
  return s;
}

const ev = (type: string, object: Record<string, unknown>) => ({ id: `evt_${Math.random()}`, type, data: { object } });
const studioMeta = { auxdrop_user_id: USER, auxdrop_plan: "studio" };

describe("plan values", () => {
  it("limits match the database triggers and the app limiter", () => {
    expect([inquiryDailyLimit(false), inquiryDailyLimit(true)]).toEqual([10, 30]);
    expect([commissionDailyLimit(false), commissionDailyLimit(true)]).toEqual([5, 15]);
    expect(RATE_LIMITS.inquiryStudio.limit).toBe(30);
    expect(RATE_LIMITS.commissionStudio.limit).toBe(15);
    expect(isActiveStudio("studio", "past_due")).toBe(false);
    expect(isActiveStudio("studio", "trialing")).toBe(true);
    // Honest wording: never "verified".
    expect(STUDIO_PERKS.join(" ")).not.toMatch(/verified/i);
  });

  it("reads the limit from the database error", () => {
    expect(friendlyInquiryError("Rate limit: at most 30 inquiries per day")).toMatch(/30 inquiries today/);
    expect(friendlyInquiryError("Rate limit: at most 10 inquiries per day")).toMatch(/10 inquiries today/);
  });
});

describe("saved searches", () => {
  it("keeps only known filters, in canonical order", () => {
    expect(normalizeSavedQuery("creators", "?location=Berlin&open=1&role=composer&x=1&role=foley_artist")).toBe("role=composer&location=Berlin&open=1");
    expect(normalizeSavedQuery("creators", "role=not-a-role&sort=newest")).toBe("sort=newest");
    expect(normalizeSavedQuery("packs", "engine=unity&loop=1&javascript:alert(1)")).toBe("engine=unity&loop=1");
    expect(normalizeSavedQuery("packs", "")).toBe("");
    expect(savedSearchHref("packs", "")).toBe("/packs");
    expect(savedSearchHref("creators", "open=1")).toBe("/creators?open=1");
    expect(describeSavedQuery("packs", "engine=godot")).toBe("Packs: godot");
    expect(describeSavedQuery("creators", "")).toBe("All creators");
  });
});

describe("Studio webhook events", () => {
  it("routes only events tagged auxdrop_plan=studio", () => {
    expect(isStudioEvent(ev("customer.subscription.updated", { metadata: studioMeta }))).toBe(true);
    expect(isStudioEvent(ev("checkout.session.completed", { mode: "subscription", metadata: studioMeta }))).toBe(true);
    expect(isStudioEvent(ev("customer.subscription.updated", { metadata: { auxdrop_user_id: USER } }))).toBe(false); // Creator Pro
    expect(isStudioEvent(ev("checkout.session.completed", { mode: "payment", metadata: studioMeta }))).toBe(false);
    expect(isStudioEvent(ev("charge.refunded", { metadata: studioMeta }))).toBe(false);
  });

  it("checkout activates; subscription events carry the real status; an old subscription ending can't cancel a newer one", async () => {
    const store = memoryStore();
    await handleStudioStripeEvent(store, ev("checkout.session.completed", { mode: "subscription", payment_status: "paid", subscription: "sub_new", customer: "cus_1", metadata: studioMeta }));
    expect(store.row).toMatchObject({ plan: "studio", status: "active", isStudio: true, stripeSubscriptionId: "sub_new" });

    expect(await handleStudioStripeEvent(store, ev("customer.subscription.deleted", { id: "sub_old", customer: "cus_1", status: "active", metadata: studioMeta }))).toBe("ignored");
    expect(store.row?.isStudio).toBe(true);

    await handleStudioStripeEvent(store, ev("customer.subscription.updated", { id: "sub_new", customer: "cus_1", status: "past_due", current_period_end: 1_800_000_000, metadata: studioMeta }));
    expect(store.row).toMatchObject({ plan: "studio", status: "past_due", isStudio: false });

    await handleStudioStripeEvent(store, ev("customer.subscription.deleted", { id: "sub_new", customer: "cus_1", status: "active", metadata: studioMeta }));
    expect(store.row).toMatchObject({ plan: "free", status: "canceled", isStudio: false });

    // A late retry of the checkout event doesn't switch it back on.
    await handleStudioStripeEvent(store, ev("checkout.session.completed", { mode: "subscription", payment_status: "paid", subscription: "sub_new", customer: "cus_1", metadata: studioMeta }));
    expect(store.row?.isStudio).toBe(false);
  });

  it("ignores events without a user and unpaid checkouts", async () => {
    const store = memoryStore();
    expect(await handleStudioStripeEvent(store, ev("customer.subscription.updated", { id: "sub_x", status: "active", metadata: { auxdrop_plan: "studio" } }))).toBe("ignored");
    await handleStudioStripeEvent(store, ev("checkout.session.completed", { mode: "subscription", payment_status: "unpaid", subscription: "sub_y", metadata: studioMeta }));
    expect(store.row?.isStudio).toBe(false);
  });
});
