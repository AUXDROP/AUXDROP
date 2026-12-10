import { expect, test } from "@playwright/test";
import { PNG, audioEngine, signUp, wav } from "./helpers";

test.describe("/challenges", () => {
  test("shows the open spotlight with a live countdown and entry count, plus upcoming and past lists", async ({ page }) => {
    await page.goto("/challenges");
    const spot = page.getByTestId("challenge-spotlight");
    await expect(spot).toContainText("One-Minute Foley"); // open, closing soonest
    await expect(spot.getByTestId("challenge-status")).toHaveText("Open");
    const value = spot.getByTestId("countdown-value");
    await expect(value).toHaveText(/^\d+d \d{2}h \d{2}m \d{2}s$/);
    const first = await value.textContent();
    await expect(value).not.toHaveText(first!, { timeout: 3_000 }); // ticks
    await expect(spot.getByTestId("spotlight-entry-count")).toHaveText(/^\d+$/);

    await expect(page.getByRole("heading", { name: "Challenges", exact: true, level: 1 })).toBeVisible();
    await expect(spot.getByTestId("brief-badge")).toHaveText(/game audio brief/i);
    await expect(page.getByTestId("challenge-tab-open")).toHaveAttribute("aria-current", "page");
    await expect(page.locator('[data-testid="challenge-card"][data-status="open"]').first()).toBeVisible();

    await page.getByTestId("challenge-tab-upcoming").click();
    await expect(page).toHaveURL(/tab=upcoming/);
    await expect(page.locator('[data-testid="challenge-card"][data-status="upcoming"]')).toContainText("Studio Logo Sting");
    await page.getByTestId("challenge-tab-past").click();
    await expect(page.locator('[data-testid="challenge-card"][data-status="closed"]')).toContainText("Night Drive Chase Loop");
    await page.getByTestId("challenge-tab-mine").click();
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  });

  test("entries play through the single app-wide player", async ({ page }) => {
    await page.goto("/challenges/cozy-farm-ui-set");
    await expect(page.getByTestId("challenge-detail")).toHaveAttribute("data-status", "open");
    await expect(page.getByTestId("challenge-rules")).toContainText("One entry per creator");
    const cards = page.getByTestId("entries-grid").getByTestId("entry-card");
    await expect(cards.filter({ hasText: "Harvest Menu Clicks" })).toBeVisible();

    await cards.filter({ hasText: "Harvest Menu Clicks" }).getByTestId("play-button").click();
    await expect(cards.filter({ hasText: "Harvest Menu Clicks" }).getByTestId("play-button")).toHaveAttribute("data-state", "playing");
    let engine = await audioEngine(page);
    expect(engine.src).toContain("/seed/challenge/entry-0001.mp3");

    await cards.filter({ hasText: "Barnyard Notifications" }).getByTestId("play-button").click();
    await expect(cards.filter({ hasText: "Harvest Menu Clicks" }).getByTestId("play-button")).not.toHaveAttribute("data-state", "playing");
    engine = await audioEngine(page);
    expect(engine.src).toContain("/seed/challenge/entry-0003.mp3");
    expect(engine.count).toBe(1);
  });

  test("signed-out visitors are asked to sign in; closed and upcoming challenges take no entries", async ({ page }) => {
    await page.goto("/challenges/cozy-farm-ui-set");
    await expect(page.getByTestId("enter-signin")).toHaveAttribute("href", "/auth?next=%2Fchallenges%2Fcozy-farm-ui-set");
    await page.goto("/challenges/night-drive-mixdown");
    await expect(page.getByTestId("challenge-detail")).toHaveAttribute("data-status", "closed");
    await expect(page.getByTestId("enter-signin")).toHaveCount(0);
    await expect(page.getByTestId("entries-grid").getByTestId("entry-card")).toHaveCount(2);
    await page.goto("/challenges/cinematic-sting");
    await expect(page.getByTestId("entries-empty")).toContainText("Entries open when the challenge starts.");
  });

  test("enter once, then add the entry to your portfolio (reusing its audio)", async ({ page }) => {
    const user = await signUp(page, "/challenges/one-minute-foley");
    const count = Number(await page.getByTestId("entry-count").textContent());

    // Guardrails: a renamed text file is rejected before upload.
    await page.getByLabel("Your entry audio").setInputFiles({ name: "fake.wav", mimeType: "audio/wav", buffer: Buffer.from("not audio") });
    await expect(page.getByTestId("error-entry-audio")).toBeVisible();

    await page.getByLabel("Your entry audio").setInputFiles({ name: "kitchen-take.wav", mimeType: "audio/wav", buffer: wav(3) });
    await expect(page.getByTestId("entry-picked")).toContainText("0:03");
    const title = `Fridge Hum ${user.username.slice(-6)}`;
    await page.getByLabel("Entry title").fill(title);
    await page.getByLabel("Version label (optional)").fill("Final Mix");
    await page.getByLabel("Human-Performed").check();
    await page.getByRole("button", { name: "Submit entry" }).click();

    // One entry per creator: the form is replaced by "Your entry".
    const mine = page.getByTestId("your-entry");
    await expect(mine).toContainText(title, { timeout: 15_000 });
    await expect(page.getByTestId("enter-form")).toHaveCount(0);
    await expect(page.getByTestId("entry-count")).toHaveText(String(count + 1));
    const card = page.getByTestId("entries-grid").getByTestId("entry-card").filter({ hasText: title });
    await card.getByTestId("play-button").click();
    expect((await audioEngine(page)).src).toContain("/api/local-media/challenge-audio/");

    // Add to portfolio.
    await mine.getByRole("button", { name: "Add to portfolio" }).click();
    const form = page.getByTestId("promote-form");
    await form.getByLabel("Cover artwork").setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: PNG });
    await form.getByLabel("BPM").fill("100");
    await form.getByRole("button", { name: "Add to portfolio" }).click();
    await expect(page).toHaveURL(/\/projects\/fridge-hum-/, { timeout: 15_000 });
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByTestId("project-detail").getByTestId("ai-badge").first()).toHaveText("Human-Performed");
    await page.getByTestId("detail-play").click();
    expect((await audioEngine(page)).src).toContain("/api/local-media/challenge-audio/");

    // The entry now links to the project and can't be promoted again or withdrawn.
    await page.goto("/challenges/one-minute-foley");
    await expect(mine.getByTestId("view-in-portfolio")).toBeVisible();
    await expect(mine.getByRole("button", { name: "Add to portfolio" })).toHaveCount(0);
    await expect(mine.getByRole("button", { name: "Withdraw entry" })).toHaveCount(0);
    await expect(card.getByTestId("entry-in-portfolio")).toBeVisible();

    // Profile shows the project and the challenge entry.
    await page.goto(`/u/${user.username}`);
    await expect(page.getByTestId("profile-grid")).toContainText(title);
    await expect(page.getByTestId("profile-entries")).toContainText("One-Minute Foley");

    // Challenges → My entries lists it too.
    await page.goto("/challenges?tab=mine");
    await expect(page.getByTestId("my-entries")).toContainText(title);
  });

  test("an entry can be withdrawn while the challenge is open", async ({ page }) => {
    await signUp(page, "/challenges/cozy-farm-ui-set");
    await page.getByLabel("Your entry audio").setInputFiles({ name: "flip.wav", mimeType: "audio/wav", buffer: wav(2) });
    await expect(page.getByTestId("entry-picked")).toBeVisible();
    await page.getByLabel("AI-Assisted").check();
    await page.getByRole("button", { name: "Submit entry" }).click();
    await expect(page.getByTestId("your-entry")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Withdraw entry" }).click();
    await expect(page.getByTestId("enter-form")).toBeVisible({ timeout: 10_000 });
  });
});
