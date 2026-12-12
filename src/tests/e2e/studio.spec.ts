import { expect, test } from "@playwright/test";
import { signUp, uniqueUser } from "./helpers";

// AUXDROP Studio on the local demo backend (demo gateway: Studio activates instantly, nothing charged).
test("a studio upgrades, shortlists a creator with a note, saves a search, and creators see the Studio marker", async ({ page, browser }) => {
  // A creator who is open to work.
  const creatorCtx = await browser.newContext();
  const creatorPage = await creatorCtx.newPage();
  const creator = await signUp(creatorPage, "/account/profile", uniqueUser("e2esc"));
  await creatorPage.getByLabel("Open to work").check();
  await creatorPage.getByRole("button", { name: "Save profile" }).click();
  await expect(creatorPage).toHaveURL(new RegExp(`/u/${creator.username}`));

  // A studio on the free plan: no Shortlist button, no save-search, perks listed.
  const studio = await signUp(page, `/u/${creator.username}`, uniqueUser("e2esd"));
  await expect(page.getByTestId("shortlist-button")).toHaveCount(0);
  await page.goto("/account/studio");
  await expect(page.getByTestId("studio-plan-card")).toContainText("$49 / month");
  await expect(page.getByTestId("studio-shortlist")).toContainText("come with AUXDROP Studio");

  // Upgrade (demo gateway).
  await page.getByTestId("upgrade-studio").click();
  await expect(page.getByTestId("studio-plan-card")).toContainText("You're on AUXDROP Studio", { timeout: 15_000 });

  // Shortlist the creator, then add a private note.
  await page.goto(`/u/${creator.username}`);
  await expect(page.getByTestId("studio-marker")).toHaveCount(0); // the creator isn't a Studio member
  await page.getByTestId("shortlist-button").click();
  await expect(page.getByTestId("shortlist-button")).toHaveText("Shortlisted");
  await page.goto("/account/studio");
  const row = page.getByTestId("shortlist-row").filter({ hasText: creator.username });
  await expect(row).toBeVisible();
  await row.getByTestId("shortlist-note").fill("Strong UI foley, ask about rates");
  await row.getByTestId("shortlist-note-save").click();
  await expect(row.getByRole("status")).toHaveText("Saved");

  // Save a creator search; it links back with the same filters.
  await page.goto("/creators?open=1&role=sound_designer");
  await page.getByTestId("save-search").click();
  await page.getByTestId("save-search-name").fill("Open sound designers");
  await page.getByTestId("save-search-submit").click();
  await expect(page.getByTestId("save-search-done")).toBeVisible();
  await page.goto("/account/studio");
  const saved = page.getByTestId("saved-search-row").filter({ hasText: "Open sound designers" });
  await expect(saved.getByRole("link")).toHaveAttribute("href", "/creators?role=sound_designer&open=1");

  // Studio profile shows the marker; the creator sees it on the inquiry.
  await page.goto(`/u/${studio.username}`);
  await expect(page.getByTestId("studio-marker")).toBeVisible();
  await page.goto(`/u/${creator.username}`);
  await page.getByTestId("contact-button").first().click();
  const dialog = page.getByTestId("contact-dialog");
  await dialog.getByTestId("contact-subject").fill("Footsteps for a stealth game");
  await dialog.getByTestId("contact-message").fill("We need about sixty footstep variations across five surfaces. Six weeks.");
  await dialog.getByTestId("contact-submit").click();
  await expect(dialog.getByTestId("contact-sent")).toBeVisible();

  await creatorPage.goto("/account/inquiries");
  const item = creatorPage.getByTestId("inquiry-received").filter({ hasText: "Footsteps for a stealth game" });
  await expect(item.getByTestId("studio-marker")).toBeVisible();
  // The shortlist and note stay private to the studio.
  await expect(creatorPage.locator("main")).not.toContainText("ask about rates");

  // Remove from the shortlist; cancel (demo) turns Studio off.
  await page.goto("/account/studio");
  await page.getByTestId("shortlist-row").filter({ hasText: creator.username }).getByTestId("shortlist-remove").click();
  await expect(page.getByTestId("shortlist-row")).toHaveCount(0);
  await page.getByTestId("studio-billing").click();
  await expect(page.getByTestId("upgrade-studio")).toBeVisible({ timeout: 15_000 });
  await creatorCtx.close();
});
