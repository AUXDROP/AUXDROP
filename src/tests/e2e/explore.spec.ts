import { expect, test, type Page } from "@playwright/test";

const audioState = (page: Page) =>
  page.getByTestId("audio-engine").evaluate((el) => {
    const a = el as HTMLAudioElement;
    return { src: a.getAttribute("src"), paused: a.paused, time: a.currentTime, count: document.querySelectorAll("audio").length };
  });

// Other specs publish projects into the shared local demo server, so count
// only the built-in seed projects where an exact total matters.
const seedCards = (page: Page) => page.locator('[data-testid="project-card"][data-project-id^="00000000-0000-4000-b000"]');

test.describe("Explore", () => {
  test("opens straight into the filter strip and project grid (no hero wall)", async ({ page }) => {
    await page.goto("/");
    const filters = page.getByRole("navigation", { name: "Explore filters" });
    await expect(filters).toBeVisible();
    await expect(seedCards(page)).toHaveCount(10);

    // First row of cards is above the fold.
    const firstCard = await page.getByTestId("project-card").first().boundingBox();
    const viewport = page.viewportSize()!;
    expect(firstCard!.y).toBeLessThan(viewport.height * 0.5);

    // Shared top nav: logo, built sections only, auth actions.
    const nav = page.getByRole("navigation", { name: "Primary" });
    await expect(nav.getByRole("link", { name: "AUXDROP home" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Explore", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Challenges" })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Start Portfolio" })).toBeVisible();
  });

  test("uses the dark brand palette", async ({ page }) => {
    await page.goto("/");
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bg).toBe("rgb(9, 9, 11)");
    const cardBg = await page.getByTestId("project-card").first().evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(cardBg).toBe("rgb(24, 24, 27)");
  });

  test("plays inline and only one stream at a time", async ({ page }) => {
    await page.goto("/");
    const buttons = page.getByTestId("play-button");

    await buttons.nth(0).click();
    await expect(buttons.nth(0)).toHaveAttribute("data-state", "playing");
    await expect.poll(async () => (await audioState(page)).time).toBeGreaterThan(0.2);
    const first = await audioState(page);
    expect(first.paused).toBe(false);

    await buttons.nth(2).click();
    await expect(buttons.nth(2)).toHaveAttribute("data-state", "playing");
    await expect(buttons.nth(0)).toHaveAttribute("data-state", "idle");
    const second = await audioState(page);
    expect(second.src).not.toBe(first.src);
    expect(second.count).toBe(1);
    await expect(page.locator('[data-testid="play-button"][data-state="playing"]')).toHaveCount(1);
    await expect.poll(async () => (await audioState(page)).paused).toBe(false);

    // Pause from the card.
    await buttons.nth(2).click();
    await expect(buttons.nth(2)).toHaveAttribute("data-state", "paused");
    await expect.poll(async () => (await audioState(page)).paused).toBe(true);
  });

  test("A/B comparison switches source without starting a second stream", async ({ page }) => {
    await page.goto("/?category=mixing_mastering");
    await page.getByTestId("play-button").first().click();
    await expect(page.getByTestId("ab-A")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await audioState(page)).time).toBeGreaterThan(0.5);

    await page.getByTestId("ab-B").click();
    await expect(page.getByTestId("ab-B")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await audioState(page)).src).toContain("comparison_b");
    const s = await audioState(page);
    expect(s.count).toBe(1);
    // Resumed near the same point rather than restarting from zero.
    await expect.poll(async () => (await audioState(page)).time).toBeGreaterThan(0.4);
    await expect.poll(async () => (await audioState(page)).paused).toBe(false);
  });

  test("category filter and sort update the grid and URL", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("filter-category-sound_design").click();
    await expect(page).toHaveURL(/category=sound_design/);
    await expect(page.getByTestId("project-card")).toHaveCount(2);
    for (const cat of await page.getByTestId("project-card").evaluateAll((els) => els.map((e) => e.getAttribute("data-category")))) {
      expect(cat).toBe("sound_design");
    }
    await expect(page.getByTestId("filter-category-sound_design")).toHaveAttribute("aria-current", "page");

    await page.getByTestId("filter-sort-latest").click();
    await expect(page).toHaveURL(/sort=latest/);
    await expect(page).toHaveURL(/category=sound_design/);
    await expect(page.getByTestId("project-card").first()).toContainText("Reactor UI Pack");

    // Clicking the active channel clears it.
    await page.getByTestId("filter-category-sound_design").click();
    await expect(seedCards(page)).toHaveCount(10);
  });

  test("search narrows results and shows an empty state", async ({ page, isMobile }) => {
    await page.goto("/");
    const box = page.locator(isMobile ? "#mobile-search" : "#nav-search");
    await box.fill("drill");
    await box.press("Enter");
    await expect(page).toHaveURL(/q=drill/);
    await expect(page.getByTestId("project-card")).toHaveCount(1);
    await expect(page.getByTestId("search-summary")).toContainText("1 result");

    await page.goto("/?q=nothing-matches-this");
    await expect(page.getByTestId("empty-state")).toBeVisible();
    await page.getByRole("link", { name: "Clear filters" }).click();
    await expect(seedCards(page)).toHaveCount(10);
  });

  test("/explore is an alias of the home feed", async ({ page }) => {
    await page.goto("/explore?category=vocals");
    await expect(page.getByTestId("project-card")).toHaveCount(1);
  });

  test("health endpoint reports status without leaking secrets", async ({ request }) => {
    const res = await request.get("/api/health");
    expect(res.ok()).toBe(true);
    const body = await res.json();
    expect(body.status).toBe("ok");
    expect(JSON.stringify(body)).not.toMatch(/sb_|eyJ/);
  });
});
