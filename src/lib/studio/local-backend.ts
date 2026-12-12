/** In-memory Studio stores (local demo + tests). Mirrors studio_plans, studio_shortlist, studio_saved_searches and their RLS. */
import { randomUUID } from "node:crypto";
import { isLocallyHidden, localStore } from "../local/store";
import { getLocalCreatorProfiles } from "../projects/local-source";
import { STUDIO_LIMITS, isActiveStudio } from "./plan";
import type { StoredStudioPlan, StudioBackend, StudioPlanStore } from "./service";

export function isLocalStudio(userId: string): boolean {
  const p = localStore().studioPlans.get(userId);
  return !!p && isActiveStudio(p.plan, p.status);
}

export function localStudioPlan(userId: string): StoredStudioPlan {
  const p = localStore().studioPlans.get(userId);
  return {
    plan: p?.plan ?? "free",
    status: p?.status ?? "inactive",
    currentPeriodEnd: p?.currentPeriodEnd ?? null,
    isStudio: isLocalStudio(userId),
    hasBillingAccount: !!p?.stripeCustomerId,
    stripeCustomerId: p?.stripeCustomerId ?? null,
    stripeSubscriptionId: p?.stripeSubscriptionId ?? null,
  };
}

export function createLocalStudioPlanStore(): StudioPlanStore {
  const s = localStore();
  return {
    async getStudioPlan(userId) {
      return s.studioPlans.has(userId) ? localStudioPlan(userId) : null;
    },
    async saveStudioPlan(userId, patch) {
      const cur = s.studioPlans.get(userId) ?? { plan: "free" as const, status: "inactive" as const, stripeCustomerId: null, stripeSubscriptionId: null, currentPeriodEnd: null };
      s.studioPlans.set(userId, {
        plan: patch.plan ?? cur.plan,
        status: patch.status ?? cur.status,
        stripeCustomerId: patch.stripeCustomerId !== undefined ? patch.stripeCustomerId : cur.stripeCustomerId,
        stripeSubscriptionId: patch.stripeSubscriptionId !== undefined ? patch.stripeSubscriptionId : cur.stripeSubscriptionId,
        currentPeriodEnd: patch.currentPeriodEnd !== undefined ? patch.currentPeriodEnd : cur.currentPeriodEnd,
      });
    },
    async getCreatorCustomerId(userId) {
      return s.plans.get(userId)?.stripeCustomerId ?? null;
    },
  };
}

export function createLocalStudioBackend(userId: string): StudioBackend {
  const s = localStore();
  const key = (creatorId: string) => `${userId}:${creatorId}`;
  const mine = () => [...s.studioShortlist.values()].filter((r) => r.studioId === userId);
  const searches = () => [...s.studioSavedSearches.values()].filter((r) => r.studioId === userId);
  const visible = (id: string) => getLocalCreatorProfiles(true).find((c) => c.id === id && !isLocallyHidden("profile", c.id));
  const notStudio = { ok: false as const, error: "Shortlists and saved searches are part of AUXDROP Studio." };

  return {
    userId,
    async isStudio() {
      return isLocalStudio(userId);
    },
    async findCreator(username) {
      const p = getLocalCreatorProfiles(true).find((c) => c.username === username);
      return p ? { id: p.id } : null;
    },
    async listShortlist() {
      return mine()
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .flatMap((r) => {
          const c = visible(r.creatorId);
          if (!c) return [];
          return [
            {
              creator: { id: c.id, username: c.username, displayName: c.displayName, avatarUrl: c.avatarUrl ?? null, openToWork: c.openToWork, roles: [...c.roles] },
              note: r.note,
              createdAt: r.createdAt,
            },
          ];
        });
    },
    async isShortlisted(creatorId) {
      return s.studioShortlist.has(key(creatorId));
    },
    async countShortlist() {
      return mine().length;
    },
    async addToShortlist(creatorId, note) {
      // RLS + trigger mirror: Studio only, not yourself, visible creator, 200 max.
      if (!isLocalStudio(userId)) return notStudio;
      if (creatorId === userId) return { ok: false, error: "You can't shortlist yourself." };
      if (!visible(creatorId)) return { ok: false, error: "Creator not found." };
      if (s.studioShortlist.has(key(creatorId))) return { ok: false, error: "Already on your shortlist." };
      if (mine().length >= STUDIO_LIMITS.shortlist) return { ok: false, error: "Your shortlist is full." };
      s.studioShortlist.set(key(creatorId), { studioId: userId, creatorId, note, createdAt: new Date().toISOString() });
      return { ok: true };
    },
    async updateNote(creatorId, note) {
      if (!isLocalStudio(userId)) return notStudio;
      const row = s.studioShortlist.get(key(creatorId));
      if (!row) return { ok: false, error: "That creator isn't on your shortlist." };
      row.note = note;
      return { ok: true };
    },
    async removeFromShortlist(creatorId) {
      s.studioShortlist.delete(key(creatorId));
      return { ok: true };
    },
    async listSavedSearches() {
      return searches()
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(({ id, name, scope, query, createdAt }) => ({ id, name, scope, query, createdAt }));
    },
    async countSavedSearches() {
      return searches().length;
    },
    async saveSearch(row) {
      if (!isLocalStudio(userId)) return notStudio;
      if (searches().length >= STUDIO_LIMITS.savedSearches) return { ok: false, error: "Saved search limit reached." };
      if (searches().some((x) => x.name === row.name)) return { ok: false, error: "You already have a saved search with that name." };
      const id = randomUUID();
      s.studioSavedSearches.set(id, { id, studioId: userId, ...row, createdAt: new Date().toISOString() });
      return { ok: true, id };
    },
    async deleteSavedSearch(id) {
      const row = s.studioSavedSearches.get(id);
      if (row?.studioId === userId) s.studioSavedSearches.delete(id);
      return { ok: true };
    },
  };
}
