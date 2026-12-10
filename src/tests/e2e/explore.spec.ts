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
  test("opens straight into a short intro, the filter strip, and the project grid (no hero wall)", async ({ page }) => {
    await page.goto("/");
    const filters = page.getByRole("navigation", { name: "Explore filters" });
    await expect(filters).toBeVisible();
    await expect(seedCards(page)).toHaveCount(10);

    // The first row of cards starts within the first screen.
    const firstCard = await page.getByTestId("project-card").first().boundingBox();
    const viewport = page.viewportSize()!;
    expect(firstCard!.y).toBeLessThan(viewport.height);

    await expect(page.getByTestId("explore-intro")).toContainText("A home for game audio.");
    await expect(page.getByTestId("explore-jobs")).toContainText("For studios");
    await expect(page.getByTestId("explore-jobs")).toContainText("For creators");
    await expect(page.getByRole("link", { name: /Find creators open to work/ })).toHaveAttribute("href", "/creators?open=1");

    // Cards show game credit and creator-declared specs at a glance.
    const glass = page.locator('[data-testid="project-card"]', { hasText: "Glass District (Dry / In-Game)" });
    await expect(glass.getByTestId("card-game-credit")).toContainText("Glass District · Northwall Interactive");
    await expect(glass.getByTestId("card-specs")).toContainText("Loops");
    await expect(glass.getByTestId("card-specs")).toContainText("48 kHz · 24-bit");
    await expect(glass.getByTestId("card-specs")).toContainText("FMOD Studio");
    await expect(page.getByText(/\bFREE\b/)).toHaveCount(0);

    // Primary nav (left rail on desktop, bottom tab bar on phones): Explore | Projects | Creators | Challenges.
    const nav = page.getByRole("navigation", { name: "Primary" });
    for (const name of ["Explore", "Projects", "Creators", "Challenges"]) {
      await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
    }
    await expect(nav.getByRole("link", { name: "Explore", exact: true })).toHaveAttribute("aria-current", "page");
    // Top bar: logo (visible copy), search, and auth actions.
    await expect(page.getByRole("link", { name: "AUXDROP home" })).toBeVisible();
    await expect(page.getByRole("banner").getByRole("link", { name: "Start Portfolio" })).toBeVisible();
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
    await page.goto("/?category=implementation");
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
    await page.getByTestId("filter-category-sfx").click();
    await expect(page).toHaveURL(/category=sfx/);
    await expect(seedCards(page)).toHaveCount(2);
    for (const cat of await page.getByTestId("project-card").evaluateAll((els) => els.map((e) => e.getAttribute("data-category")))) {
      expect(cat).toBe("sfx");
    }
    await expect(page.getByTestId("filter-category-sfx")).toHaveAttribute("aria-current", "page");

    await page.getByTestId("filter-sort-latest").click();
    await expect(page).toHaveURL(/sort=latest/);
    await expect(page).toHaveURL(/category=sfx/);
    await expect(seedCards(page).first()).toContainText("Hollow Creature Vocals");

    // Clicking the active channel clears it.
    await page.getByTestId("filter-category-sfx").click();
    await expect(seedCards(page)).toHaveCount(10);
  });

  test("?q= still narrows the Explore grid and shows an empty state", async ({ page }) => {
    await page.goto("/?q=destruction");
    await expect(page.getByTestId("project-card")).toHaveCount(1);
    await expect(page.getByTestId("search-summary")).toContainText("1 result");

    await page.goto("/?q=nothing-matches-this");
    await expect(page.getByTestId("empty-state")).toBeVisible();
    await page.getByRole("link", { name: "Clear filters" }).click();
    await expect(seedCards(page)).toHaveCount(10);
  });

  test("right rail shows real creators, creators open to work, and tags (wide screens)", async ({ page, isMobile }) => {
    test.skip(isMobile, "the rail stacks below the grid on phones");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const rail = page.getByTestId("explore-rail");
    await expect(rail.getByRole("heading", { name: "Featured Creators" })).toBeVisible();
    // Challenges moved off the home page; the rail points studios at people open to work instead.
    await expect(rail.getByTestId("brief-badge")).toHaveCount(0);
    await rail.getByTestId("rail-open-to-work").getByRole("link", { name: "View all →" }).click();
    await expect(page).toHaveURL(/\/creators\?open=1$/);
    await expect(page.getByTestId("open-to-work-filter")).toHaveAttribute("aria-current", "page");
  });

  test("/projects lists projects with category filters and a filter box", async ({ page }) => {
    await page.goto("/projects");
    await expect(page.getByRole("heading", { name: "Projects", level: 1 })).toBeVisible();
    await expect(seedCards(page)).toHaveCount(10);
    await page.getByTestId("filter-category-sfx").click();
    await expect(page).toHaveURL(/\/projects\?category=sfx/);
    await expect(seedCards(page)).toHaveCount(2);
    await page.getByLabel("Filter projects").fill("concrete");
    await page.getByLabel("Filter projects").press("Enter");
    await expect(page).toHaveURL(/q=concrete/);
    await expect(page).toHaveURL(/category=sfx/);
    await expect(page.getByTestId("project-card")).toHaveCount(1);
    await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Projects", exact: true })).toHaveAttribute("aria-current", "page");
  });

  test("About and Help pages are reachable from the site links", async ({ page, isMobile }) => {
    await page.goto("/");
    const links = isMobile ? page.getByRole("navigation", { name: "Site" }) : page.getByRole("navigation", { name: "Primary" });
    await links.getByRole("link", { name: "About" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("A home for game audio.");
    await page.goto("/");
    await links.getByRole("link", { name: "Help" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Help" })).toBeVisible();
    await expect(page.getByTestId("help-topics")).toContainText("25 MB");
  });

  test("/explore is an alias of the home feed", async ({ page }) => {
    await page.goto("/explore?category=foley");
    await expect(seedCards(page)).toHaveCount(1);
    await expect(seedCards(page)).toContainText("Gravel Footsteps");
  });

  test("health endpoint reports status without leaking secrets", async ({ request }) => {
    const res = await request.get("/api/health");
    expect(res.ok()).toBe(true);
    const body = await res.json();
    expect(body.status).toBe("ok");
    expect(JSON.stringify(body)).not.toMatch(/sb_|eyJ/);
  });
});
