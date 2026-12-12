import { defineConfig, devices } from "@playwright/test";

/** Shared with src/tests/e2e/marketing.spec.ts (local demo only). */
const E2E_AUTOMATION_TOKEN = "e2e-automation-token-0123456789abcdef";

const PORT = Number(process.env.PORT ?? 3100);
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./src/tests/e2e",
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL, trace: "off" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  // Runs against a production build so tests match what Vercel serves.
  // No Supabase credentials are needed: Explore reads local seed data, and
  // AUXDROP_LOCAL_DEMO=1 turns on the in-memory auth/publish backend so the
  // sign-up → publish → project → profile flow runs end to end.
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: `npm run build && npx next start -p ${PORT}`,
        // Sign-ups whose username starts with "e2eadmin" are admins (local demo backend only).
        env: { ...(process.env as Record<string, string>), AUXDROP_LOCAL_DEMO: "1", AUXDROP_LOCAL_ADMINS: "e2eadmin*", AUTOMATION_API_TOKEN: E2E_AUTOMATION_TOKEN },
        url: baseURL,
        timeout: 180_000,
        // Set PW_REUSE_SERVER=1 to test against an already-running `npm run dev`.
        reuseExistingServer: process.env.PW_REUSE_SERVER === "1",
      },
});
