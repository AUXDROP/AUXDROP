import { expect, test, type Page } from "@playwright/test";
import { PNG, signUp, wav } from "./helpers";

// Creator Pro perks on the local demo backend (demo gateway: Pro activates instantly, nothing charged).
async function publishQuick(page: Page, title: string) {
  await page.goto("/publish");
  await page.getByLabel("Main audio").setInputFiles({ name: "blip.wav", mimeType: "audio/wav", buffer: wav(2) });
  await page.getByLabel("Cover artwork").setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: PNG });
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Channel", { exact: true }).selectOption("ui_audio");
  await page.getByLabel("Human-Performed").check();
  await page.getByRole("button", { name: "Publish project" }).click();
  await expect(page).toHaveURL(/\/projects\//, { timeout: 15_000 });
}

test("free creators see an upsell; Pro creators get anonymous play counts and a Pro marker in search", async ({ page, browser }) => {
  const user = await signUp(page, "/publish");
  const title = `Pro Blip ${user.username.slice(-6)}`;
  await publishQuick(page, title);
  const projectUrl = page.url();

  // Free plan: the upsell, not the data.
  await page.goto("/account/analytics");
  await expect(page.getByTestId("analytics-upsell")).toBeVisible();
  await expect(page.getByTestId("analytics-page")).toHaveCount(0);

  // Own plays never count.
  await page.goto(projectUrl, { waitUntil: "domcontentloaded" });
  await page.getByTestId("detail-play").click();

  // Upgrade (demo gateway).
  await page.goto("/account/plan");
  await page.getByTestId("upgrade-month").click();
  await expect(page.getByTestId("plan-analytics-link")).toBeVisible({ timeout: 15_000 });

  // A visitor plays the project.
  const visitor = await browser.newContext();
  const v = await visitor.newPage();
  await v.goto(projectUrl, { waitUntil: "domcontentloaded" });
  const beacon = v.waitForRequest((r) => r.url().endsWith("/api/stats") && r.method() === "POST");
  await v.getByTestId("detail-play").click();
  await beacon;

  await expect(async () => {
    await page.goto("/account/analytics");
    await expect(page.getByTestId("analytics-page")).toBeVisible();
    await expect(page.getByTestId("analytics-total-play").getByTestId("analytics-total-value")).toHaveText("1");
  }).toPass({ timeout: 15_000 });
  const row = page.getByTestId("analytics-projects").getByTestId("analytics-row").filter({ hasText: title });
  await expect(row.locator('[data-metric="play"]')).toHaveText("1");
  await expect(row.getByTestId("sparkline")).toBeVisible();
  await expect(page.locator("main")).not.toContainText(user.email);

  // Priority placement shows a small Pro marker in search results.
  await v.goto(`/search?q=${encodeURIComponent(user.username)}&tab=creators`, { waitUntil: "domcontentloaded" });
  const hit = v.getByTestId("search-creator").filter({ hasText: user.username });
  await expect(hit.getByTestId("pro-marker")).toBeVisible();
  await visitor.close();
});
