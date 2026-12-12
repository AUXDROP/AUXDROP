import { expect, test } from "@playwright/test";
import { signUp, uniqueUser } from "./helpers";

/**
 * R2 storage + FFmpeg worker are off by default: the admin Storage tab says
 * so and its buttons are disabled, non-admins get a 404, and the processing
 * endpoints refuse to run without configuration.
 */
test.describe("storage & processing (off by default)", () => {
  test("admins see Supabase Storage and the worker off; actions are disabled", async ({ page }) => {
    await signUp(page, "/admin/storage", uniqueUser("e2eadmin"));
    await expect(page.getByTestId("admin-storage")).toBeVisible();
    await expect(page.getByTestId("storage-active")).toHaveText("Supabase Storage");
    await expect(page.getByTestId("worker-status")).toHaveText("off");
    await expect(page.getByTestId("storage-migrate")).toBeDisabled();
    await expect(page.getByTestId("processing-backfill")).toBeDisabled();
    await page.getByRole("link", { name: "Reports" }).click();
    await expect(page).toHaveURL(/\/admin$/);
  });

  test("non-admins get a 404", async ({ page }) => {
    await signUp(page, "/account", uniqueUser("e2estorage"));
    expect((await page.goto("/admin/storage"))?.status()).toBe(404);
  });

  test("processing endpoints answer 503 when no worker is configured", async ({ request }) => {
    expect((await request.post("/api/processing/callback", { data: { jobId: "x" } })).status()).toBe(503);
    expect((await request.post("/api/processing/backfill")).status()).toBe(503);
    const health = await (await request.get("/api/health")).json();
    expect(health).toMatchObject({ storage: "supabase", r2Configured: false, processingConfigured: false });
  });
});
