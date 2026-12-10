import { expect, test } from "@playwright/test";

test.describe("Search (nav → /search)", () => {
  test("typo-tolerant search with Projects and Creators tabs", async ({ page, isMobile }) => {
    await page.goto("/");
    if (isMobile) {
      await page.getByTestId("nav-search-link").click();
      await expect(page).toHaveURL(/\/search$/);
      await page.locator("#page-search").fill("nightshfit");
      await page.locator("#page-search").press("Enter");
    } else {
      await page.locator("#nav-search").fill("nightshfit");
      await page.locator("#nav-search").press("Enter");
    }
    await expect(page).toHaveURL(/\/search\?q=nightshfit/);

    // Projects tab: the creator's work, despite the typo.
    await expect(page.getByTestId("search-tab-projects")).toHaveAttribute("aria-current", "page");
    const projects = page.getByTestId("search-projects");
    await expect(projects).toContainText("After Hours Tape");
    await expect(projects).toContainText("Neon Runner");

    // Creators tab.
    await page.getByTestId("search-tab-creators").click();
    await expect(page.getByTestId("search-creator").first()).toContainText("Nightshift");
    await page.getByTestId("search-creator").first().getByRole("link", { name: "Nightshift" }).click();
    await expect(page).toHaveURL(/\/u\/nightshift$/);
  });

  test("tag search ranks the best match first; no-match shows an empty state", async ({ page }) => {
    await page.goto("/search?q=destruction");
    await expect(page.getByTestId("search-projects").getByTestId("project-card").first()).toContainText("Concrete Bloom");
    await expect(page.getByTestId("search-projects")).not.toContainText("Drift");

    await page.goto("/search?q=zzqxjv");
    await expect(page.getByTestId("search-empty")).toBeVisible();
  });

  test("creator-only matches open the Creators tab", async ({ page }) => {
    await page.goto("/search?q=montreal");
    await expect(page.getByTestId("search-tab-creators")).toHaveAttribute("aria-current", "page");
    await expect(page.getByTestId("search-creator")).toContainText("Foleyform");
  });
});
