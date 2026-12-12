/**
 * AUXDROP Studio rules, independent of the backend:
 *  - subscription checkout + billing portal (Stripe, or the demo gateway locally),
 *  - webhook events for Studio subscriptions (tagged auxdrop_plan=studio),
 *  - the studio's private shortlist and saved searches.
 * Every entitlement is checked here on the server, and again by RLS
 * (is_studio() in the insert/update policies) in Supabase mode.
 */
import { z } from "zod";
import type { Result } from "../publish/service";
import type { PlanStatus } from "../types";
import { STUDIO_LIMITS, type StudioPlan } from "./plan";
import { SAVED_SEARCH_SCOPES, describeSavedQuery, normalizeSavedQuery, type SavedSearchScope } from "./saved-search";

export type StoredStudioPlan = StudioPlan & { stripeCustomerId: string | null; stripeSubscriptionId: string | null };

export interface StudioPlanPatch {
  plan?: "free" | "studio";
  status?: PlanStatus;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  currentPeriodEnd?: string | null;
}

/** Privileged plan access (secret key in Supabase mode); only the server writes plans. */
export interface StudioPlanStore {
  getStudioPlan(userId: string): Promise<StoredStudioPlan | null>;
  saveStudioPlan(userId: string, patch: StudioPlanPatch): Promise<void>;
  /** Reuses the Stripe customer from Creator Pro when there is one. */
  getCreatorCustomerId(userId: string): Promise<string | null>;
}

export interface StudioGateway {
  mode: "stripe" | "demo" | "off";
  /** False when STRIPE_STUDIO_PRICE_ID isn't set. */
  available: boolean;
  createStudioCheckout(req: { userId: string; email: string; customerId: string | null; successUrl: string; cancelUrl: string }): Promise<{ url: string }>;
  billingPortal(customerId: string, returnUrl: string): Promise<string>;
}

export async function startStudioCheckout(
  store: StudioPlanStore,
  gateway: StudioGateway,
  user: { id: string; email: string },
  siteUrl: string,
): Promise<Result<{ url: string }>> {
  if (gateway.mode === "off" || !gateway.available) return { ok: false, error: "AUXDROP Studio isn't available yet." };
  const plan = await store.getStudioPlan(user.id);
  if (plan?.isStudio) return { ok: false, error: "You're already on AUXDROP Studio." };
  const customerId = plan?.stripeCustomerId ?? (await store.getCreatorCustomerId(user.id));
  const { url } = await gateway.createStudioCheckout({
    userId: user.id,
    email: user.email,
    customerId,
    successUrl: `${siteUrl}/account/studio?upgraded=1`,
    cancelUrl: `${siteUrl}/account/studio`,
  });
  if (gateway.mode === "demo") await store.saveStudioPlan(user.id, { plan: "studio", status: "active", currentPeriodEnd: null });
  return { ok: true, url };
}

export async function openStudioBilling(store: StudioPlanStore, gateway: StudioGateway, userId: string, siteUrl: string): Promise<Result<{ url: string }>> {
  if (gateway.mode === "demo") {
    await store.saveStudioPlan(userId, { plan: "free", status: "canceled" });
    return { ok: true, url: "/account/studio" };
  }
  const plan = await store.getStudioPlan(userId);
  if (gateway.mode === "off" || !plan?.stripeCustomerId) return { ok: false, error: "No billing account yet." };
  return { ok: true, url: await gateway.billingPortal(plan.stripeCustomerId, `${siteUrl}/account/studio`) };
}

// ---------------------------------------------------------------------------
// Webhook
// ---------------------------------------------------------------------------

export interface StudioStripeEvent {
  id: string;
  type: string;
  data: { object: Record<string, unknown> };
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const meta = (o: Record<string, unknown>, k: string) => str((o.metadata as Record<string, unknown> | undefined)?.[k]);
const LIVE: readonly PlanStatus[] = ["active", "trialing", "past_due"];

/**
 * Studio checkouts and subscriptions carry metadata auxdrop_plan=studio. The
 * webhook sends those here before the Creator Pro handler, so a Studio
 * subscription can never switch Creator Pro on (or off).
 */
export function isStudioEvent(event: StudioStripeEvent): boolean {
  const o = event.data?.object ?? {};
  const subscriptionEvent = event.type.startsWith("customer.subscription.");
  const checkoutEvent = (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") && o.mode === "subscription";
  return (subscriptionEvent || checkoutEvent) && meta(o, "auxdrop_plan") === "studio";
}

function subscriptionPatch(sub: Record<string, unknown>): StudioPlanPatch {
  const status = str(sub.status) ?? "inactive";
  const mapped: PlanStatus =
    status === "active" || status === "trialing" || status === "past_due" ? status : status === "canceled" ? "canceled" : "inactive";
  const end = typeof sub.current_period_end === "number" ? new Date(sub.current_period_end * 1000).toISOString() : null;
  return {
    plan: LIVE.includes(mapped) ? "studio" : "free",
    status: mapped,
    stripeSubscriptionId: str(sub.id),
    stripeCustomerId: str(sub.customer),
    currentPeriodEnd: end,
  };
}

/** Applies one verified Studio event. Idempotent and safe out of order (same rules as Creator Pro). */
export async function handleStudioStripeEvent(store: StudioPlanStore, event: StudioStripeEvent): Promise<"handled" | "ignored"> {
  const o = event.data.object;
  const userId = meta(o, "auxdrop_user_id") ?? (event.type.startsWith("checkout.") ? str(o.client_reference_id) : null);
  if (!userId) return "ignored";
  const current = await store.getStudioPlan(userId);

  if (event.type.startsWith("checkout.")) {
    const subId = str(o.subscription);
    const paid = o.payment_status === "paid" || o.payment_status === "no_payment_required";
    // customer.subscription.* events carry the real status; a late checkout event must not revive a cancelled plan.
    const alreadyTracked = !!subId && current?.stripeSubscriptionId === subId && current.status !== "inactive";
    if (!paid || alreadyTracked) await store.saveStudioPlan(userId, { stripeCustomerId: str(o.customer), stripeSubscriptionId: subId });
    else await store.saveStudioPlan(userId, { plan: "studio", status: "active", stripeCustomerId: str(o.customer), stripeSubscriptionId: subId });
    return "handled";
  }

  const patch = subscriptionPatch(event.type === "customer.subscription.deleted" ? { ...o, status: "canceled" } : o);
  // An old subscription ending must not cancel a newer one that is live.
  if (
    current?.stripeSubscriptionId &&
    patch.stripeSubscriptionId &&
    current.stripeSubscriptionId !== patch.stripeSubscriptionId &&
    LIVE.includes(current.status) &&
    !LIVE.includes(patch.status!)
  ) {
    return "ignored";
  }
  await store.saveStudioPlan(userId, patch);
  return "handled";
}

// ---------------------------------------------------------------------------
// Shortlist + saved searches
// ---------------------------------------------------------------------------

export interface ShortlistEntry {
  creator: { id: string; username: string; displayName: string; avatarUrl: string | null; openToWork: boolean; roles: string[] };
  note: string;
  createdAt: string;
}

export interface SavedSearch {
  id: string;
  name: string;
  scope: SavedSearchScope;
  query: string;
  createdAt: string;
}

/** Data access as the signed-in user (RLS applies in Supabase mode). */
export interface StudioBackend {
  userId: string;
  isStudio(): Promise<boolean>;
  findCreator(username: string): Promise<{ id: string } | null>;
  listShortlist(): Promise<ShortlistEntry[]>;
  isShortlisted(creatorId: string): Promise<boolean>;
  countShortlist(): Promise<number>;
  addToShortlist(creatorId: string, note: string): Promise<Result<object>>;
  updateNote(creatorId: string, note: string): Promise<Result<object>>;
  removeFromShortlist(creatorId: string): Promise<Result<object>>;
  listSavedSearches(): Promise<SavedSearch[]>;
  countSavedSearches(): Promise<number>;
  saveSearch(row: { name: string; scope: SavedSearchScope; query: string }): Promise<Result<{ id: string }>>;
  deleteSavedSearch(id: string): Promise<Result<object>>;
}

const NEEDS_STUDIO = "Shortlists and saved searches are part of AUXDROP Studio.";
const noteSchema = z.string().trim().max(STUDIO_LIMITS.noteChars, `Notes can be up to ${STUDIO_LIMITS.noteChars} characters.`);

export async function shortlistCreator(backend: StudioBackend, username: string, rawNote: unknown = ""): Promise<Result<object>> {
  if (!(await backend.isStudio())) return { ok: false, error: NEEDS_STUDIO };
  const note = noteSchema.safeParse(typeof rawNote === "string" ? rawNote : "");
  if (!note.success) return { ok: false, error: note.error.issues[0]!.message };
  const creator = await backend.findCreator(username);
  if (!creator) return { ok: false, error: "Creator not found." };
  if (creator.id === backend.userId) return { ok: false, error: "You can't shortlist yourself." };
  if (await backend.isShortlisted(creator.id)) return { ok: true };
  if ((await backend.countShortlist()) >= STUDIO_LIMITS.shortlist) {
    return { ok: false, error: `Your shortlist is full (${STUDIO_LIMITS.shortlist} creators). Remove someone first.` };
  }
  return backend.addToShortlist(creator.id, note.data);
}

export async function editShortlistNote(backend: StudioBackend, creatorId: string, rawNote: unknown): Promise<Result<object>> {
  if (!(await backend.isStudio())) return { ok: false, error: NEEDS_STUDIO };
  const note = noteSchema.safeParse(typeof rawNote === "string" ? rawNote : "");
  if (!note.success) return { ok: false, error: note.error.issues[0]!.message };
  if (!z.uuid().safeParse(creatorId).success) return { ok: false, error: "Creator not found." };
  return backend.updateNote(creatorId, note.data);
}

/** Removing always works, even after the plan lapses. */
export async function unshortlistCreator(backend: StudioBackend, creatorId: string): Promise<Result<object>> {
  if (!z.uuid().safeParse(creatorId).success) return { ok: false, error: "Creator not found." };
  return backend.removeFromShortlist(creatorId);
}

const savedSearchSchema = z.object({
  scope: z.enum(SAVED_SEARCH_SCOPES),
  query: z.string().max(2000).catch(""),
  name: z.string().trim().max(80, "Names can be up to 80 characters.").catch(""),
});

export async function saveSearch(backend: StudioBackend, raw: unknown): Promise<Result<{ id: string }>> {
  if (!(await backend.isStudio())) return { ok: false, error: NEEDS_STUDIO };
  const parsed = savedSearchSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the search." };
  const query = normalizeSavedQuery(parsed.data.scope, parsed.data.query);
  const name = parsed.data.name || describeSavedQuery(parsed.data.scope, query);
  const existing = await backend.listSavedSearches();
  if (existing.some((s) => s.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: "You already have a saved search with that name." };
  if (existing.length >= STUDIO_LIMITS.savedSearches) {
    return { ok: false, error: `You can keep ${STUDIO_LIMITS.savedSearches} saved searches. Delete one first.` };
  }
  return backend.saveSearch({ name, scope: parsed.data.scope, query });
}

export async function deleteSavedSearch(backend: StudioBackend, id: string): Promise<Result<object>> {
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Saved search not found." };
  return backend.deleteSavedSearch(id);
}
