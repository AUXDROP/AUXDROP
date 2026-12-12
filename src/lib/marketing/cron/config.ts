/**
 * Environment for the in-app lead monitors (Vercel Cron). All server-only values.
 *   CRON_SECRET                    Vercel sends it as "Authorization: Bearer <secret>" on every cron call (16+ chars).
 *   REDDIT_CLIENT_ID / _SECRET     a Reddit "script" or "web" app; app-only OAuth (read-only, can't post).
 *   REDDIT_USER_AGENT              e.g. "web:com.auxdrop.leads:v1.0 (by /u/yourname)" (Reddit requires a descriptive one).
 *   DISCORD_ALERT_WEBHOOK_URL      a webhook in the owner's own private channel (alerts + digest).
 *   ANTHROPIC_API_KEY + MARKETING_CLAUDE_DRAFTS=1   optional Claude-written drafts (template otherwise).
 */
import { createHash, timingSafeEqual } from "node:crypto";

export { CRON_JOBS, isCronJob, type CronJob } from "./format";

export const MIN_CRON_SECRET_LENGTH = 16;

export function cronSecret(env: NodeJS.ProcessEnv = process.env): string | null {
  const s = env.CRON_SECRET?.trim();
  return s && s.length >= MIN_CRON_SECRET_LENGTH ? s : null;
}

export type SecretCheck = "ok" | "not_configured" | "unauthorized";

/** Constant-time check of "Authorization: Bearer <CRON_SECRET>" (hashes first so lengths don't leak). */
export function checkCronSecret(header: string | null, env: NodeJS.ProcessEnv = process.env): SecretCheck {
  const expected = cronSecret(env);
  if (!expected) return "not_configured";
  const m = /^Bearer\s+(.+)$/i.exec(header?.trim() ?? "");
  if (!m) return "unauthorized";
  const a = createHash("sha256").update((m[1] ?? "").trim()).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b) ? "ok" : "unauthorized";
}

export interface RedditCredentials {
  clientId: string;
  clientSecret: string;
  userAgent: string;
}

export function redditCredentials(env: NodeJS.ProcessEnv = process.env): RedditCredentials | null {
  const clientId = env.REDDIT_CLIENT_ID?.trim();
  const clientSecret = env.REDDIT_CLIENT_SECRET?.trim();
  const userAgent = env.REDDIT_USER_AGENT?.trim();
  if (!clientId || !clientSecret || !userAgent) return null;
  return { clientId, clientSecret, userAgent };
}

const DISCORD_WEBHOOK = /^https:\/\/(?:canary\.|ptb\.)?(?:discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/;

/** Only a real Discord webhook URL is accepted, so alerts can't be pointed anywhere else. */
export function discordWebhookUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const v = env.DISCORD_ALERT_WEBHOOK_URL?.trim();
  return v && DISCORD_WEBHOOK.test(v) ? v : null;
}

export const CLAUDE_DRAFT_MODEL = "claude-opus-5-5";

export function claudeDraftsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.MARKETING_CLAUDE_DRAFTS?.trim() === "1" && !!env.ANTHROPIC_API_KEY?.trim();
}

/** Identifies the itch.io feed reader (public RSS). */
export const ITCH_USER_AGENT = "AUXDROP lead scanner (reads public RSS; +https://auxdrop.com/opt-out)";
