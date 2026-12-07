import { expect, test, type Browser } from "@playwright/test";
import { signUp, uniqueUser } from "./helpers";

/** Signs up a fresh user in its own browser context. */
async function newUser(browser: Browser, prefix: string, next = "/account") {
  const context = await browser.newContext();
  const page = await context.newPage();
  const user = await signUp(page, next, uniqueUser(prefix));
  return { context, page, user };
}

test.describe("reporting", () => {
  test("signed-out visitors are asked to sign in and come back", async ({ page }) => {
    await page.goto("/projects/after-hours-tape");
    await page.getByTestId("report-button").click();
    const dialog = page.getByTestId("report-dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByText("Spam", { exact: true }).click();
    await dialog.getByTestId("report-submit").click();
    await expect(dialog.getByTestId("report-signin")).toHaveAttribute("href", "/auth?next=%2Fprojects%2Fafter-hours-tape");
  });

  test("a signed-in user reports a project once; a second report is refused", async ({ page }) => {
    await signUp(page, "/projects/after-hours-tape");
    await page.getByTestId("report-button").click();
    const dialog = page.getByTestId("report-dialog");
    await dialog.getByTestId("report-submit").click();
    await expect(dialog.getByTestId("report-error")).toHaveText("Pick a reason");

    await dialog.getByText("Something else", { exact: true }).click();
    await dialog.getByTestId("report-submit").click();
    await expect(dialog.getByTestId("report-error")).toContainText("at least 10 characters");

    await dialog.getByText("Copyright", { exact: true }).click();
    await dialog.getByLabel(/Details/).fill("This uses my drum loop from 2024 without permission.");
    await dialog.getByTestId("report-submit").click();
    await expect(dialog.getByTestId("report-sent")).toBeVisible();
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(dialog).toBeHidden();

    await page.getByTestId("report-button").click();
    await dialog.getByText("Spam", { exact: true }).click();
    await dialog.getByTestId("report-submit").click();
    await expect(dialog.getByTestId("report-error")).toContainText("already reported");
  });

  test("challenge entries and profiles have a report button; your own profile doesn't", async ({ page }) => {
    await page.goto("/challenges/flip-the-rhodes");
    const card = page.getByTestId("entries-grid").getByTestId("entry-card").first();
    await card.getByTestId("report-button").click();
    const dialog = card.getByTestId("report-dialog");
    await expect(dialog).toContainText("Report this challenge entry");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();

    await page.goto("/u/nightshift");
    await expect(page.getByRole("button", { name: "Report profile" })).toBeVisible();
    const me = await signUp(page, "/account");
    await page.goto(`/u/${me.username}`);
    await expect(page.getByTestId("edit-profile")).toBeVisible();
    await expect(page.getByRole("button", { name: "Report profile" })).toHaveCount(0);
  });
});

test.describe("admin area", () => {
  test("is hidden from signed-out visitors and non-admins", async ({ page }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/auth\?next=%2Fadmin$/);
    await signUp(page, "/account");
    await expect(page.getByTestId("admin-link")).toHaveCount(0);
    const res = await page.goto("/admin");
    expect(res?.status()).toBe(404);
    expect((await page.goto("/admin/challenges/new"))?.status()).toBe(404);
  });

  test("an admin reviews a report, hides the profile, and unhides it", async ({ browser }) => {
    const victim = await newUser(browser, "e2evictim");
    await victim.context.close();
    const admin = await newUser(browser, "e2eadmin");
    const page = admin.page;

    await expect(page.getByTestId("admin-link")).toBeVisible();
    await page.goto(`/u/${victim.user.username}`);
    await page.getByTestId("report-button").click();
    await page.getByTestId("report-dialog").getByText("Spam", { exact: true }).click();
    await page.getByTestId("report-dialog").getByLabel(/Details/).fill("Posting the same ad on every page.");
    await page.getByTestId("report-submit").click();
    await expect(page.getByTestId("report-sent")).toBeVisible();

    await page.goto("/admin");
    const card = page.getByTestId("report-card").filter({ hasText: `@${victim.user.username}` });
    await expect(card).toHaveAttribute("data-status", "open");
    await expect(card.getByTestId("report-details")).toHaveText("Posting the same ad on every page.");

    await card.getByTestId("mark-reviewing").click();
    await page.getByRole("link", { name: "Reviewing", exact: true }).click();
    const reviewing = page.getByTestId("report-card").filter({ hasText: `@${victim.user.username}` });
    await expect(reviewing).toHaveAttribute("data-status", "reviewing");

    await reviewing.getByTestId("hide-content").click();
    await expect(reviewing).toHaveCount(0); // hiding resolves the report
    expect((await page.goto(`/u/${victim.user.username}`))?.status()).toBe(404);

    await page.goto("/admin?status=resolved");
    const resolved = page.getByTestId("report-card").filter({ hasText: `@${victim.user.username}` });
    await expect(resolved.getByTestId("target-hidden")).toBeVisible();
    await resolved.getByTestId("unhide-content").click();
    await expect(resolved.getByTestId("target-hidden")).toHaveCount(0);
    expect((await page.goto(`/u/${victim.user.username}`))?.status()).toBe(200);
    await admin.context.close();
  });

  test("an admin creates, edits, and deletes a challenge", async ({ browser }) => {
    const { context, page, user } = await newUser(browser, "e2eadmin");
    const title = `Admin Test ${user.username.slice(-6)}`;

    await page.goto("/admin/challenges");
    await page.getByTestId("new-challenge").click();
    const form = page.getByTestId("challenge-form");
    await form.getByLabel("Title").fill(title);
    await form.getByLabel("Prompt").fill("Make a loop from one field recording.");
    await form.getByLabel("Channel (where portfolio entries land)").selectOption("sound_design");
    await expect(form.getByLabel("Opens")).not.toHaveValue("");
    await form.getByLabel("Closes").fill("2030-01-01T12:00");
    await form.getByTestId("save-challenge").click();

    await expect(page).toHaveURL(/\/admin\/challenges$/);
    const row = page.getByTestId("admin-challenge-row").filter({ hasText: title });
    await expect(row).toContainText("Sound Design");
    await expect(row.getByTestId("challenge-status")).toHaveText("Open");

    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    await page.goto(`/challenges/${slug}`);
    await expect(page.getByTestId("challenge-detail")).toHaveAttribute("data-status", "open");
    await expect(page.getByRole("heading", { name: title })).toBeVisible();

    await page.goto("/admin/challenges");
    await row.getByTestId("edit-challenge").click();
    await form.getByLabel("Title").fill(`${title} v2`);
    await form.getByTestId("save-challenge").click();
    await expect(page.getByTestId("admin-challenge-row").filter({ hasText: `${title} v2` })).toBeVisible();

    await page.getByTestId("admin-challenge-row").filter({ hasText: `${title} v2` }).getByTestId("edit-challenge").click();
    await form.getByTestId("delete-challenge").click();
    await expect(form.getByTestId("delete-challenge")).toHaveText("Tap again to delete");
    await form.getByTestId("delete-challenge").click();
    await expect(page).toHaveURL(/\/admin\/challenges$/);
    await expect(page.getByTestId("admin-challenge-row").filter({ hasText: title })).toHaveCount(0);
    expect((await page.goto(`/challenges/${slug}`))?.status()).toBe(404);
    await context.close();
  });
});
