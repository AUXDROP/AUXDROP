/**
 * Run log for the lead jobs (marketing_cron_runs, migration
 * 20261219600000_marketing_cron_runs.sql) and the wrapper every run goes
 * through: skip overlapping runs and a second digest on the same day, record
 * the outcome, and tell the owner's Discord when a job fails.
 * Logging never breaks a job: before the migration is applied the jobs still
 * run and only console logging happens.
 */
import type { CronJob } from "./config";
import { JOBS, errorLine, postDiscord, type JobDeps, type JobStats } from "./jobs";
import { discordWebhookUrl } from "./config";

export type RunStatus = "running" | "ok" | "error" | "skipped";
export type RunTrigger = "cron" | "admin";

export interface CronRun {
  id: string;
  job: CronJob;
  trigger: RunTrigger;
  status: RunStatus;
  startedAt: string;
  finishedAt: string | null;
  stats: JobStats;
  error: string | null;
}

export interface CronRunLog {
  /** Returns the run id, or null when the log isn't available. */
  start(job: CronJob, trigger: RunTrigger): Promise<string | null>;
  finish(id: string | null, status: Exclude<RunStatus, "running">, stats: JobStats, error?: string | null): Promise<void>;
  recent(opts: { job?: CronJob; limit: number }): Promise<CronRun[]>;
  purge(olderThanDays: number): Promise<void>;
}

/** A run still marked "running" after this long is treated as dead (the function limit is 60 s). */
export const STALE_RUN_MS = 10 * 60 * 1000;
/** Vercel can deliver a cron event twice; a digest within this window counts as already sent. */
export const DIGEST_DEDUPE_MS = 20 * 60 * 60 * 1000;
export const RUN_LOG_RETENTION_DAYS = 30;

export interface RunResult {
  job: CronJob;
  status: Exclude<RunStatus, "running">;
  stats: JobStats;
  reason?: string;
  error?: string;
}

/** Why this run should be skipped, if at all. Pure. */
export function skipReason(job: CronJob, trigger: RunTrigger, recent: CronRun[], now: number): string | null {
  for (const r of recent) {
    if (r.job !== job) continue;
    const age = now - Date.parse(r.startedAt);
    if (r.status === "running" && age < STALE_RUN_MS) return "Another run of this job is still in progress.";
    if (job === "digest" && trigger === "cron" && r.status === "ok" && age < DIGEST_DEDUPE_MS) return "Today's digest was already sent.";
  }
  return null;
}

export async function runCronJob(job: CronJob, trigger: RunTrigger, deps: JobDeps, log: CronRunLog): Promise<RunResult> {
  const recent = await log.recent({ job, limit: 10 }).catch(() => [] as CronRun[]);
  const why = skipReason(job, trigger, recent, deps.now());
  if (why) {
    await log.finish(await log.start(job, trigger), "skipped", {}, why);
    return { job, status: "skipped", stats: {}, reason: why };
  }
  const id = await log.start(job, trigger);
  try {
    const out = await JOBS[job]({ ...deps, purgeRuns: () => log.purge(RUN_LOG_RETENTION_DAYS) });
    if (out.skipped) {
      await log.finish(id, "skipped", out.stats, out.skipped);
      return { job, status: "skipped", stats: out.stats, reason: out.skipped };
    }
    await log.finish(id, "ok", out.stats);
    console.info(`[cron] ${job} ok`, JSON.stringify(out.stats));
    return { job, status: "ok", stats: out.stats };
  } catch (e) {
    const line = errorLine(job, e);
    console.error(`[cron] ${line}`);
    await log.finish(id, "error", {}, line.slice(0, 1000));
    await postDiscord(deps.fetch, discordWebhookUrl(deps.env), line);
    return { job, status: "error", stats: {}, error: line };
  }
}
