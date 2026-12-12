import { expect, test } from "@playwright/test";
import { signUp, uniqueUser } from "./helpers";

// Same value as playwright.config.ts (local demo server only).
const TOKEN = "e2e-automation-token-0123456789abcdef";
const auth = { authorization: `Bearer ${TOKEN}` };

test.describe("marketing automation", () => {
  test("the n8n endpoints need the token", async ({ request }) => {
    expect((await request.post("/api/automation/leads", { data: { leads: [] } })).status()).toBe(401);
    expect((await request.get("/api/automation/digest", { headers: { authorization: "Bearer wrong-token-wrong-token-wrong-token" } })).status()).toBe(401);
    expect((await request.get("/api/automation/digest", { headers: auth })).status()).toBe(200);
  });

  test("a lead from n8n gets a draft, an admin reviews it and marks it sent", async ({ page, request }, info) => {
    const id = `${info.project.name}${Date.now().toString(36)}`;
    const author = `e2eaudio${id}`.toLowerCase();
    const ingest = await request.post("/api/automation/leads", {
      headers: auth,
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

    const draft = await request.post(`/api/automation/leads/${leadId}/draft`, {
      headers: auth,
      data: { source: "claude", draft: "Your loops will be engine-ready everywhere!" },
    });
    expect(await draft.json()).toMatchObject({ ok: true, usedTemplate: true });

    // Non-admins get the 404 page.
    await signUp(page, "/account", uniqueUser("e2eplain"));
    await page.goto("/admin/leads");
    await expect(page.getByTestId("admin")).toHaveCount(0);

    await page.context().clearCookies();
    await signUp(page, "/account", uniqueUser("e2eadmin"));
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

    const res = await request.post("/api/automation/leads", {
      headers: auth,
      data: { leads: [{ source: "reddit", externalId: `t3_${handle}`, url: "https://www.reddit.com/r/GameAudio/y", title: "Seamless loop help", author: handle }] },
    });
    expect((await res.json()).results[0].result).toBe("opted_out");
  });
});
