import type { JobStats } from "./jobs";

/** Client-safe (no Node imports): used by the admin Leads page too. */
export const CRON_JOBS = ["reddit", "itch", "drafts", "digest"] as const;
export type CronJob = (typeof CRON_JOBS)[number];

export function isCronJob(v: unknown): v is CronJob {
  return typeof v === "string" && (CRON_JOBS as readonly string[]).includes(v);
}

export const CRON_JOB_LABELS: Record<CronJob, string> = {
  reddit: "Reddit monitor",
  itch: "itch.io scanner",
  drafts: "Outreach drafts",
  digest: "Daily digest",
};

/** When each job runs (vercel.json, UTC). */
export const CRON_JOB_SCHEDULE_UTC: Record<CronJob, string> = {
  reddit: "12:00",
  itch: "12:30",
  drafts: "13:00",
  digest: "14:00",
};

/** "created 3 · duplicate 5" (zero counts left out). */
export function summarizeStats(stats: JobStats): string {
  const parts = Object.entries(stats)
    .filter(([, v]) => v !== 0 && v !== "")
    .map(([k, v]) => `${k} ${v}`);
  return parts.length ? parts.join(" · ") : "nothing new";
}
