"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { runLeadJobAction } from "@/app/admin/leads/actions";
import { CRON_JOBS, CRON_JOB_LABELS, CRON_JOB_SCHEDULE_UTC, summarizeStats, type CronJob } from "@/lib/marketing/cron/format";
import type { CronRun } from "@/lib/marketing/cron/runs";
import { formatUtc } from "@/lib/moderation/format";

const STATUS_STYLE: Record<CronRun["status"], string> = {
  running: "text-status-info",
  ok: "text-status-success",
  skipped: "text-ax-muted",
  error: "text-status-error",
};

/** The four scheduled lead jobs: when each last ran, and a Run now button. */
export function LeadJobs({ runs, cronConfigured }: { runs: CronRun[]; cronConfigured: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<CronJob | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  function run(job: CronJob) {
    setNote(null);
    setBusy(job);
    start(async () => {
      const res = await runLeadJobAction(job);
      setNote(res.ok ? { ok: true, text: `${CRON_JOB_LABELS[job]}: ${res.message}` } : { ok: false, text: `${CRON_JOB_LABELS[job]}: ${res.error}` });
      setBusy(null);
      router.refresh();
    });
  }

  return (
    <details className="rounded-lg border border-ax-border bg-ax-dark/40 px-4 py-3 text-xs" data-testid="lead-jobs">
      <summary className="cursor-pointer font-semibold text-ax-silver">Scheduled jobs</summary>
      {!cronConfigured && (
        <p className="mt-2 text-status-warning">CRON_SECRET isn&apos;t set, so Vercel Cron can&apos;t run these yet. Run now still works.</p>
      )}
      <ul className="mt-3 flex flex-col gap-2">
        {CRON_JOBS.map((job) => {
          const last = runs.find((r) => r.job === job);
          return (
            <li key={job} className="flex flex-wrap items-center gap-x-3 gap-y-1" data-job={job}>
              <span className="w-32 font-semibold text-ax-white">{CRON_JOB_LABELS[job]}</span>
              <span className="tabular text-ax-muted">daily {CRON_JOB_SCHEDULE_UTC[job]} UTC</span>
              <span className="min-w-0 flex-1 text-ax-silver" data-testid="job-last-run">
                {last ? (
                  <>
                    <span className={clsx("font-semibold", STATUS_STYLE[last.status])}>{last.status}</span>{" "}
                    <span className="tabular">{formatUtc(last.startedAt)}</span>
                    {last.trigger === "admin" && " (run now)"} · {last.error ?? summarizeStats(last.stats)}
                  </>
                ) : (
                  "not run yet"
                )}
              </span>
              <button
                type="button"
                onClick={() => run(job)}
                disabled={pending}
                className="rounded-md border border-ax-border px-3 py-1 font-semibold hover:border-ax-silver disabled:opacity-50"
                data-testid={`run-${job}`}
              >
                {busy === job ? "Running…" : "Run now"}
              </button>
            </li>
          );
        })}
      </ul>
      {note && (
        <p role={note.ok ? "status" : "alert"} className={clsx("mt-3", note.ok ? "text-ax-silver" : "text-status-error")} data-testid="job-note">
          {note.text}
        </p>
      )}
    </details>
  );
}
