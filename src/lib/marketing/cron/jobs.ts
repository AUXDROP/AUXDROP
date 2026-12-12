/**
 * The four scheduled jobs that replaced the n8n workflows. They only READ
 * public data (Reddit API, itch.io RSS), store leads, write drafts for a
 * person to review, and post alerts to the owner's own Discord webhook.
 * Nothing is ever posted, commented, emailed or DMed to anyone else.
 */
import { getSiteUrl } from "../../env";
import { discordSafe, dailyDigest, draftQueue, ingestLeads, saveAutomationDraft, type MarketingBackend } from "../service";
import type { RawLead } from "../types";
import { claudeDraftsEnabled, discordWebhookUrl, ITCH_USER_AGENT, redditCredentials, type CronJob } from "./config";
import { fetchWithRetry, type Fetch } from "./http";
import { ITCH_FEEDS, REDDIT_QUERY, REDDIT_SUBREDDITS, itchItemsToLeads, parseRssItems, redditListingToLeads } from "./sources";

export type JobStats = Record<string, number | string>;

export interface JobOutcome {
  stats: JobStats;
  /** Set when the job had nothing it could do (e.g. not configured). */
  skipped?: string;
}

export interface JobDeps {
  backend: MarketingBackend;
  fetch: Fetch;
  env: NodeJS.ProcessEnv;
  now: () => number;
  /** Claude draft for a prompt, or null (refusal / error / off). */
  claude: (prompt: string) => Promise<string | null>;
  /** Purge old run-log rows (called by the digest). */
  purgeRuns?: () => Promise<void>;
  site?: string;
}

/** Post to the owner's Discord webhook only. Mentions are disabled. Never throws. */
export async function postDiscord(f: Fetch, url: string | null, content: string): Promise<boolean> {
  if (!url || !content) return false;
  try {
    const res = await fetchWithRetry(f, url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: content.slice(0, 1900), allowed_mentions: { parse: [] } }),
    });
    if (!res.ok) console.error(`[cron] Discord webhook answered ${res.status}`);
    return res.ok;
  } catch (e) {
    console.error("[cron] Discord webhook failed:", (e as Error).message);
    return false;
  }
}

/** Classify, dedupe and store raw leads in batches of 50, then alert Discord about the new ones. */
export async function ingestAndAlert(deps: JobDeps, leads: RawLead[]): Promise<JobStats> {
  const stats: Record<string, number> = { fetched: leads.length, created: 0, duplicate: 0, irrelevant: 0, opted_out: 0, invalid: 0 };
  const alerts: string[] = [];
  for (let i = 0; i < leads.length; i += 50) {
    const res = await ingestLeads(deps.backend, { leads: leads.slice(i, i + 50) });
    if (!res.ok) throw new Error(res.error);
    for (const r of res.results) stats[r.result] = (stats[r.result] ?? 0) + 1;
    if (res.alert) alerts.push(res.alert);
  }
  const hook = discordWebhookUrl(deps.env);
  for (const a of alerts) await postDiscord(deps.fetch, hook, a);
  return stats;
}

async function redditJob(deps: JobDeps): Promise<JobOutcome> {
  const creds = redditCredentials(deps.env);
  if (!creds) return { stats: {}, skipped: "Reddit isn't set up (REDDIT_CLIENT_ID, REDDIT_CLIENT_SECRET, REDDIT_USER_AGENT)." };
  // App-only OAuth: a read-only token that can't post, comment, vote or message.
  const tokenRes = await fetchWithRetry(deps.fetch, "https://www.reddit.com/api/v1/access_token", {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
      "user-agent": creds.userAgent,
    },
    body: "grant_type=client_credentials",
  });
  if (!tokenRes.ok) throw new Error(`Reddit token request failed (HTTP ${tokenRes.status}).`);
  const token = ((await tokenRes.json()) as { access_token?: string }).access_token;
  if (!token) throw new Error("Reddit returned no access token.");

  const q = new URLSearchParams({ q: REDDIT_QUERY, restrict_sr: "1", sort: "new", t: "day", limit: "100", raw_json: "1" });
  const searchRes = await fetchWithRetry(deps.fetch, `https://oauth.reddit.com/r/${REDDIT_SUBREDDITS.join("+")}/search?${q}`, {
    headers: { authorization: `Bearer ${token}`, "user-agent": creds.userAgent },
  });
  if (!searchRes.ok) throw new Error(`Reddit search failed (HTTP ${searchRes.status}).`);
  const leads = redditListingToLeads(await searchRes.json(), deps.now());
  return { stats: await ingestAndAlert(deps, leads) };
}

async function itchJob(deps: JobDeps): Promise<JobOutcome> {
  const items = [];
  const failures: string[] = [];
  for (const feed of ITCH_FEEDS) {
    try {
      const res = await fetchWithRetry(deps.fetch, feed, { headers: { "user-agent": ITCH_USER_AGENT, accept: "application/rss+xml, application/xml" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const xml = await res.text();
      items.push(...parseRssItems(xml.slice(0, 2_000_000)));
    } catch (e) {
      failures.push(`${feed.split("/").pop()}: ${(e as Error).message}`);
    }
  }
  if (failures.length === ITCH_FEEDS.length) throw new Error(`Every itch.io feed failed (${failures.join("; ")}).`);
  const stats = await ingestAndAlert(deps, itchItemsToLeads(items, deps.now()));
  if (failures.length) stats.feedErrors = failures.join("; ").slice(0, 300);
  return { stats };
}

/** How long the drafts job keeps starting new drafts (the route's maxDuration is 60 s). */
export const DRAFTS_TIME_BUDGET_MS = 40_000;
const DRAFTS_CONCURRENCY = 4;

async function draftsJob(deps: JobDeps): Promise<JobOutcome> {
  const useClaude = claudeDraftsEnabled(deps.env);
  const queue = await draftQueue(deps.backend, 20);
  const deadline = deps.now() + DRAFTS_TIME_BUDGET_MS;
  const stats = { waiting: queue.length, drafted: 0, claude: 0, template: 0, claudeRejected: 0, failed: 0, deferred: 0 };
  for (let i = 0; i < queue.length; i += DRAFTS_CONCURRENCY) {
    if (deps.now() > deadline) {
      stats.deferred = queue.length - i;
      break;
    }
    await Promise.all(
      queue.slice(i, i + DRAFTS_CONCURRENCY).map(async (lead) => {
        const text = useClaude ? await deps.claude(lead.prompt) : null;
        const res = await saveAutomationDraft(deps.backend, lead.id, { draft: text, source: text ? "claude" : "template" });
        if (!res.ok) {
          stats.failed++;
          return;
        }
        stats.drafted++;
        if (res.usedTemplate) stats.template++;
        else stats.claude++;
        if (text && res.usedTemplate) stats.claudeRejected++;
      }),
    );
  }
  if (stats.drafted) {
    const site = deps.site ?? getSiteUrl(deps.env);
    await postDiscord(
      deps.fetch,
      discordWebhookUrl(deps.env),
      `**${stats.drafted} outreach draft${stats.drafted === 1 ? "" : "s"} ready for review.** Nothing was sent. Review, edit and send by hand: <${site}/admin/leads>`,
    );
  }
  return { stats };
}

async function digestJob(deps: JobDeps): Promise<JobOutcome> {
  const res = await dailyDigest(deps.backend, deps.site);
  await deps.purgeRuns?.();
  const posted = await postDiscord(deps.fetch, discordWebhookUrl(deps.env), res.message);
  return { stats: { purged: res.purged, new: res.counts.new, drafted: res.counts.drafted, last24h: res.counts.last24h, posted: posted ? 1 : 0 } };
}

export const JOBS: Record<CronJob, (deps: JobDeps) => Promise<JobOutcome>> = {
  reddit: redditJob,
  itch: itchJob,
  drafts: draftsJob,
  digest: digestJob,
};

/** A short, safe error line for Discord and the run log (no stack, no URLs with secrets). */
export function errorLine(job: CronJob, e: unknown): string {
  return `AUXDROP lead job "${job}" failed: ${discordSafe((e as Error)?.message ?? String(e), 300)}`;
}
