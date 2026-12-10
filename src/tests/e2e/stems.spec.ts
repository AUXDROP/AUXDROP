import { expect, test } from "@playwright/test";
import { PNG, audioEngine, signUp, wav } from "./helpers";

test.describe("stem mixer (Stage 2)", () => {
  test("Explore shows the stem count; the project page mixes four layers with solo, mute, and intensity", async ({ page }) => {
    await page.goto("/");
    const card = page.locator('[data-testid="project-card"]', { hasText: "Neon Runner (Chase Theme)" });
    await expect(card.getByTestId("card-stems")).toHaveText("4 stems");

    await page.goto("/projects/neon-runner");
    const mixer = page.getByTestId("stem-mixer");
    await expect(mixer).toHaveAttribute("data-state", "idle");
    await expect(mixer.getByTestId("stem-specs")).toContainText("Loops");
    const rows = mixer.getByTestId("stem-row");
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(0)).toContainText("Pad");
    await expect(rows.nth(3)).toContainText("Lead");

    // Stems load on first play, then play.
    await mixer.getByTestId("stem-play").click();
    await expect(mixer).toHaveAttribute("data-state", "playing", { timeout: 15_000 });
    await expect(mixer.getByTestId("stem-time")).not.toHaveText(/^0:00 \//, { timeout: 5_000 });

    // Solo drums: only drums audible.
    await mixer.getByRole("button", { name: "Solo Drums" }).click();
    await expect(rows.nth(2)).toHaveAttribute("data-gain", "1");
    for (const i of [0, 1, 3]) await expect(rows.nth(i)).toHaveAttribute("data-gain", "0");
    await mixer.getByRole("button", { name: "Solo Drums" }).click();

    // Mute bass.
    await mixer.getByRole("button", { name: "Mute Bass" }).click();
    await expect(rows.nth(1)).toHaveAttribute("data-gain", "0");
    await mixer.getByRole("button", { name: "Mute Bass" }).click();

    // Intensity 0: only the base layer.
    await mixer.getByTestId("stem-intensity").fill("0");
    await expect(rows.nth(0)).toHaveAttribute("data-gain", "1");
    for (const i of [1, 2, 3]) await expect(rows.nth(i)).toHaveAttribute("data-gain", "0");
    await mixer.getByTestId("stem-intensity").fill("100");
    for (const i of [0, 1, 2, 3]) await expect(rows.nth(i)).toHaveAttribute("data-gain", "1");

    // Level fader.
    await mixer.getByLabel("Lead level").fill("40");
    await expect(rows.nth(3)).toHaveAttribute("data-gain", "0.4");
  });

  test("the mixer and the single-track player never play at the same time", async ({ page }) => {
    await page.goto("/projects/neon-runner");
    const mixer = page.getByTestId("stem-mixer");
    const single = page.getByTestId("detail-play");

    await mixer.getByTestId("stem-play").click();
    await expect(mixer).toHaveAttribute("data-state", "playing", { timeout: 15_000 });

    // Starting the single track stops the mixer.
    await single.click();
    await expect(single).toHaveAttribute("data-state", "playing");
    await expect(mixer).toHaveAttribute("data-state", "paused");

    // Starting the mixer pauses the single track.
    await mixer.getByTestId("stem-play").click();
    await expect(mixer).toHaveAttribute("data-state", "playing");
    await expect(single).not.toHaveAttribute("data-state", "playing");
    expect((await audioEngine(page)).paused).toBe(true);

    // Leaving the page stops the mixer.
    await page.goto("/projects/after-hours-tape");
    await expect(page.getByTestId("stem-mixer")).toHaveCount(0);
  });

  test("a creator publishes stems and the project page shows the mixer", async ({ page }) => {
    const user = await signUp(page, "/publish");
    const title = `Chase Layers ${user.username.slice(-6)}`;
    await page.getByLabel("Main audio").setInputFiles({ name: "mix.wav", mimeType: "audio/wav", buffer: wav(3) });
    await page.getByLabel("Add stems").setInputFiles([
      { name: "base_pad.wav", mimeType: "audio/wav", buffer: wav(3) },
      { name: "drums.wav", mimeType: "audio/wav", buffer: wav(3) },
    ]);
    await expect(page.getByTestId("stem-pick")).toHaveCount(2);
    await expect(page.getByLabel("Stem 1 name")).toHaveValue("base pad");
    await page.getByLabel("Stem 2 name").fill("Drums");
    await page.getByLabel("Cover artwork").setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: PNG });
    await page.getByLabel("Title").fill(title);
    await page.getByLabel("Channel", { exact: true }).selectOption("adaptive_music");
    await page.getByLabel("Human-Performed").check();
    await page.getByRole("button", { name: "Publish project" }).click();
    await expect(page).toHaveURL(/\/projects\/chase-layers-/, { timeout: 15_000 });

    const mixer = page.getByTestId("stem-mixer");
    await expect(mixer.getByTestId("stem-row")).toHaveCount(2);
    await expect(mixer.getByTestId("stem-row").nth(1)).toContainText("Drums");
    await mixer.getByTestId("stem-play").click();
    await expect(mixer).toHaveAttribute("data-state", "playing", { timeout: 15_000 });
  });

  test("one stem alone is refused with a clear message", async ({ page }) => {
    await signUp(page, "/publish");
    await page.getByLabel("Main audio").setInputFiles({ name: "mix.wav", mimeType: "audio/wav", buffer: wav(3) });
    await page.getByLabel("Add stems").setInputFiles({ name: "pad.wav", mimeType: "audio/wav", buffer: wav(3) });
    await page.getByLabel("Cover artwork").setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: PNG });
    await page.getByLabel("Title").fill("Lonely Stem");
    await page.getByLabel("Channel", { exact: true }).selectOption("adaptive_music");
    await page.getByLabel("Human-Performed").check();
    await page.getByRole("button", { name: "Publish project" }).click();
    await expect(page.getByText("Add at least two stems, or remove the one you added.")).toBeVisible();
    await expect(page).toHaveURL(/\/publish/);
  });
});
