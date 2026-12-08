import { describe, expect, it } from "vitest";
import { filterAndSortProjects, hasComparison, orderedSources } from "@/lib/projects/explore";
import { getSeedExploreProjects } from "@/lib/seed/to-explore";
import { exploreHref } from "@/components/explore/filter-links";

const all = getSeedExploreProjects();
const base = { sort: "trending", category: null, q: "" } as const;

describe("filterAndSortProjects", () => {
  it("trending orders by plays, latest by date", () => {
    const trending = filterAndSortProjects(all, base);
    expect(trending[0]!.slug).toBe("northern-gate-cue");
    const latest = filterAndSortProjects(all, { ...base, sort: "latest" });
    expect(latest[0]!.slug).toBe("neon-runner");
    for (let i = 1; i < latest.length; i++) {
      expect(latest[i - 1]!.createdAt >= latest[i]!.createdAt).toBe(true);
    }
  });

  it("filters by category", () => {
    const r = filterAndSortProjects(all, { ...base, category: "sound_design" });
    expect(r.map((p) => p.slug).sort()).toEqual(["drift-ambience-study", "reactor-ui-pack"]);
  });

  it("searches title, creator, and genre case-insensitively", () => {
    expect(filterAndSortProjects(all, { ...base, q: "NEON" }).map((p) => p.slug)).toEqual(["neon-runner"]);
    expect(filterAndSortProjects(all, { ...base, q: "foleyform" })).toHaveLength(2);
    expect(filterAndSortProjects(all, { ...base, q: "drill" }).map((p) => p.slug)).toEqual(["concrete-bloom"]);
    expect(filterAndSortProjects(all, { ...base, q: "zzz" })).toHaveLength(0);
  });

  it("does not mutate the input", () => {
    const copy = all.map((p) => p.id);
    filterAndSortProjects(all, { ...base, sort: "latest" });
    expect(all.map((p) => p.id)).toEqual(copy);
  });
});

describe("audio source helpers", () => {
  it("orders primary, then A, then B and detects A/B pairs", () => {
    const s = orderedSources([{ variant: "comparison_b" }, { variant: "primary" }, { variant: "comparison_a" }]);
    expect(s.map((x) => x.variant)).toEqual(["primary", "comparison_a", "comparison_b"]);
    expect(hasComparison(s)).toBe(true);
    expect(hasComparison([{ variant: "primary" }])).toBe(false);
  });
});

describe("exploreHref", () => {
  it("omits defaults and keeps other params", () => {
    expect(exploreHref(base, {})).toBe("/");
    expect(exploreHref({ ...base, q: "lofi" }, { category: "vocals" })).toBe("/?category=vocals&q=lofi");
    expect(exploreHref({ ...base, category: "vocals" }, { sort: "latest" })).toBe("/?sort=latest&category=vocals");
    expect(exploreHref(base, { category: "vocals" }, "/projects")).toBe("/projects?category=vocals");
    expect(exploreHref(base, {}, "/projects")).toBe("/projects");
  });
});
