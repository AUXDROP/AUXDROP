import { expect, test } from "@playwright/test";

const jsonLd = async (page: import("@playwright/test").Page) =>
  (await page.locator('script[type="application/ld+json"]').allTextContents()).flatMap((t) => {
    const v = JSON.parse(t);
    return Array.isArray(v) ? v : [v];
  });

test.describe("SEO", () => {
  test("home has a title, description, canonical, social tags, and site JSON-LD", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/AUXDROP/);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /music/i);
    expect(new URL((await page.locator('link[rel="canonical"]').getAttribute("href"))!).pathname).toBe("/");
    await expect(page.locator('meta[property="og:image"]').first()).toHaveAttribute("content", /opengraph-image/);
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
    await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
    const types = (await jsonLd(page)).map((d) => d["@type"]);
    expect(types).toEqual(expect.arrayContaining(["WebSite", "Organization"]));
  });

  test("/explore points its canonical at the home page", async ({ page }) => {
    await page.goto("/explore");
    const href = await page.locator('link[rel="canonical"]').getAttribute("href");
    expect(new URL(href!).pathname).toBe("/");
  });

  test("project page: own title, canonical, generated share image, MusicRecording JSON-LD", async ({ page, request }) => {
    await page.goto("/projects/after-hours-tape");
    await expect(page).toHaveTitle(/After Hours Tape by .* · AUXDROP/i);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/projects\/after-hours-tape$/);
    await expect(page.locator('meta[property="og:type"]')).toHaveAttribute("content", "music.song");
    const og = await page.locator('meta[property="og:image"]').first().getAttribute("content");
    expect(og).toMatch(/\/projects\/after-hours-tape\/opengraph-image/);
    const img = await request.get(new URL(og!).pathname + new URL(og!).search);
    expect(img.status()).toBe(200);
    expect(img.headers()["content-type"]).toBe("image/png");
    const rec = (await jsonLd(page)).find((d) => d["@type"] === "MusicRecording");
    expect(rec?.name).toBe("After Hours Tape");
    expect(rec?.byArtist?.["@type"]).toBe("Person");
  });

  test("creator and challenge pages carry their own structured data", async ({ page, request }) => {
    await page.goto("/u/nightshift");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/u\/nightshift$/);
    expect((await jsonLd(page)).some((d) => d["@type"] === "ProfilePage")).toBe(true);
    expect((await request.get("/u/nightshift/opengraph-image")).status()).toBe(200);

    await page.goto("/challenges/cozy-farm-ui-set");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/challenges\/cozy-farm-ui-set$/);
    expect((await jsonLd(page)).some((d) => d["@type"] === "Event" && d.isAccessibleForFree === true)).toBe(true);
    expect((await request.get("/challenges/cozy-farm-ui-set/opengraph-image")).status()).toBe(200);
  });

  test("private pages are noindex", async ({ page }) => {
    for (const path of ["/auth", "/search?q=night"]) {
      await page.goto(path);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    }
  });

  test("robots.txt and sitemap.xml", async ({ request }) => {
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toMatch(/Disallow: \/admin/);
    expect(robots).toMatch(/Disallow: \/account/);
    expect(robots).toMatch(/Sitemap: .*\/sitemap\.xml/);

    const res = await request.get("/sitemap.xml");
    expect(res.status()).toBe(200);
    const xml = await res.text();
    for (const loc of ["/projects/after-hours-tape</loc>", "/u/nightshift</loc>", "/challenges/cozy-farm-ui-set</loc>", "/about</loc>"]) {
      expect(xml).toContain(loc);
    }
    expect(xml).not.toMatch(/\/admin|\/account|\/auth/);
  });
});
