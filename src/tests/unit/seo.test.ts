import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { absoluteUrl, isIndexableDeployment, metaDescription, pageMetadata } from "@/lib/seo/metadata";
import { buildRobots, DISALLOWED_PATHS } from "@/lib/seo/robots";
import {
  challengeJsonLd,
  creatorJsonLd,
  isoDuration,
  projectJsonLd,
  websiteJsonLd,
} from "@/lib/seo/structured-data";
import { fromProjects } from "@/lib/seo/sitemap-data";
import { getLocalCreatorProfiles, getLocalProjectDetails, toExploreProject } from "@/lib/projects/local-source";
import type { Challenge } from "@/lib/types";

const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;

afterEach(() => vi.unstubAllEnvs());

describe("metadata helpers", () => {
  it("builds absolute URLs on the site origin", () => {
    expect(absoluteUrl("/projects/x", env({ NEXT_PUBLIC_SITE_URL: "https://auxdrop.com/" }))).toBe("https://auxdrop.com/projects/x");
  });

  it("indexes production only (and non-Vercel hosts)", () => {
    expect(isIndexableDeployment(env({ VERCEL_ENV: "production" }))).toBe(true);
    expect(isIndexableDeployment(env({ VERCEL_ENV: "preview" }))).toBe(false);
    expect(isIndexableDeployment(env({}))).toBe(true);
  });

  it("collapses whitespace and cuts long descriptions on a word", () => {
    expect(metaDescription("  a\n\n b ")).toBe("a b");
    expect(metaDescription("")).toBeUndefined();
    const long = metaDescription("word ".repeat(80))!;
    expect(long.length).toBeLessThanOrEqual(160);
    expect(long.endsWith("word…")).toBe(true);
  });

  it("sets canonical, Open Graph, and Twitter card per page", () => {
    const m = pageMetadata({ title: "Hello", description: "D", path: "/projects/hello", type: "music.song" });
    expect(m.alternates?.canonical).toBe("/projects/hello");
    expect(m.openGraph).toMatchObject({ title: "Hello · AUXDROP", url: "/projects/hello", siteName: "AUXDROP", type: "music.song" });
    expect(m.twitter).toMatchObject({ card: "summary_large_image", title: "Hello · AUXDROP" });
    expect(m.robots).toBeUndefined();
    expect(pageMetadata({ title: "x", path: "/x", noindex: true }).robots).toMatchObject({ index: false });
  });
});

describe("robots.txt", () => {
  it("blocks private areas and points at the sitemap in production", () => {
    const r = buildRobots(env({ VERCEL_ENV: "production", NEXT_PUBLIC_SITE_URL: "https://auxdrop.com" }));
    const rule = Array.isArray(r.rules) ? r.rules[0]! : r.rules;
    expect(rule.disallow).toEqual(DISALLOWED_PATHS);
    for (const p of ["/admin", "/account", "/api/", "/auth", "/publish"]) expect(DISALLOWED_PATHS).toContain(p);
    expect(r.sitemap).toBe("https://auxdrop.com/sitemap.xml");
  });

  it("blocks everything on Preview deployments", () => {
    const r = buildRobots(env({ VERCEL_ENV: "preview", VERCEL_URL: "x.vercel.app" }));
    const rule = Array.isArray(r.rules) ? r.rules[0]! : r.rules;
    expect(rule.disallow).toBe("/");
    expect(r.sitemap).toBeUndefined();
  });
});

describe("structured data", () => {
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://auxdrop.com"));
  const project = getLocalProjectDetails(false).find((p) => p.slug === "after-hours-tape")!;

  it("formats ISO 8601 durations", () => {
    expect(isoDuration(205)).toBe("PT3M25S");
    expect(isoDuration(3600)).toBe("PT1H");
    expect(isoDuration(45)).toBe("PT45S");
    expect(isoDuration(0)).toBeUndefined();
  });

  it("describes the site with a search action", () => {
    const w = websiteJsonLd() as { potentialAction: { target: { urlTemplate: string } } };
    expect(w.potentialAction.target.urlTemplate).toBe("https://auxdrop.com/search?q={search_term_string}");
  });

  it("describes a project as a MusicRecording by its creator, without engagement numbers", () => {
    const ld = projectJsonLd(project);
    expect(ld).toMatchObject({
      "@type": "MusicRecording",
      name: project.title,
      url: "https://auxdrop.com/projects/after-hours-tape",
      byArtist: { "@type": "Person", url: `https://auxdrop.com/u/${project.creator.username}` },
    });
    expect(String(ld.image)).toMatch(/^https:\/\/auxdrop\.com\/seed\//);
    expect(String(ld.duration)).toMatch(/^PT/);
    const json = JSON.stringify(ld);
    expect(json).not.toMatch(/interactionStatistic|playCount|userInteractionCount|aggregateRating/);
  });

  it("describes a creator profile as a ProfilePage about a Person", () => {
    const profile = getLocalCreatorProfiles(false).find((c) => c.username === "nightshift")!;
    const projects = getLocalProjectDetails(false).filter((p) => p.creator.id === profile.id).map(toExploreProject);
    const ld = creatorJsonLd(profile, projects) as { mainEntity: Record<string, unknown>; hasPart: unknown[] };
    expect(ld.mainEntity).toMatchObject({ "@type": "Person", name: profile.displayName, alternateName: "@nightshift" });
    expect(ld.hasPart.length).toBe(projects.length);
  });

  it("describes a challenge as an online Event, with no 'free' or price claims", () => {
    const c: Challenge = {
      id: "x", slug: "flip", title: "Flip", prompt: "Flip it.", rules: "", category: "game_music", coverImageUrl: null,
      startsAt: "2026-12-01T00:00:00Z", endsAt: "2026-12-20T00:00:00Z", allowPortfolioPromotion: true, entryCount: 3,
    };
    const ld = challengeJsonLd(c);
    expect(ld).not.toHaveProperty("isAccessibleForFree");
    expect(ld).not.toHaveProperty("offers");
    expect(ld).toMatchObject({
      "@type": "Event",
      startDate: c.startsAt,
      endDate: c.endsAt,
      eventAttendanceMode: "https://schema.org/OnlineEventAttendanceMode",
    });
  });
});

describe("sitemap data", () => {
  it("lists creators once, with their latest project date", () => {
    const d = fromProjects(
      [
        { slug: "a", updatedAt: "2026-12-01T00:00:00Z", username: "x" },
        { slug: "b", updatedAt: "2026-12-05T00:00:00Z", username: "x" },
        { slug: "c", updatedAt: "2026-12-02T00:00:00Z", username: "y" },
      ],
      [],
    );
    expect(d.projects.map((p) => p.slug)).toEqual(["a", "b", "c"]);
    expect(d.creators).toEqual([
      { username: "x", updatedAt: "2026-12-05T00:00:00Z" },
      { username: "y", updatedAt: "2026-12-02T00:00:00Z" },
    ]);
  });
});
