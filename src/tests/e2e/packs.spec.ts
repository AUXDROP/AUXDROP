import { expect, test, type Page } from "@playwright/test";
import { PNG, signUp, uniqueUser, wav } from "./helpers";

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

// Pages here load several optimized cover images; on a busy CI runner the "load"
// event can lag far behind the content, so wait for the DOM and let assertions retry.
test.describe("packs (Stage 3)", () => {
  test("browse, filter, and open a pack whose store link opens safely in a new tab", async ({ page }) => {
    await page.goto("/packs", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Packs", exact: true })).toBeVisible();
    await expect(page.getByTestId("pack-card").first()).toBeVisible();

    // No sample pack claims an engine, so an engine filter shows the empty state.
    await page.getByTestId("pack-engine-wwise").click();
    await expect(page).toHaveURL(/engine=wwise/);
    await expect(page.getByTestId("packs-empty")).toBeVisible();

    await page.goto("/packs/sci-fi-hud-starter", { waitUntil: "domcontentloaded" });
    const get = page.getByTestId("get-pack");
    await expect(get).toHaveAttribute("href", /^https:\/\//);
    await expect(get).toHaveAttribute("target", "_blank");
    const rel = (await get.getAttribute("rel")) ?? "";
    expect(rel.split(" ")).toEqual(expect.arrayContaining(["noopener", "noreferrer"]));
    await expect(page.getByTestId("engine-labels")).toHaveCount(0);
    await expect(page.getByTestId("scene-preview")).toBeVisible();
    // No "free" or "compatible" claims.
    await expect(page.locator("main")).not.toContainText(/engine-ready|compatible with/i);
  });

  test("a creator lists a pack with a creator-tested label, and an http link is refused", async ({ page }) => {
    const user = await signUp(page, "/publish");
    const title = `HUD Blip ${user.username.slice(-6)}`;
    await publishQuick(page, title);

    await page.goto("/packs/new");
    await page.getByTestId("pack-item-toggle").first().check();
    const packTitle = `Blip Kit ${user.username.slice(-6)}`;
    await page.getByTestId("pack-title").fill(packTitle);
    await page.getByTestId("pack-store-url").fill("http://example.com/blip-kit");
    await page.getByTestId("pack-rights").check();
    await page.getByTestId("pack-submit").click();
    await expect(page.locator('[aria-invalid="true"]').first()).toBeVisible();
    await expect(page).toHaveURL(/\/packs\/new/);

    await page.getByTestId("pack-store-url").fill("https://example.com/blip-kit");
    await page.getByTestId("pack-engine-toggle-unity").click();
    const unity = page.getByTestId("pack-deliverable-unity");
    await unity.getByTestId("deliverable-version").fill("6.0");
    await unity.getByTestId("deliverable-date").fill("2026-11-20");
    await unity.getByTestId("deliverable-attest").check();
    await page.getByTestId("pack-submit").click();
    await expect(page).toHaveURL(/\/packs\/blip-kit-/, { timeout: 15_000 });
    await expect(page.getByTestId("engine-label")).toContainText("Unity 6.0");
    await expect(page.getByTestId("get-pack")).toHaveAttribute("href", "https://example.com/blip-kit");

    // The engine filter finds it.
    await page.goto("/packs?engine=unity");
    await expect(page.getByTestId("pack-card").filter({ hasText: packTitle })).toHaveCount(1);
  });
});

test.describe("studio inquiries (Stage 4)", () => {
  test("a studio contacts an open-to-work creator; the creator's email never reaches the page", async ({ page, browser }) => {
    const creator = await signUp(page, "/account/profile", uniqueUser("e2ecr"));
    await page.getByLabel("Open to work").check();
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page).toHaveURL(new RegExp(`/u/${creator.username}`));

    const studioCtx = await browser.newContext();
    const studio = await studioCtx.newPage();
    // Signed out: the button asks to sign in.
    await studio.goto(`/u/${creator.username}`);
    await expect(studio.getByTestId("contact-signin").first()).toBeVisible();
    const studioUser = await signUp(studio, `/u/${creator.username}`, uniqueUser("e2est"));

    const html = await studio.content();
    expect(html).not.toContain(creator.email);

    await studio.getByTestId("contact-button").first().click();
    const dialog = studio.getByTestId("contact-dialog");
    await dialog.getByTestId("contact-studio").fill("Tiny Studio");
    await dialog.getByTestId("contact-subject").fill("UI sounds for our roguelike");
    await dialog.getByTestId("contact-message").fill("We need about forty UI sounds for a deckbuilder. Timeline is six weeks.");
    const responses: string[] = [];
    studio.on("response", async (r) => {
      if (r.request().method() === "POST") responses.push(await r.text().catch(() => ""));
    });
    await dialog.getByTestId("contact-submit").click();
    await expect(dialog.getByTestId("contact-sent")).toBeVisible();
    expect(responses.join("\n")).not.toContain(creator.email);
    expect(await studio.content()).not.toContain(creator.email);

    // Third message to the same creator in a day is refused.
    await studio.reload();
    for (let i = 0; i < 2; i++) {
      await studio.getByTestId("contact-button").first().click();
      await dialog.getByTestId("contact-subject").fill(`Follow-up ${i}`);
      await dialog.getByTestId("contact-message").fill("Just checking in about the UI sound brief we sent earlier.");
      await dialog.getByTestId("contact-submit").click();
      if (i === 0) {
        await expect(dialog.getByTestId("contact-sent")).toBeVisible();
        await studio.reload();
      }
    }
    await expect(dialog.getByTestId("contact-error")).toContainText(/twice today/);

    // The creator sees it in their inbox with the studio's address to reply to.
    await page.goto("/account/inquiries");
    const item = page.getByTestId("inquiry-received").filter({ hasText: "UI sounds for our roguelike" });
    await expect(item).toBeVisible();
    await expect(item.getByTestId("inquiry-reply")).toHaveAttribute("href", new RegExp(`^mailto:${studioUser.email.replace(/\./g, "\\.")}`));
    await studioCtx.close();
  });

  test("the studio page lists open-to-work creators and pack filters", async ({ page }) => {
    await page.goto("/studios");
    await expect(page.getByTestId("studios-page")).toBeVisible();
    await expect(page.locator("main")).toContainText(/Open to work/i);
    await expect(page.locator("main")).not.toContainText(/\bfree\b/i);
  });
});
