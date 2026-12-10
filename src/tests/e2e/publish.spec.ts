import { expect, test } from "@playwright/test";
import { PNG, audioEngine, signUp, wav } from "./helpers";

test.describe("/publish → /projects/[slug] → /u/[username]", () => {
  test("publishes a project with credits, AI disclosure, and links, then shows it everywhere", async ({ page }) => {
    const user = await signUp(page, "/publish");
    const title = `Night Drive ${user.username.slice(-6)}`;

    await page.getByLabel("Main audio").setInputFiles({ name: "night-drive.wav", mimeType: "audio/wav", buffer: wav(3) });
    await expect(page.getByTestId("picked-primary")).toContainText("0:03");
    await page.getByLabel("Cover artwork").setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: PNG });
    await page.getByLabel("Title").fill(title);
    await page.getByLabel("Channel", { exact: true }).selectOption("game_music");
    await page.getByLabel("BPM").fill("92");
    await page.getByLabel("Genre / mood / style tags").fill("lo-fi, chase");
    await page.getByLabel("Description").fill("Late-night loop sketch.");
    await page.getByLabel("Game", { exact: true }).fill("Night Drive Racer");
    await page.getByLabel("Studio", { exact: true }).fill("Tiny Garage Games");
    await page.getByLabel("Game link").fill("https://tinygarage.itch.io/night-drive-racer");
    await page.getByLabel("DAW").fill("Ableton Live 12");
    await page.getByLabel("Tools used").fill("FMOD Studio, Unity");
    await page.getByLabel("Loops seamlessly").selectOption("yes");
    await page.getByLabel("Sample rate").selectOption("48000");
    await page.getByLabel("Bit depth").selectOption("24");
    await page.getByLabel("Channels", { exact: true }).selectOption("stereo");
    await page.getByLabel("Production / implementation notes").fill("Tape saturation on the drum bus.");
    await page.getByLabel("AI-Assisted").check();

    await page.getByRole("button", { name: "+ Add credit" }).click();
    await page.getByLabel("Credit 1 name").fill("Lena Ortiz");
    await page.getByLabel("Credit 1 role").fill("Mix Engineer");
    await page.getByLabel("Credit 1 AUXDROP username").fill("@lena.mixes");
    await page.getByRole("button", { name: "+ Add link" }).click();
    await page.getByLabel("Link 1 label").fill("Bandcamp");
    await page.getByLabel("Link 1 URL").fill("https://example.bandcamp.com/track/night-drive");

    await page.getByRole("button", { name: "Publish project" }).click();
    await expect(page).toHaveURL(/\/projects\/night-drive-/, { timeout: 15_000 });

    // Project detail
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByTestId("project-bpm")).toHaveText("92 BPM");
    await expect(page.getByTestId("project-daw")).toHaveText("Ableton Live 12");
    await expect(page.getByTestId("project-detail").getByTestId("ai-badge").first()).toHaveText("AI-Assisted");
    await expect(page.getByTestId("project-notes")).toHaveText("Tape saturation on the drum bus.");
    await expect(page.getByTestId("game-credit")).toContainText("Night Drive Racer");
    await expect(page.getByTestId("game-credit")).toContainText("Tiny Garage Games");
    await expect(page.getByRole("link", { name: "View the game ↗" })).toHaveAttribute("href", "https://tinygarage.itch.io/night-drive-racer");
    await expect(page.getByTestId("project-tools")).toHaveText(/FMOD Studio\s*Unity/);
    const specs = page.getByTestId("tech-specs");
    for (const t of ["Loops seamlessly", "Yes", "48 kHz", "24-bit", "Stereo"]) await expect(specs).toContainText(t);
    await expect(page.getByTestId("credits").getByRole("link", { name: "Lena Ortiz" })).toHaveAttribute("href", "/u/lena.mixes");
    await expect(page.getByRole("link", { name: "Bandcamp ↗" })).toHaveAttribute("href", "https://example.bandcamp.com/track/night-drive");

    // Plays through the single app-wide audio engine.
    await page.getByTestId("detail-play").click();
    await expect(page.getByTestId("detail-play")).toHaveAttribute("data-state", "playing");
    const engine = await audioEngine(page);
    expect(engine.src).toContain("/api/local-media/project-audio/");
    expect(engine.count).toBe(1);

    // Creator profile
    await page.getByTestId("creator-link").click();
    await expect(page).toHaveURL(new RegExp(`/u/${user.username}$`));
    await expect(page.getByRole("heading", { level: 1, name: user.displayName })).toBeVisible();
    await expect(page.getByTestId("profile-grid").getByTestId("project-card")).toHaveCount(1);
    await expect(page.getByTestId("profile-grid")).toContainText(title);

    // Explore
    await page.goto(`/?q=${encodeURIComponent(title)}`);
    await expect(page.getByTestId("project-card")).toHaveCount(1);
    await expect(page.getByTestId("project-card")).toContainText(user.displayName);
  });

  test("A/B uploads switch versions on the project page without a second stream", async ({ page }) => {
    const user = await signUp(page, "/publish");
    await page.getByRole("radio", { name: "A/B comparison" }).click();
    await page.getByLabel("Version A").setInputFiles({ name: "rough.wav", mimeType: "audio/wav", buffer: wav(4) });
    await page.getByLabel("Version B").setInputFiles({ name: "final.wav", mimeType: "audio/wav", buffer: wav(4) });
    await expect(page.getByTestId("picked-comparison_b")).toBeVisible();
    await page.locator("#audio-comparison_a-label").fill("Rough Mix");
    await page.locator("#audio-comparison_b-label").fill("Final Master");
    await page.getByLabel("Cover artwork").setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: PNG });
    await page.getByLabel("Title").fill(`Before After ${user.username.slice(-6)}`);
    await page.getByLabel("Channel", { exact: true }).selectOption("game_music");
    await page.getByLabel("Human-Performed").check();
    await page.getByRole("button", { name: "Publish project" }).click();
    await expect(page).toHaveURL(/\/projects\/before-after-/, { timeout: 15_000 });

    await page.getByTestId("detail-ab-A").click();
    await expect(page.getByTestId("detail-ab-A")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await audioEngine(page)).src).toContain("comparison_a");
    await page.getByTestId("detail-ab-B").click();
    await expect(page.getByTestId("detail-ab-B")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await audioEngine(page)).src).toContain("comparison_b");
    expect((await audioEngine(page)).count).toBe(1);
    await expect(page.getByTestId("detail-ab-B")).toContainText("Final Master");
  });

  test("validates files and required fields before uploading", async ({ page }) => {
    await signUp(page, "/publish");
    await page.getByLabel("Main audio").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(page.getByTestId("error-audio-primary")).toContainText("MP3, WAV, or FLAC");
    await page.getByLabel("Cover artwork").setInputFiles({ name: "cover.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") });
    await expect(page.getByTestId("error-artwork")).toContainText("JPEG, PNG, or WebP");

    await page.getByRole("button", { name: "Publish project" }).click();
    await expect(page.getByTestId("error-title")).toBeVisible();
    await expect(page.getByTestId("error-category")).toHaveText("Pick a channel");
    await expect(page.getByText("Choose an AI disclosure")).toBeVisible();
    await expect(page).toHaveURL(/\/publish$/);
  });

  test("exports account data and deletes the account", async ({ page }) => {
    const user = await signUp(page, "/account");
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-data").click()]);
    expect(download.suggestedFilename()).toMatch(new RegExp(`^auxdrop-${user.username}-\\d{4}-\\d{2}-\\d{2}\\.json$`));
    const body = JSON.parse(await (await import("node:fs/promises")).readFile((await download.path())!, "utf8"));
    expect(body.account.email).toBe(user.email);
    expect(body.profile.username).toBe(user.username);

    await page.getByLabel(/Type .* to confirm/).fill("wrong");
    await page.getByRole("button", { name: "Delete my account" }).click();
    await expect(page.getByText(`Type ${user.username} to confirm.`)).toBeVisible();
    await page.getByLabel(/Type .* to confirm/).fill(user.username);
    await page.getByRole("button", { name: "Delete my account" }).click();
    await expect(page).toHaveURL(/\/\?account=deleted$/);
    await expect(page.getByRole("link", { name: "Start Portfolio" })).toBeVisible();
    await page.goto(`/u/${user.username}`);
    await expect(page.getByText(/could not be found|not found/i).first()).toBeVisible();
  });
});
