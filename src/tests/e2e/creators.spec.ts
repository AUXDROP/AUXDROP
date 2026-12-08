import { expect, test } from "@playwright/test";
import { PNG, signUp } from "./helpers";

const seedCreatorCards = (page: import("@playwright/test").Page) =>
  page.locator('[data-testid="creator-card"]').filter({ has: page.locator('a[href^="/u/"]') });

test.describe("/creators", () => {
  test("lists creators, filters by role and location, and sorts", async ({ page }) => {
    await page.goto("/creators");
    await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Creators", exact: true })).toBeVisible();
    await expect(page.locator('[data-username="lena.mixes"]')).toBeVisible();

    // Role filter
    await page.getByTestId("role-filter-composer").click();
    await expect(page).toHaveURL(/role=composer/);
    await expect(page.locator('[data-username="arcscore"]')).toBeVisible();
    await expect(page.locator('[data-username="foleyform"]')).toBeVisible();
    await expect(page.locator('[data-username="lena.mixes"]')).toHaveCount(0);

    // Location filter keeps the role
    await page.getByRole("textbox", { name: "Location" }).fill("london");
    await page.getByRole("button", { name: "Filter" }).click();
    await expect(page).toHaveURL(/role=composer.*location=london|location=london.*role=composer/);
    await expect(seedCreatorCards(page)).toHaveCount(1);
    await expect(page.locator('[data-username="arcscore"]')).toContainText("London, UK");

    // Sort: most projects puts a 2-project creator ahead of a 1-project one.
    await page.goto("/creators");
    const order = await page.getByTestId("creator-card").evaluateAll((els) => els.map((e) => e.getAttribute("data-username")));
    expect(order.indexOf("lena.mixes")).toBeLessThan(order.indexOf("mira.vox"));
    await page.getByTestId("creator-sort-newest").click();
    await expect(page).toHaveURL(/sort=newest/);
    await expect(page.getByTestId("creator-sort-newest")).toHaveAttribute("aria-current", "page");
  });

  test("profile editor updates avatar, banner, roles, bio, location, and links", async ({ page }) => {
    const user = await signUp(page, "/account/profile");
    const loc = `Testville ${user.username.slice(-5)}`;
    await page.getByLabel("Display name").fill(`${user.displayName} Beats`);
    await expect(page.getByTestId("preview-name")).toHaveText(`${user.displayName} Beats`);
    await page.getByLabel("Bio").fill("Lo-fi producer and mix engineer.");
    await page.getByLabel("Location").fill(loc);
    await page.getByText("Producer", { exact: true }).click();
    await page.getByText("Mixing Engineer", { exact: true }).click();
    await page.getByLabel("Avatar", { exact: true }).setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PNG });
    await page.getByLabel("Banner", { exact: true }).setInputFiles({ name: "banner.png", mimeType: "image/png", buffer: PNG });
    await page.getByRole("button", { name: "+ Add link" }).click();
    await page.getByLabel("Profile link 1 label").fill("Bandcamp");
    await page.getByLabel("Profile link 1 URL").fill("https://example.bandcamp.com");
    await page.getByRole("button", { name: "Save profile" }).click();

    await expect(page).toHaveURL(new RegExp(`/u/${user.username}$`), { timeout: 15_000 });
    await expect(page.getByRole("heading", { level: 1, name: `${user.displayName} Beats` })).toBeVisible();
    await expect(page.getByTestId("profile-bio")).toHaveText("Lo-fi producer and mix engineer.");
    await expect(page.getByTestId("profile-location")).toContainText(loc);
    await expect(page.getByRole("list", { name: "Roles" })).toContainText("Mixing Engineer");
    await expect(page.getByTestId("profile-banner").locator("img")).toHaveAttribute("src", /project-artwork/);
    await expect(page.getByTestId("avatar").first().locator("img")).toHaveAttribute("src", /project-artwork/);
    await expect(page.getByRole("link", { name: "Bandcamp ↗" })).toHaveAttribute("href", "https://example.bandcamp.com");

    // Shows up in the directory with the new role + location.
    await page.goto(`/creators?role=mixing_engineer&location=${encodeURIComponent(loc)}`);
    await expect(page.getByTestId("creator-card")).toHaveCount(1);
    await expect(page.getByTestId("creator-card")).toContainText(`${user.displayName} Beats`);

    // Rejects an http link with a clear message.
    await page.goto("/account/profile");
    await page.getByLabel("Profile link 1 URL").fill("http://insecure.example");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByText("Links must use https://")).toBeVisible();
  });

  test("profile editor requires sign-in", async ({ page }) => {
    await page.goto("/account/profile");
    await expect(page).toHaveURL(/\/auth\?next=%2Faccount%2Fprofile/);
  });
});
