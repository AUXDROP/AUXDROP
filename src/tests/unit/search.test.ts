import { describe, expect, it } from "vitest";
import { normalizeQuery, scoreFields, trigrams, wordSimilarity } from "@/lib/search/fuzzy";
import { searchLocal } from "@/lib/search/queries";
import { getLocalCreatorProfiles, getLocalProjectDetails, toExploreProject } from "@/lib/projects/local-source";

const projects = getLocalProjectDetails(false).map(toExploreProject);
const creators = getLocalCreatorProfiles(false);
const run = (q: string) => searchLocal(q, projects, creators);

describe("fuzzy matching (mirrors pg_trgm in search_catalog)", () => {
  it("builds pg_trgm-style padded trigrams per word", () => {
    expect([...trigrams("Cat")]).toEqual(["  c", " ca", "cat", "at "]);
    expect(trigrams("a-b").size).toBe(4); // two one-letter words: "  a", " a ", "  b", " b "
  });

  it("scores typos close to the real word", () => {
    expect(wordSimilarity("nightshfit", "nightshift")).toBeGreaterThan(0.6);
    expect(wordSimilarity("drill", "drift ambience study")).toBeLessThanOrEqual(0.5);
  });

  it("treats substring hits as full-weight matches and ignores 1-char queries", () => {
    expect(scoreFields("bloom", [["Concrete Bloom", 1]])).toBe(1);
    expect(scoreFields("b", [["Concrete Bloom", 1]])).toBe(0);
    expect(normalizeQuery("  LoFi  ")).toBe("lofi");
  });
});

describe("search across projects and creators", () => {
  it("finds a creator and their projects from a misspelled name", () => {
    const r = run("nightshfit");
    expect(r.creators.map((c) => c.item.username)).toContain("nightshift");
    expect(r.projects.map((p) => p.item.slug)).toEqual(expect.arrayContaining(["after-hours-tape", "neon-runner"]));
  });

  it("matches genres and titles, best match first", () => {
    const r = run("drill");
    expect(r.projects[0]!.item.slug).toBe("concrete-bloom");
    expect(r.projects.map((p) => p.item.slug)).not.toContain("drift-ambience-study");
  });

  it("matches creators by role and location", () => {
    expect(run("composer").creators.map((c) => c.item.username)).toEqual(expect.arrayContaining(["arcscore", "foleyform"]));
    expect(run("austin").creators.map((c) => c.item.username)).toEqual(["lena.mixes"]);
  });

  it("returns nothing for gibberish", () => {
    const r = run("zzqxj");
    expect(r.projects).toHaveLength(0);
    expect(r.creators).toHaveLength(0);
  });
});
