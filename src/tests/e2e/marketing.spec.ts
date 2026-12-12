import { expect, test } from "@playwright/test";
import { signUp, uniqueUser } from "./helpers";

// Same value as playwright.config.ts (local demo server only).
const CRON_SECRET = "e2e-cron-secret-0123456789abcdef";

test.describe("lead jobs", () => {
  test("the cron routes need CRON_SECRET", async ({ request }) => {
    expect((await request.get("/api/cron/digest")).status()).toBe(401);
    expect((await request.get("/api/cron/digest", { headers: { authorization: "Bearer wrong-secret-wrong-secret" } })).status()).toBe(401);
    expect((await request.get("/api/cron/nope", { headers: { authorization: `Bearer ${CRON_SECRET}` } })).status()).toBe(404);
    const digest = await request.get("/api/cron/digest", { headers: { authorization: `Bearer ${CRON_SECRET}` } });
    expect(digest.status()).toBe(200);
    expect(["ok", "skipped"]).toContain((await digest.json()).status);
  });

  test("a found lead gets a draft from Run now, an admin reviews it and marks it sent", async ({ page, request }, info) => {
    const id = `${info.project.name}${Date.now().toString(36)}`;
    const author = `e2eaudio${id}`.toLowerCase();
    const ingest = await request.post("/api/local-marketing", {
      data: {
        leads: [
          {
            source: "reddit",
            externalId: `t3_${id}`,
            url: `https://www.reddit.com/r/GameAudio/comments/${id}/loop/`,
            title: `Looping seam click sound ${id}`,
            text: "I get a pop when looping my ambience in Unity",
            author,
            community: "r/GameAudio",
          },
          { source: "reddit", externalId: `t3_x${id}`, url: "https://www.reddit.com/r/gamedev/x", title: "Best pizza?", text: "" },
        ],
      },
    });
    expect(ingest.status()).toBe(200);
    const body = await ingest.json();
    expect(body.results.map((r: { result: string }) => r.result)).toEqual(["created", "irrelevant"]);
    expect(body.alert).toContain("1 new lead");
    const leadId = body.results[0].id as string;

    // Non-admins get the 404 page.
    await signUp(page, "/account", uniqueUser("e2eplain"));
    await page.goto("/admin/leads");
    await expect(page.getByTestId("admin")).toHaveCount(0);

    await page.context().clearCookies();
    await signUp(page, "/account", uniqueUser("e2eadmin"));
    await page.goto("/admin/leads?status=all");
    const jobs = page.getByTestId("lead-jobs");
    await jobs.locator("summary").click();
    await jobs.getByTestId("run-drafts").click();
    await expect(jobs.getByTestId("job-note")).toContainText("Outreach drafts: Done");
    await expect(jobs.locator('[data-job="drafts"]').getByTestId("job-last-run")).toContainText("ok");
    await page.goto("/admin/leads");
    const card = page.locator(`[data-lead-id="${leadId}"]`);
    await expect(card).toBeVisible();
    await expect(card.getByTestId("lead-status")).toHaveText("Drafted");
    await expect(card.getByTestId("lead-draft")).toHaveValue(/Disclosure: I'm building AUXDROP/);
    await expect(card.getByTestId("lead-title")).toHaveAttribute("rel", "noopener noreferrer nofollow ugc");

    await card.getByTestId("lead-draft").fill("Totally compatible with every engine!");
    await card.getByTestId("save-draft").click();
    await expect(card.getByRole("alert")).toContainText("compatibility");

    await card.getByTestId("lead-draft").fill("MP3 encoder padding causes that pop: loop from WAV with smpl loop points.");
    await card.getByTestId("save-draft").click();
    await expect(card.getByRole("alert")).toHaveCount(0);
    await card.getByTestId("mark-contacted").click();
    await page.goto("/admin/leads?status=contacted");
    await expect(page.locator(`[data-lead-id="${leadId}"]`).getByTestId("lead-status")).toHaveText("Contacted");
  });

  test("the public opt-out page stops future leads from that person", async ({ page, request }, info) => {
    const handle = `e2eoptout${info.project.name}${Date.now().toString(36)}`.toLowerCase();
    await page.goto("/opt-out");
    await page.getByLabel("Where did we reach you?").selectOption("any");
    await page.getByLabel(/Your username/).fill(`https://www.reddit.com/user/${handle}`);
    await page.getByTestId("opt-out-submit").click();
    await expect(page.getByTestId("opt-out-done")).toBeVisible();

    const res = await request.post("/api/local-marketing", {
      data: { leads: [{ source: "reddit", externalId: `t3_${handle}`, url: "https://www.reddit.com/r/GameAudio/y", title: "Seamless loop help", author: handle }] },
    });
    expect((await res.json()).results[0].result).toBe("opted_out");
  });
});
