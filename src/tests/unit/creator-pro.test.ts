/**
 * Creator Pro perks: priority placement (search boost, Pro-first directory)
 * and the analytics aggregation behind /account/analytics.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildAnalytics,
  parseRange,
  rangeDays,
  sparklinePoints,
  statEventSchema,
} from "@/lib/analytics/metrics";
import { PRO_SEARCH_BOOST, boostedScore, proFirst } from "@/lib/search/pro-boost";
import { rankHits, searchLocal } from "@/lib/search/queries";
import { filterDirectory } from "@/lib/creators/queries";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { _resetSentStats, sendStat } from "@/lib/analytics/beacon";
import type { CreatorDirectoryEntry, CreatorProfile } from "@/lib/types";

const NOW = new Date("2026-12-12T15:00:00Z");
const P1 = "00000000-0000-4000-b000-0000000000a1";
const P2 = "00000000-0000-4000-b000-0000000000a2";
const K1 = "00000000-0000-4000-8c00-0000000000a1";

describe("analytics aggregation", () => {
  it("lists the UTC days of the range, oldest first, ending today", () => {
    const d = rangeDays(7, NOW);
    expect(d).toHaveLength(7);
    expect(d[0]).toBe("2026-12-06");
    expect(d[6]).toBe("2026-12-12");
  });

  it("zero-fills days, totals each metric, and builds per-subject sparklines", () => {
    const a = buildAnalytics(
      {
        rows: [
          { day: "2026-12-12", metric: "play", subjectId: P1, count: 3 },
          { day: "2026-12-11", metric: "play", subjectId: P1, count: 2 },
          { day: "2026-12-12", metric: "audition", subjectId: P1, count: 1 },
          { day: "2026-12-10", metric: "play", subjectId: P2, count: 1 },
          { day: "2026-12-12", metric: "pack_view", subjectId: K1, count: 5 },
          { day: "2026-12-12", metric: "store_click", subjectId: K1, count: 2 },
          { day: "2026-11-01", metric: "play", subjectId: P1, count: 99 }, // outside the range
        ],
        inquiries: [
          { day: "2026-12-12", packId: K1 },
          { day: "2026-12-09", packId: null },
        ],
        projects: [
          { id: P2, title: "Quiet", slug: "quiet" },
          { id: P1, title: "Loud", slug: "loud" },
        ],
        packs: [{ id: K1, title: "Kit", slug: "kit" }],
      },
      7,
      NOW,
    );
    expect(a.totals).toEqual({ play: 6, audition: 1, pack_view: 5, store_click: 2, inquiry: 2 });
    expect(a.daily.play).toEqual([0, 0, 0, 0, 1, 2, 3]);
    expect(a.daily.inquiry).toEqual([0, 0, 0, 1, 0, 0, 1]);
    // Most active first.
    expect(a.projects.map((p) => p.slug)).toEqual(["loud", "quiet"]);
    expect(a.projects[0]!.totals).toEqual({ play: 5, audition: 1 });
    expect(a.projects[0]!.series).toEqual([0, 0, 0, 0, 0, 2, 4]); // plays + auditions
    expect(a.packs[0]!.totals).toEqual({ pack_view: 5, store_click: 2, inquiry: 1 });
    expect(a.packs[0]!.series).toEqual([0, 0, 0, 0, 0, 0, 5]); // views
  });

  it("keeps subjects with no activity and ignores rows for unknown subjects in the tables", () => {
    const a = buildAnalytics(
      { rows: [{ day: "2026-12-12", metric: "play", subjectId: "gone", count: 4 }], inquiries: [], projects: [{ id: P1, title: "A", slug: "a" }], packs: [] },
      30,
      NOW,
    );
    expect(a.totals.play).toBe(4);
    expect(a.projects).toHaveLength(1);
    expect(a.projects[0]!.series.every((v) => v === 0)).toBe(true);
  });

  it("parses the range and falls back to 30 days", () => {
    expect(parseRange("7")).toBe(7);
    expect(parseRange("90")).toBe(90);
    expect(parseRange("365")).toBe(30);
    expect(parseRange(undefined)).toBe(30);
  });

  it("draws a sparkline flat on the baseline when empty and peaks at the top", () => {
    expect(sparklinePoints([0, 0, 0], 100, 20)).toBe("2,18 50,18 98,18");
    expect(sparklinePoints([0, 5, 10], 100, 20)).toBe("2,18 50,10 98,2");
    expect(sparklinePoints([], 100, 20)).toBe("");
  });

  it("only accepts known metrics and uuids in the beacon body", () => {
    expect(statEventSchema.safeParse({ metric: "play", id: P1 }).success).toBe(true);
    expect(statEventSchema.safeParse({ metric: "like", id: P1 }).success).toBe(false);
    expect(statEventSchema.safeParse({ metric: "play", id: "x" }).success).toBe(false);
    expect(RATE_LIMITS.statsDedupe.limit).toBe(1);
  });
});

describe("sendStat beacon", () => {
  afterEach(() => {
    _resetSentStats();
    vi.unstubAllGlobals();
  });

  it("sends each metric + subject once per page session, with no identity in the body", async () => {
    const beacon = vi.fn((_url: string, _data?: BodyInit | null) => true);
    vi.stubGlobal("navigator", { ...navigator, sendBeacon: beacon });
    sendStat("play", P1);
    sendStat("play", P1);
    sendStat("audition", P1);
    sendStat("play", null);
    expect(beacon).toHaveBeenCalledTimes(2);
    expect(beacon.mock.calls[0]![0]).toBe("/api/stats");
    const body = await (beacon.mock.calls[0]![1] as Blob).text();
    expect(JSON.parse(body)).toEqual({ metric: "play", id: P1 });
  });
});

describe("Creator Pro priority placement", () => {
  it("boosts only matches that already pass the threshold", () => {
    expect(boostedScore(0.4, true)).toBeNull();
    expect(boostedScore(0.5, true)).toBeNull();
    expect(boostedScore(0.6, false)).toBe(0.6);
    expect(boostedScore(0.6, true)).toBeCloseTo(0.6 + PRO_SEARCH_BOOST);
  });

  it("ranks a close Pro match above a non-Pro one, but not above a clearly better match", () => {
    const hits = rankHits(
      [
        { item: "free-exact", score: 1 },
        { item: "free-close", score: 0.8 },
        { item: "pro-close", score: 0.75 },
        { item: "pro-weak", score: 0.45 },
      ],
      (x) => x.startsWith("pro"),
    );
    expect(hits.map((h) => h.item)).toEqual(["free-exact", "pro-close", "free-close"]);
    expect(hits.find((h) => h.item === "pro-close")!.pro).toBe(true);
  });

  it("applies the boost in local search across creators", () => {
    const creator = (id: string, displayName: string): CreatorProfile => ({
      id, username: id, displayName, bio: "", location: null, avatarUrl: null, bannerUrl: null, roles: [], externalLinks: [], openToWork: true,
    });
    const creators = [creator("ana", "Rain Maker"), creator("bo", "Rain Makers")];
    expect(searchLocal("rain maker", [], creators).creators.map((c) => c.item.id)).toEqual(["ana", "bo"]);
    expect(searchLocal("rain maker", [], creators, (id) => id === "bo").creators.map((c) => c.item.id)).toEqual(["bo", "ana"]);
  });

  it("keeps the usual order inside the Pro and non-Pro groups", () => {
    expect(proFirst([1, 2, 3, 4, 5], (n) => n % 2 === 0)).toEqual([2, 4, 1, 3, 5]);
  });

  it("puts Pro creators first in the default directory sort only", () => {
    const c = (username: string, projectCount: number, createdAt: string, isPro = false): CreatorDirectoryEntry => ({
      id: username, username, displayName: username, bio: "", location: null, avatarUrl: null, bannerUrl: null, roles: [],
      externalLinks: [], projectCount, recentCoverUrls: [], createdAt, openToWork: true, isPro,
    });
    const list = [c("ana", 5, "2026-12-01T00:00:00Z"), c("ben", 1, "2026-12-03T00:00:00Z", true), c("cy", 3, "2026-12-05T00:00:00Z")];
    const base = { role: null, location: "", openToWork: false } as const;
    expect(filterDirectory(list, { ...base, sort: "projects" }).map((x) => x.username)).toEqual(["ben", "ana", "cy"]);
    expect(filterDirectory(list, { ...base, sort: "newest" }).map((x) => x.username)).toEqual(["cy", "ben", "ana"]);
  });
});
