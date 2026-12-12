/**
 * AUXDROP Studio: a $49/month subscription for studios that hire. Pure values
 * shared by the server, the UI, and the tests. The database repeats the limits
 * (migration 20261219400000_studio_tier.sql: check_inquiry(), check_commission(),
 * studio_shortlist / studio_saved_searches triggers).
 */
import type { PlanStatus } from "../types";

/** Shown in the app; the Stripe price (STRIPE_STUDIO_PRICE_ID) must match. */
export const STUDIO_PRICE_LABEL = "$49 / month";

export const STUDIO_LIMITS = {
  inquiriesPerDay: { free: 10, studio: 30 },
  commissionsPerDay: { free: 5, studio: 15 },
  /** Same for everyone: protects creators from one sender. */
  perCreatorPerDay: 2,
  shortlist: 200,
  savedSearches: 25,
  noteChars: 280,
} as const;

export const inquiryDailyLimit = (isStudio: boolean) => STUDIO_LIMITS.inquiriesPerDay[isStudio ? "studio" : "free"];
export const commissionDailyLimit = (isStudio: boolean) => STUDIO_LIMITS.commissionsPerDay[isStudio ? "studio" : "free"];

export interface StudioPlan {
  plan: "free" | "studio";
  status: PlanStatus;
  currentPeriodEnd: string | null;
  isStudio: boolean;
  hasBillingAccount: boolean;
}

export const isActiveStudio = (plan: string | null | undefined, status: string | null | undefined) =>
  plan === "studio" && (status === "active" || status === "trialing");

export const STUDIO_PERKS = [
  `Up to ${STUDIO_LIMITS.inquiriesPerDay.studio} creator inquiries and ${STUDIO_LIMITS.commissionsPerDay.studio} Scout Desk commission requests a day (instead of ${STUDIO_LIMITS.inquiriesPerDay.free} and ${STUDIO_LIMITS.commissionsPerDay.free})`,
  `A private shortlist of up to ${STUDIO_LIMITS.shortlist} creators, with your own notes`,
  `Up to ${STUDIO_LIMITS.savedSearches} saved creator and pack searches`,
  "A Studio marker on your profile, inquiries, and commission requests, so creators can see you're a paying studio",
] as const;
