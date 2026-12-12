import { expect, test, type Page } from "@playwright/test";
import { PNG, signUp, uniqueUser, wav } from "./helpers";

// Stage 5 on the local demo backend: payments go through the demo gateway (no Stripe, nothing charged).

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

test.describe("selling packs (Stage 5)", () => {
  test("creator hosts WAVs and sets a price; a buyer pays, gets a license key, and downloads an engine layout", async ({ page, browser }) => {
    const seller = await signUp(page, "/publish", uniqueUser("e2esell"));
    await publishQuick(page, `Click ${seller.username.slice(-6)}`);

    await page.goto("/packs/new");
    await page.getByTestId("pack-item-toggle").first().check();
    await page.getByTestId("pack-title").fill(`Click Kit ${seller.username.slice(-6)}`);
    await page.getByTestId("pack-rights").check();
    await page.getByTestId("pack-submit").click(); // no store link: sold only on AUXDROP
    await expect(page).toHaveURL(/\/packs\/click-kit-/, { timeout: 15_000 });
    await expect(page.getByTestId("not-on-sale")).toBeVisible();
    const packUrl = new URL(page.url()).pathname;
    const slug = packUrl.split("/").pop()!;

    // Connect payouts (demo).
    await page.goto("/account/selling");
    await page.getByTestId("connect-payouts").click();
    await expect(page.getByTestId("payout-ready")).toBeVisible({ timeout: 10_000 });

    await page.goto(`${packUrl}/files`);
    await page.getByTestId("pack-file-input").setInputFiles([
      { name: "Confirm_Beep.wav", mimeType: "audio/wav", buffer: wav(1) },
      { name: "Cancel_Beep.wav", mimeType: "audio/wav", buffer: wav(1) },
    ]);
    await expect(page.getByTestId("upload-msg")).toContainText("Added 2 files", { timeout: 15_000 });
    await expect(page.getByTestId("pack-file")).toHaveCount(2);
    await page.getByTestId("price-mode-paid").check({ force: true });
    await page.getByTestId("price-input").fill("12");
    await page.getByTestId("save-price").click();
    await expect(page.getByTestId("price-msg")).toContainText("$12.00");

    // A visitor sees the price; a stranger can't download.
    const strangerCtx = await browser.newContext();
    const stranger = await strangerCtx.newPage();
    await signUp(stranger, "/publish", uniqueUser("e2estr"));
    const denied = await stranger.request.get(`/api/packs/${slug}/download?target=unity`, { maxRedirects: 0 });
    expect(denied.status()).toBe(403);
    await strangerCtx.close();

    const buyerCtx = await browser.newContext();
    const buyer = await buyerCtx.newPage();
    await signUp(buyer, "/publish", uniqueUser("e2ebuy"));
    await buyer.goto(packUrl, { waitUntil: "domcontentloaded" });
    await expect(buyer.getByTestId("pack-price")).toHaveText("$12.00");
    await buyer.getByTestId("buy-pack").click();
    await expect(buyer).toHaveURL(/\/account\/purchases/, { timeout: 15_000 });
    await expect(buyer.getByTestId("license-key")).toHaveText(/^[0-9a-f]{32}$/);

    const zip = await buyer.request.get(`/api/packs/${slug}/download?target=unity`);
    expect(zip.status()).toBe(200);
    expect(zip.headers()["content-type"]).toBe("application/zip");
    const body = await zip.body();
    expect(body.subarray(0, 2).toString()).toBe("PK");
    // The Unity zip holds a .unitypackage (its structure is checked in unit tests).
    expect(body.includes(Buffer.from(".unitypackage"))).toBe(true);

    await buyer.goto(packUrl, { waitUntil: "domcontentloaded" });
    await expect(buyer.getByTestId("owned-pack")).toBeVisible();
    await buyerCtx.close();

    // The seller sees the sale with the 10% fee.
    await page.goto("/account/selling");
    await expect(page.getByTestId("sales-list")).toContainText("you $10.80 (fee $1.20)");
  });
});

test.describe("Scout Desk (Stage 5)", () => {
  test("a studio hires an open-to-work creator: request, quote, accept, deliver, complete", async ({ page, browser }) => {
    const creator = await signUp(page, "/account/profile", uniqueUser("e2escr"));
    await page.getByLabel("Open to work").check();
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page).toHaveURL(new RegExp(`/u/${creator.username}`));

    const studioCtx = await browser.newContext();
    const studio = await studioCtx.newPage();
    await signUp(studio, "/publish", uniqueUser("e2esst"));
    await studio.goto(`/u/${creator.username}`);
    await studio.getByTestId("hire-button").first().click();
    await studio.getByTestId("hire-title").fill("UI set for a deckbuilder");
    await studio.getByTestId("hire-brief").fill("Forty UI sounds: clicks, confirms, card draws, and rare-card stingers.");
    await studio.getByTestId("hire-budget-min").fill("300");
    await studio.getByTestId("hire-send").click();
    await expect(studio).toHaveURL(/\/account\/commissions\/[0-9a-f-]{36}$/, { timeout: 15_000 });
    await expect(studio.getByTestId("status")).toHaveText("Requested");
    await expect(studio.locator("main")).not.toContainText(creator.email);
    const commissionUrl = new URL(studio.url()).pathname;

    await page.goto(commissionUrl);
    await page.getByTestId("quote-amount").fill("450");
    await page.getByTestId("pm-direct").check();
    await page.getByTestId("send-quote").click();
    await expect(page.getByTestId("status")).toHaveText("Quoted");

    await studio.reload();
    await expect(studio.getByTestId("quote")).toContainText("$450.00");
    await studio.getByTestId("step-accept").click();
    await expect(studio.getByTestId("status")).toHaveText("In progress");

    await page.reload();
    await page.getByTestId("delivery-url").fill("https://drive.example.com/ui-set");
    await page.getByTestId("send-delivery").click();
    await expect(page.getByTestId("status")).toHaveText("Delivered");
    await page.getByTestId("message-input").fill("Files are up. Shout if anything needs a tweak.");
    await page.getByTestId("message-send").click();
    await expect(page.getByTestId("messages")).toContainText("Files are up");

    await studio.reload();
    await expect(studio.getByTestId("delivery")).toContainText("https://drive.example.com/ui-set");
    await studio.getByTestId("step-complete").click();
    await expect(studio.getByTestId("status")).toHaveText("Completed");
    await studioCtx.close();
  });
});
