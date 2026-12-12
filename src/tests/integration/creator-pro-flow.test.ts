// @vitest-environment node
/**
 * Creator Pro perks on the local backend (same rules as migration
 * 20261216000000_creator_pro_perks.sql; database versions in
 * schema-pro-perks.test.ts): anonymous counters, Pro-only analytics,
 * search boost + Pro marker, Pro-first directory.
 */
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { hiddenKey, localStore, resetLocalStore } from "@/lib/local/store";
import { getCreatorAnalytics, recordLocalStat } from "@/lib/analytics/service";
import { searchCatalog } from "@/lib/search/queries";
import { listCreators } from "@/lib/creators/queries";
import { getProCreatorIds } from "@/lib/creators/pro";
import { SEED_CREATORS, SEED_PACKS, SEED_PROJECTS } from "@/lib/seed/data";

const PROJECT = SEED_PROJECTS[0]!;
const OWNER = PROJECT.creatorId;
const PACK = SEED_PACKS.find((p) => p.creatorId === OWNER) ?? SEED_PACKS[0]!;
const VISITOR = randomUUID();

function makePro(userId: string) {
  localStore().plans.set(userId, { plan: "pro", status: "active", stripeCustomerId: null, stripeSubscriptionId: null, currentPeriodEnd: null });
}

beforeEach(() => {
  resetLocalStore();
});

describe("anonymous counters", () => {
  it("counts plays per project per day without storing who played", () => {
    expect(recordLocalStat({ metric: "play", id: PROJECT.id }, VISITOR)).toBe(true);
    expect(recordLocalStat({ metric: "play", id: PROJECT.id }, null)).toBe(true);
    const rows = [...localStore().stats.values()];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ creatorId: OWNER, metric: "play", subjectId: PROJECT.id, count: 2 });
    expect(JSON.stringify(rows)).not.toContain(VISITOR);
  });

  it("ignores the creator's own plays, unknown subjects, the wrong subject type, and hidden content", () => {
    expect(recordLocalStat({ metric: "play", id: PROJECT.id }, OWNER)).toBe(false);
    expect(recordLocalStat({ metric: "play", id: randomUUID() }, null)).toBe(false);
    expect(recordLocalStat({ metric: "pack_view", id: PROJECT.id }, null)).toBe(false);
    localStore().hidden.set(hiddenKey("project", PROJECT.id), { hiddenAt: new Date().toISOString(), hiddenBy: VISITOR });
    expect(recordLocalStat({ metric: "audition", id: PROJECT.id }, null)).toBe(false);
    expect(localStore().stats.size).toBe(0);
  });
});

describe("analytics page data", () => {
  it("is null for free creators and full for Pro creators (own data only)", async () => {
    recordLocalStat({ metric: "play", id: PROJECT.id }, VISITOR);
    recordLocalStat({ metric: "audition", id: PROJECT.id }, VISITOR);
    recordLocalStat({ metric: "pack_view", id: PACK.id }, VISITOR);
    recordLocalStat({ metric: "store_click", id: PACK.id }, VISITOR);
    const now = new Date().toISOString();
    localStore().inquiries.set("q1", {
      id: "q1", senderId: VISITOR, recipientId: PACK.creatorId, packId: PACK.id, kind: "license", studioName: null, projectUrl: null,
      subject: "Licence", message: "Question about the licence.", replyEmail: "s@example.com", emailStatus: "not_configured", readAt: null, createdAt: now,
    });

    expect(await getCreatorAnalytics(OWNER, 30)).toBeNull();

    makePro(OWNER);
    const a = await getCreatorAnalytics(OWNER, 30);
    expect(a).not.toBeNull();
    expect(a!.totals.play).toBe(1);
    expect(a!.totals.audition).toBe(1);
    const row = a!.projects.find((p) => p.id === PROJECT.id)!;
    expect(row.totals).toMatchObject({ play: 1, audition: 1 });
    expect(row.series.at(-1)).toBe(2);
    if (PACK.creatorId === OWNER) {
      expect(a!.totals).toMatchObject({ pack_view: 1, store_click: 1, inquiry: 1 });
    }

    // Another Pro creator sees none of it.
    const other = SEED_CREATORS.find((c) => c.id !== OWNER && c.id !== PACK.creatorId)!;
    makePro(other.id);
    const b = await getCreatorAnalytics(other.id, 30);
    expect(b!.totals.play).toBe(0);
    expect(b!.projects.some((p) => p.id === PROJECT.id)).toBe(false);
  });
});

type Results = Awaited<ReturnType<typeof searchCatalog>>;
const creatorHits = (r: Results) => r.creators.flatMap((h) => (h.kind === "creator" ? [h] : []));
const projectHits = (r: Results) => r.projects.flatMap((h) => (h.kind === "project" ? [h] : []));

describe("priority placement", () => {
  it("marks Pro creators in search and lifts their close matches", async () => {
    const before = await searchCatalog("nightshift");
    expect(creatorHits(before)[0]?.creator.isPro).toBeFalsy();

    const ns = SEED_CREATORS.find((c) => c.username === "nightshift")!;
    makePro(ns.id);
    const after = await searchCatalog("nightshift");
    const hit = creatorHits(after).find((h) => h.creator.id === ns.id)!;
    expect(hit.creator.isPro).toBe(true);
    expect(hit.score).toBeCloseTo((creatorHits(before).find((h) => h.creator.id === ns.id)?.score ?? 0) + 0.1);
    expect(projectHits(after).filter((h) => h.project.creator.id === ns.id).every((h) => h.project.creator.isPro)).toBe(true);
    expect(projectHits(after).filter((h) => h.project.creator.id !== ns.id).every((h) => !h.project.creator.isPro)).toBe(true);
    expect(await getProCreatorIds([ns.id, OWNER === ns.id ? randomUUID() : OWNER])).toEqual(new Set([ns.id]));
  });

  it("puts Pro creators first in the directory's default sort", async () => {
    const params = { sort: "projects", role: null, openToWork: false, location: "" } as const;
    const base = await listCreators(params);
    const newestBefore = await listCreators({ ...params, sort: "newest" });
    const last = base.at(-1)!;
    makePro(last.id);
    const boosted = await listCreators(params);
    expect(boosted[0]!.id).toBe(last.id);
    expect(boosted[0]!.isPro).toBe(true);
    expect(boosted.slice(1).map((c) => c.id)).toEqual(base.slice(0, -1).map((c) => c.id));
    // "Newest" is an explicit sort: unchanged.
    const newestAfter = await listCreators({ ...params, sort: "newest" });
    expect(newestAfter.map((c) => c.id)).toEqual(newestBefore.map((c) => c.id));
  });
});
