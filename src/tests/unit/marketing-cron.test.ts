import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { CRON_JOBS, checkCronSecret, claudeDraftsEnabled, discordWebhookUrl, redditCredentials } from "@/lib/marketing/cron/config";
import { itchItemsToLeads, parseRssItems, redditListingToLeads } from "@/lib/marketing/cron/sources";
import { runCronJob, skipReason, type CronRun } from "@/lib/marketing/cron/runs";
import { createLocalCronRunLog, resetLocalCronRuns } from "@/lib/marketing/cron/run-log";
import type { JobDeps } from "@/lib/marketing/cron/jobs";
import { summarizeStats } from "@/lib/marketing/cron/format";
import { createLocalMarketingBackend, resetLocalMarketing } from "@/lib/marketing/local-backend";

const NOW = Date.parse("2026-12-12T12:00:00Z");
const SITE = "https://auxdrop.com";
const HOOK = "https://discord.com/api/webhooks/123456/abc_DEF-ghi";
const env = (extra: Record<string, string> = {}) => ({ DISCORD_ALERT_WEBHOOK_URL: HOOK, ...extra }) as unknown as NodeJS.ProcessEnv;
const REDDIT_ENV = { REDDIT_CLIENT_ID: "id", REDDIT_CLIENT_SECRET: "secret", REDDIT_USER_AGENT: "web:com.auxdrop.leads:v1.0 (by /u/test)" };

const redditPost = (id: string, extra: object = {}) => ({
  data: {
    name: `t3_${id}`,
    permalink: `/r/GameAudio/comments/${id}/loop/`,
    title: "Looping seam click sound in Unity",
    selftext: "There's a pop when my ambience loops",
    author: `user${id}`,
    subreddit: "GameAudio",
    created_utc: NOW / 1000 - 3600,
    ...extra,
  },
});

const RSS = `<?xml version="1.0"?><rss><channel><title>itch</title>
<item><title><![CDATA[Forest Ambience Pack (WAV)]]></title><link>https://foleyfox.itch.io/forest-ambience</link>
<description><![CDATA[<p>40 WAV ambience loops &amp; one-shots, zip download</p>]]></description><pubDate>Fri, 11 Dec 2026 10:00:00 GMT</pubDate></item>
<item><title>Old pack</title><link>https://old.itch.io/x</link><description>wav</description><pubDate>Mon, 01 Dec 2025 10:00:00 GMT</pubDate></item>
<item><title>Not itch</title><link>https://evil.example.com/x</link><description>wav</description><pubDate>Fri, 11 Dec 2026 10:00:00 GMT</pubDate></item>
</channel></rss>`;

interface Call {
  url: string;
  method: string;
  body?: string;
  headers: Record<string, string>;
}

/** A fetch stand-in that records every request and answers by URL. */
function fakeFetch(routes: Record<string, (c: Call) => Response>) {
  const calls: Call[] = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const c: Call = { url, method: init?.method ?? "GET", body: init?.body as string | undefined, headers: Object.fromEntries(Object.entries((init?.headers as Record<string, string>) ?? {})) };
    calls.push(c);
    const key = Object.keys(routes).find((k) => url.startsWith(k));
    if (!key) return new Response("not found", { status: 404 });
    return routes[key]!(c);
  }) as typeof fetch;
  return { f, calls };
}

const discordOk = () => new Response(null, { status: 204 });

function deps(f: typeof fetch, e: NodeJS.ProcessEnv, claude: JobDeps["claude"] = async () => null): JobDeps {
  return { backend: createLocalMarketingBackend(() => NOW), fetch: f, env: e, now: () => NOW, claude, site: SITE };
}

beforeEach(() => {
  resetLocalMarketing();
  resetLocalCronRuns();
});

describe("cron config", () => {
  it("needs a 16+ character CRON_SECRET and the exact bearer token", () => {
    const e = { CRON_SECRET: "s".repeat(20) } as unknown as NodeJS.ProcessEnv;
    expect(checkCronSecret(`Bearer ${"s".repeat(20)}`, {} as NodeJS.ProcessEnv)).toBe("not_configured");
    expect(checkCronSecret("Bearer short", { CRON_SECRET: "short" } as unknown as NodeJS.ProcessEnv)).toBe("not_configured");
    expect(checkCronSecret(`Bearer ${"s".repeat(20)}`, e)).toBe("ok");
    expect(checkCronSecret(`Bearer ${"s".repeat(19)}`, e)).toBe("unauthorized");
    expect(checkCronSecret("s".repeat(20), e)).toBe("unauthorized");
    expect(checkCronSecret(null, e)).toBe("unauthorized");
  });

  it("accepts only real Discord webhook URLs", () => {
    expect(discordWebhookUrl(env())).toBe(HOOK);
    for (const bad of ["https://example.com/api/webhooks/1/x", "http://discord.com/api/webhooks/1/x", "https://discord.com/api/webhooks/1/x/../../y"]) {
      expect(discordWebhookUrl({ DISCORD_ALERT_WEBHOOK_URL: bad } as unknown as NodeJS.ProcessEnv)).toBeNull();
    }
  });

  it("Reddit needs all three values; Claude drafts need the flag and a key", () => {
    expect(redditCredentials({ REDDIT_CLIENT_ID: "a" } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(redditCredentials(REDDIT_ENV as unknown as NodeJS.ProcessEnv)).not.toBeNull();
    expect(claudeDraftsEnabled({ ANTHROPIC_API_KEY: "k" } as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(claudeDraftsEnabled({ ANTHROPIC_API_KEY: "k", MARKETING_CLAUDE_DRAFTS: "1" } as unknown as NodeJS.ProcessEnv)).toBe(true);
  });

  it("vercel.json schedules every job once a day (works on the Hobby plan)", () => {
    const v = JSON.parse(readFileSync(path.resolve(__dirname, "../../../vercel.json"), "utf8")) as { crons: { path: string; schedule: string }[] };
    expect(v.crons.map((c) => c.path).sort()).toEqual(CRON_JOBS.map((j) => `/api/cron/${j}`).sort());
    for (const c of v.crons) expect(c.schedule).toMatch(/^\d{1,2} \d{1,2} \* \* \*$/);
  });
});

describe("sources", () => {
  it("maps Reddit posts and skips locked, NSFW, deleted and old ones", () => {
    const leads = redditListingToLeads(
      {
        data: {
          children: [
            redditPost("a"),
            redditPost("b", { locked: true }),
            redditPost("c", { over_18: true }),
            redditPost("d", { author: "[deleted]" }),
            redditPost("e", { created_utc: NOW / 1000 - 72 * 3600 }),
            redditPost("f", { removed_by_category: "moderator" }),
          ],
        },
      },
      NOW,
    );
    expect(leads).toHaveLength(1);
    expect(leads[0]).toMatchObject({ source: "reddit", externalId: "t3_a", url: "https://www.reddit.com/r/GameAudio/comments/a/loop/", community: "r/GameAudio", author: "usera" });
    expect(redditListingToLeads(null, NOW)).toEqual([]);
  });

  it("reads RSS and keeps only recent itch.io pages", () => {
    const items = parseRssItems(RSS);
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ title: "Forest Ambience Pack (WAV)", link: "https://foleyfox.itch.io/forest-ambience" });
    expect(items[0]!.description).toContain("40 WAV ambience loops & one-shots");
    const leads = itchItemsToLeads(items, NOW);
    expect(leads).toHaveLength(1);
    expect(leads[0]).toMatchObject({ source: "itch", author: "foleyfox", authorUrl: "https://foleyfox.itch.io" });
  });
});

describe("jobs", () => {
  it("Reddit job: read-only app token, search, store, alert only the owner's Discord", async () => {
    const { f, calls } = fakeFetch({
      "https://www.reddit.com/api/v1/access_token": () => Response.json({ access_token: "tok" }),
      "https://oauth.reddit.com/r/": () => Response.json({ data: { children: [redditPost("a"), redditPost("z", { title: "Best pizza?", selftext: "" })] } }),
      [HOOK]: discordOk,
    });
    const log = createLocalCronRunLog(() => NOW);
    const res = await runCronJob("reddit", "cron", deps(f, env(REDDIT_ENV)), log);
    expect(res.status).toBe("ok");
    expect(res.stats).toMatchObject({ fetched: 2, created: 1, irrelevant: 1 });
    expect(calls[0]!.body).toBe("grant_type=client_credentials");
    expect(calls[1]!.headers.authorization).toBe("Bearer tok");
    expect(calls[1]!.headers["user-agent"]).toContain("/u/test");
    // Every non-GET request goes to Reddit's token endpoint or the owner's webhook. Nothing is posted anywhere else.
    for (const c of calls.filter((x) => x.method !== "GET")) expect([HOOK, "https://www.reddit.com/api/v1/access_token"]).toContain(c.url);
    const alert = JSON.parse(calls.find((c) => c.url === HOOK)!.body!);
    expect(alert.allowed_mentions).toEqual({ parse: [] });
    expect(alert.content).toContain("1 new lead");

    // Second run: deduped, no new alert.
    const again = await runCronJob("reddit", "cron", deps(f, env(REDDIT_ENV)), log);
    expect(again.stats).toMatchObject({ created: 0, duplicate: 1 });
    expect(calls.filter((c) => c.url === HOOK)).toHaveLength(1);
  });

  it("Reddit job is skipped (not failed) when Reddit isn't set up", async () => {
    const { f, calls } = fakeFetch({});
    const res = await runCronJob("reddit", "cron", deps(f, env()), createLocalCronRunLog(() => NOW));
    expect(res.status).toBe("skipped");
    expect(res.reason).toContain("REDDIT_CLIENT_ID");
    expect(calls).toHaveLength(0);
  });

  it("a failing job is logged as an error and reported to Discord", async () => {
    const { f, calls } = fakeFetch({ "https://www.reddit.com/api/v1/access_token": () => new Response("no", { status: 401 }), [HOOK]: discordOk });
    const log = createLocalCronRunLog(() => NOW);
    const res = await runCronJob("reddit", "cron", deps(f, env(REDDIT_ENV)), log);
    expect(res.status).toBe("error");
    expect(res.error).toContain("HTTP 401");
    expect(JSON.parse(calls.find((c) => c.url === HOOK)!.body!).content).toContain('"reddit" failed');
    const [run] = await log.recent({ job: "reddit", limit: 1 });
    expect(run).toMatchObject({ status: "error" });
  });

  it("itch job reads both feeds, survives one failing, and stores the WAV pack", async () => {
    const { f } = fakeFetch({
      "https://itch.io/game-assets/newest/tag-sound-effects.xml": () => new Response(RSS),
      "https://itch.io/game-assets/newest/tag-music.xml": () => new Response("down", { status: 503 }),
      [HOOK]: discordOk,
    });
    const res = await runCronJob("itch", "cron", deps(f, env()), createLocalCronRunLog(() => NOW));
    expect(res.status).toBe("ok");
    expect(res.stats.fetched).toBe(1);
    expect(String(res.stats.feedErrors)).toContain("tag-music.xml");
  }, 10_000);

  it("drafts job: Claude drafts that claim compatibility fall back to the template", async () => {
    const { f } = fakeFetch({
      "https://www.reddit.com/api/v1/access_token": () => Response.json({ access_token: "tok" }),
      "https://oauth.reddit.com/r/": () => Response.json({ data: { children: [redditPost("a"), redditPost("b")] } }),
      [HOOK]: discordOk,
    });
    const log = createLocalCronRunLog(() => NOW);
    const e = env({ ...REDDIT_ENV, ANTHROPIC_API_KEY: "k", MARKETING_CLAUDE_DRAFTS: "1" });
    await runCronJob("reddit", "cron", deps(f, e), log);
    let n = 0;
    const claude = async () => (n++ === 0 ? "Your loops will be engine-ready and compatible everywhere!" : null);
    const res = await runCronJob("drafts", "cron", deps(f, e, claude), log);
    expect(res.stats).toMatchObject({ waiting: 2, drafted: 2, template: 2, claudeRejected: 1 });
    const leads = await createLocalMarketingBackend(() => NOW).listLeads({ status: "drafted", limit: 10 });
    expect(leads).toHaveLength(2);
    for (const l of leads) expect(l.draft).not.toMatch(/engine-ready|compatible/i);
  });

  it("digest posts once a day; Run now can still send another", async () => {
    const { f, calls } = fakeFetch({ [HOOK]: discordOk });
    const log = createLocalCronRunLog(() => NOW);
    expect((await runCronJob("digest", "cron", deps(f, env()), log)).status).toBe("ok");
    const dup = await runCronJob("digest", "cron", deps(f, env()), log);
    expect(dup).toMatchObject({ status: "skipped", reason: "Today's digest was already sent." });
    expect((await runCronJob("digest", "admin", deps(f, env()), log)).status).toBe("ok");
    expect(calls.filter((c) => c.url === HOOK)).toHaveLength(2);
    expect(JSON.parse(calls[0]!.body!).content).toContain("daily digest");
  });
});

describe("run log", () => {
  const run = (over: Partial<CronRun>): CronRun => ({
    id: "1", job: "reddit", trigger: "cron", status: "ok", startedAt: new Date(NOW - 60_000).toISOString(), finishedAt: null, stats: {}, error: null, ...over,
  });
  it("skips while another run is in progress, but not after it went stale", () => {
    expect(skipReason("reddit", "cron", [run({ status: "running" })], NOW)).toContain("in progress");
    expect(skipReason("reddit", "cron", [run({ status: "running", startedAt: new Date(NOW - 11 * 60_000).toISOString() })], NOW)).toBeNull();
    expect(skipReason("reddit", "cron", [run({})], NOW)).toBeNull();
  });
  it("summarizes stats without zeros", () => {
    expect(summarizeStats({ created: 2, duplicate: 0, feedErrors: "" })).toBe("created 2");
    expect(summarizeStats({})).toBe("nothing new");
  });
});
