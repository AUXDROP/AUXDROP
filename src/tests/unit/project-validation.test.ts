import { describe, expect, it } from "vitest";
import { parseExploreParams, projectInputSchema, slugify } from "@/lib/validation/project";

describe("slugify", () => {
  it("creates URL-safe slugs", () => {
    expect(slugify("Glass District (Before / After)")).toBe("glass-district-before-after");
    expect(slugify("Beyoncé & Café")).toBe("beyonce-and-cafe");
    expect(slugify("!!!")).toBe("project");
    expect(slugify("Neon Runner", "a1b2")).toBe("neon-runner-a1b2");
    expect(slugify("x".repeat(100)).length).toBeLessThanOrEqual(60);
  });
});

describe("projectInputSchema", () => {
  const base = { title: "Track", category: "session", aiDisclosure: "Human-Performed" } as const;

  it("accepts a minimal valid project and applies defaults", () => {
    const r = projectInputSchema.parse(base);
    expect(r).toMatchObject({ genres: [], bpm: null, externalUrl: null, credits: [] });
  });

  it("only accepts the three AI disclosure labels", () => {
    for (const ai of ["Human-Performed", "AI-Assisted", "AI-Generated"]) {
      expect(projectInputSchema.safeParse({ ...base, aiDisclosure: ai }).success).toBe(true);
    }
    expect(projectInputSchema.safeParse({ ...base, aiDisclosure: "Mostly human" }).success).toBe(false);
  });

  it("requires https external links and sane BPM", () => {
    expect(projectInputSchema.safeParse({ ...base, externalUrl: "http://x.com" }).success).toBe(false);
    expect(projectInputSchema.safeParse({ ...base, externalUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(projectInputSchema.safeParse({ ...base, externalUrl: "https://bandcamp.com/x" }).success).toBe(true);
    expect(projectInputSchema.safeParse({ ...base, bpm: 900 }).success).toBe(false);
  });
});

describe("parseExploreParams", () => {
  it("defaults to trending with no filters", () => {
    expect(parseExploreParams({})).toEqual({ sort: "trending", category: null, q: "" });
  });
  it("reads valid params and ignores invalid ones", () => {
    expect(parseExploreParams({ sort: "latest", category: "vocals", q: "  soul " })).toEqual({
      sort: "latest",
      category: "vocals",
      q: "soul",
    });
    expect(parseExploreParams({ sort: "random", category: "polka", q: ["a", "b"] })).toEqual({
      sort: "trending",
      category: null,
      q: "a",
    });
  });
});
