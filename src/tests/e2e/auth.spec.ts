import { expect, test } from "@playwright/test";
import { signUp, uniqueUser } from "./helpers";

test.describe("/auth", () => {
  test("a signed-out visit to /publish goes to /auth and returns to /publish after sign-up", async ({ page }) => {
    await page.goto("/publish");
    await expect(page).toHaveURL(/\/auth\?next=%2Fpublish$/);
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();

    await page.getByRole("tab", { name: "Create account" }).click();
    await expect(page).toHaveURL(/mode=signup/);
    await expect(page).toHaveURL(/next=%2Fpublish/);

    const u = uniqueUser();
    await page.getByLabel("Display name").fill(u.displayName);
    await page.getByLabel("Username").fill(u.username);
    await page.getByLabel("Email").fill(u.email);
    await page.getByLabel("Password").fill(u.password);
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page).toHaveURL(/\/publish$/);
    await expect(page.getByRole("heading", { name: "Publish a project" })).toBeVisible();

    // Nav swaps Sign In / Start Portfolio for Publish + profile.
    const nav = page.getByRole("navigation", { name: "Primary" });
    await expect(nav.getByTestId("nav-publish")).toBeVisible();
    await expect(nav.getByRole("link", { name: "Start Portfolio" })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Sign In" })).toHaveCount(0);
    await expect(nav.getByTestId("nav-profile")).toHaveAttribute("href", `/u/${u.username}`);
  });

  test("Sign In from any page returns to that page (e.g. a creator profile)", async ({ page }) => {
    const u = await signUp(page, "/publish");
    await page.goto("/account");
    await page.getByTestId("sign-out").click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/u/nightshift?category=beat_production");
    await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Sign In" }).click();
    await expect(page).toHaveURL(/\/auth\?next=%2Fu%2Fnightshift%3Fcategory%3Dbeat_production$/);

    await page.getByLabel("Email").fill(u.email);
    await page.getByLabel("Password").fill("wrong-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByTestId("auth-error")).toHaveText("Email or password is incorrect.");

    await page.getByLabel("Password").fill(u.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/u\/nightshift\?category=beat_production$/);
    await expect(page.getByTestId("nav-publish")).toBeVisible();
  });

  test("never redirects off-site and shows inline validation", async ({ page }) => {
    await page.goto("/auth?mode=signup&next=https%3A%2F%2Fevil.example");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByTestId("error-username")).toBeVisible();
    await expect(page.getByTestId("error-password")).toContainText("8 characters");

    const u = uniqueUser();
    await page.getByLabel("Display name").fill(u.displayName);
    await page.getByLabel("Username").fill(u.username);
    await page.getByLabel("Email").fill(u.email);
    await page.getByLabel("Password").fill(u.password);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/^http:\/\/localhost:\d+\/$/);
  });

  test("taken usernames are rejected", async ({ page }) => {
    await page.goto("/auth?mode=signup&next=%2F");
    await page.getByLabel("Display name").fill("Copycat");
    await page.getByLabel("Username").fill("nightshift");
    await page.getByLabel("Email").fill(uniqueUser().email);
    await page.getByLabel("Password").fill("correct-horse-9");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByTestId("error-username")).toHaveText("That username is taken");
  });
});
