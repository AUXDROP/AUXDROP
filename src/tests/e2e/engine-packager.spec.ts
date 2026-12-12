import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { wav } from "./helpers";
import { readStoredZip } from "../../lib/packaging/zip";

test.describe("free Engine Packager", () => {
  test("packages dropped WAVs into engine layouts in the browser, with no upload", async ({ page }) => {
    const posts: string[] = [];
    page.on("request", (r) => {
      if (r.method() !== "GET" && !r.url().includes("/api/stats")) posts.push(`${r.method()} ${r.url()}`);
    });

    await page.goto("/tools/engine-packager");
    await expect(page).toHaveTitle(/Free game audio packager/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/tools\/engine-packager$/);
    await expect(page.getByRole("heading", { name: "Engine Packager" })).toBeVisible();

    await page.getByTestId("packager-input").setInputFiles([
      { name: "UIClick_Confirm.wav", mimeType: "audio/wav", buffer: wav(0.2) },
      { name: "door-open_02.wav", mimeType: "audio/wav", buffer: wav(0.3) },
      { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") },
    ]);
    await expect(page.getByTestId("packager-file")).toHaveCount(2);
    await expect(page.getByTestId("packager-skipped")).toContainText("1 file skipped");
    await expect(page.getByTestId("packager-ucs").first()).toHaveValue("UIClick");
    await expect(page.getByTestId("packager-name").nth(1)).toHaveValue("door open 02");

    // Validation before download.
    await page.getByTestId("packager-download").click();
    await expect(page.getByTestId("packager-issues")).toBeVisible();

    await page.getByTestId("packager-title").fill("Menu Kit");
    await page.getByTestId("packager-creator").fill("Jane Doe");
    await page.getByTestId("packager-ucs").nth(1).fill("DOORWood");
    await page.getByTestId("packager-target-unreal").uncheck();
    await page.getByTestId("packager-target-godot").check();

    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("packager-download").click()]);
    expect(download.suggestedFilename()).toBe("MenuKit_WAV-Unity-Godot.zip");
    const files = readStoredZip(new Uint8Array(await readFile((await download.path())!)));
    const paths = [...files.keys()];
    expect(paths).toContain("MenuKit_Unity/Assets/AUXDROP/MenuKit/UIClick_Confirm_JANEDOE_MenuKit.wav.meta");
    expect(paths).toContain("MenuKit_Godot/audio/menu_kit/DOORWood_DoorOpen02_JANEDOE_MenuKit.wav.import");
    expect(paths).toContain("MenuKit_WAV/metadata/auxdrop-pack-import.csv");
    expect(paths.filter((p) => p.endsWith("SHA256SUMS.txt"))).toHaveLength(3);

    await expect(page.getByTestId("packager-done")).toContainText("keep 90% of every sale");
    await expect(page.getByTestId("packager-publish")).toHaveAttribute("href", "/packs/new");
    expect(posts).toEqual([]);
  });

  test("is linked from the navigation and listed in the sitemap", async ({ page, request }) => {
    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).toContain("/tools/engine-packager");
    await page.goto("/about");
    await expect(page.locator('a[href="/tools/engine-packager"]').first()).toBeAttached();
  });
});
