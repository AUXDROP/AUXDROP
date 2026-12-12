import { expect, test } from "@playwright/test";
import { PNG, signUp, wav } from "./helpers";

test.describe("preview player (waveform, loop, variation, bed, hire drawer)", () => {
  test("the project page draws stored peaks and tests the preview like a game", async ({ page }) => {
    await page.goto("/projects/after-hours-tape");
    await expect(page.getByTestId("project-player").getByTestId("waveform")).toHaveAttribute("data-peaks", "stored");

    const lab = page.getByTestId("preview-lab");
    await expect(lab).toHaveAttribute("data-state", "stopped");
    await expect(lab.getByTestId("lab-loop")).toHaveAttribute("aria-pressed", "true"); // loopable project
    await expect(lab.getByTestId("lab-loop-info")).toContainText("whole file loops");

    // Seamless loop with a synthesized bed underneath.
    await lab.getByTestId("lab-bed").selectOption("preset:rain");
    await lab.getByTestId("lab-play").click();
    await expect(lab).toHaveAttribute("data-state", "running", { timeout: 15_000 });
    await expect(lab.getByTestId("lab-play")).toHaveAttribute("data-state", "playing");

    // Variation engine on repeated triggers.
    await lab.getByTestId("lab-trigger").click();
    await expect(lab.getByTestId("lab-last-hit")).toContainText("speed");
    await page.keyboard.press("t");

    // One engine at a time: the single-track player stops the lab.
    await page.getByTestId("detail-play").click();
    await expect(page.getByTestId("detail-play")).toHaveAttribute("data-state", "playing");
    await expect(lab).toHaveAttribute("data-state", "stopped");
  });

  test("playing an open-to-work creator's project offers a pre-filled hire drawer", async ({ page }) => {
    await page.goto("/projects/after-hours-tape");
    await page.getByTestId("detail-play").click();
    await page.getByTestId("hire-drawer-toggle").click();
    const drawer = page.getByTestId("hire-drawer");
    await expect(drawer).toContainText("@nightshift");
    // Signed out: the hire action asks to sign in and comes back here.
    await expect(drawer.getByTestId("hire-signin")).toHaveAttribute("href", /\/auth\?next=%2Fprojects%2Fafter-hours-tape/);

    await signUp(page, "/projects/after-hours-tape");
    await page.getByTestId("detail-play").click();
    await page.getByTestId("hire-drawer-toggle").click();
    await page.getByTestId("hire-drawer").getByTestId("hire-button").click();
    await expect(page.getByTestId("hire-title")).toHaveValue("Custom audio like After Hours Tape");
    await expect(page.getByTestId("hire-brief")).toHaveValue(/\/projects\/after-hours-tape/);
  });

  test("publishing stores waveform peaks computed in the browser", async ({ page }) => {
    const user = await signUp(page, "/publish");
    await page.getByLabel("Main audio").setInputFiles({ name: "blip.wav", mimeType: "audio/wav", buffer: wav(3) });
    await expect(page.getByTestId("picked-primary")).toContainText("0:03");
    await page.getByLabel("Cover artwork").setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: PNG });
    await page.getByLabel("Title").fill(`Blip ${user.username.slice(-6)}`);
    await page.getByLabel("Channel", { exact: true }).selectOption("ui_audio");
    await page.getByLabel("Human-Performed").check();
    await page.getByRole("button", { name: "Publish project" }).click();
    await expect(page).toHaveURL(/\/projects\/blip-/, { timeout: 15_000 });
    await expect(page.getByTestId("project-player").getByTestId("waveform")).toHaveAttribute("data-peaks", "stored");
  });
});

test.describe("follow-ups: hourly rate, bulk metadata, zip checksums", () => {
  test("a creator sets an hourly rate; it shows on the profile", async ({ page }) => {
    const user = await signUp(page, "/account/profile");
    await page.getByLabel("Hourly rate (USD, optional)").fill("0");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByText("$1 to $1,000 per hour")).toBeVisible();
    await page.getByLabel("Hourly rate (USD, optional)").fill("65");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page).toHaveURL(new RegExp(`/u/${user.username}`), { timeout: 15_000 });
    await expect(page.getByTestId("profile-rate")).toHaveText("$65/hr");
  });

  test("bulk metadata: a bad CSV changes nothing; a good one updates every file; zips carry SHA256SUMS", async ({ page }) => {
    const user = await signUp(page, "/publish");
    await page.getByLabel("Main audio").setInputFiles({ name: "blip.wav", mimeType: "audio/wav", buffer: wav(2) });
    await page.getByLabel("Cover artwork").setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: PNG });
    await page.getByLabel("Title").fill(`Meta ${user.username.slice(-6)}`);
    await page.getByLabel("Channel", { exact: true }).selectOption("ui_audio");
    await page.getByLabel("Human-Performed").check();
    await page.getByRole("button", { name: "Publish project" }).click();
    await expect(page).toHaveURL(/\/projects\//, { timeout: 15_000 });
    await page.goto("/packs/new");
    await page.getByTestId("pack-item-toggle").first().check();
    await page.getByTestId("pack-title").fill(`Meta Kit ${user.username.slice(-6)}`);
    await page.getByTestId("pack-rights").check();
    await page.getByTestId("pack-submit").click();
    await expect(page).toHaveURL(/\/packs\/meta-kit-/, { timeout: 15_000 });
    const packUrl = new URL(page.url()).pathname;
    await page.goto(`${packUrl}/files`);
    await page.getByTestId("pack-file-input").setInputFiles([
      { name: "Confirm.wav", mimeType: "audio/wav", buffer: wav(1) },
      { name: "Cancel.wav", mimeType: "audio/wav", buffer: wav(1) },
    ]);
    await expect(page.getByTestId("upload-msg")).toContainText("Added 2 files", { timeout: 15_000 });

    const box = page.getByTestId("metadata-import");
    await box.getByTestId("metadata-input").setInputFiles({ name: "meta.csv", mimeType: "text/csv", buffer: Buffer.from("file,bpm\nConfirm.wav,120\nMissing.wav,90\n") });
    await expect(box.getByTestId("metadata-msg")).toContainText("Nothing was saved");
    await expect(box.getByTestId("metadata-errors")).toContainText("Row 2");
    await expect(page.getByTestId("file-bpm")).toHaveCount(0);

    await box.getByTestId("metadata-input").setInputFiles({ name: "meta.csv", mimeType: "text/csv", buffer: Buffer.from("file,bpm,key,tags\nConfirm.wav,120,C,ui;confirm\nCancel.wav,90,,ui\n") });
    await expect(box.getByTestId("metadata-msg")).toContainText("Updated 2 files");
    await expect(page.getByTestId("file-bpm")).toHaveCount(2);

    const slug = packUrl.split("/").pop()!;
    const sum = await page.request.get(`/api/packs/${slug}/download?target=wav&checksum=1`);
    expect(sum.status()).toBe(200);
    expect(await sum.text()).toMatch(/^[0-9a-f]{64} {2}\S+\.zip\n$/);
  });
});
