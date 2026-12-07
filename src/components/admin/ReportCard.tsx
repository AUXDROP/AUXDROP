"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { reviewReportAction, setHiddenAction } from "@/app/admin/actions";
import { inputClass } from "@/components/forms/Field";
import type { AdminReport } from "@/lib/moderation/service";
import { formatUtc } from "@/lib/moderation/format";
import {
  REPORT_REASON_LABELS,
  REPORT_STATUS_LABELS,
  REPORT_TARGET_LABELS,
  type ReportStatus,
} from "@/lib/validation/moderation";

const STATUS_STYLE: Record<ReportStatus, string> = {
  open: "border-status-warning/50 text-status-warning",
  reviewing: "border-status-info/50 text-status-info",
  resolved: "border-status-success/50 text-status-success",
  dismissed: "border-ax-border text-ax-muted",
};

/** One report in the admin queue, with status and hide/unhide actions. */
export function ReportCard({ report }: { report: AdminReport }) {
  const router = useRouter();
  const [note, setNote] = useState(report.resolutionNote);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const t = report.target;

  function run(fn: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    start(async () => {
      const res = await fn();
      if (!res.ok) setError(res.error ?? "Something went wrong.");
      else router.refresh();
    });
  }
  const setStatus = (status: ReportStatus) => run(() => reviewReportAction({ reportId: report.id, status, note }));
  const setHidden = (hidden: boolean) =>
    run(() => setHiddenAction({ targetType: report.targetType, targetId: report.targetId, hidden, reportId: report.id, note }));

  const btn = "rounded-md border px-3 py-1.5 text-xs font-semibold disabled:opacity-50";

  return (
    <article
      data-testid="report-card"
      data-report-id={report.id}
      data-status={report.status}
      className="flex flex-col gap-3 rounded-lg border border-ax-border bg-ax-dark p-4"
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={clsx("rounded-full border px-2 py-0.5 font-semibold uppercase tracking-wide", STATUS_STYLE[report.status])} data-testid="report-status">
          {REPORT_STATUS_LABELS[report.status]}
        </span>
        <span className="rounded-full border border-ax-border px-2 py-0.5 text-ax-silver">{REPORT_TARGET_LABELS[report.targetType]}</span>
        <span className="font-semibold text-ax-white">{REPORT_REASON_LABELS[report.reason]?.label ?? report.reason}</span>
        <span className="tabular ml-auto text-ax-muted">{formatUtc(report.createdAt)}</span>
      </div>

      <div className="flex flex-col gap-1">
        {t ? (
          <p className="text-sm">
            {t.href && !t.hidden ? (
              <Link href={t.href} className="font-semibold hover:underline" data-testid="report-target">{t.label}</Link>
            ) : (
              <span className="font-semibold" data-testid="report-target">{t.label}</span>
            )}
            {t.ownerUsername && <span className="text-ax-silver"> by @{t.ownerUsername}</span>}
            {t.hidden && (
              <span className="ml-2 rounded border border-status-error/50 px-1.5 py-0.5 text-[11px] font-semibold text-status-error" data-testid="target-hidden">
                Hidden
              </span>
            )}
          </p>
        ) : (
          <p className="text-sm text-ax-muted">This content has been deleted.</p>
        )}
        <p className="text-xs text-ax-muted">Reported by {report.reporterUsername ? `@${report.reporterUsername}` : "a deleted account"}</p>
        {report.details && (
          <p className="mt-1 whitespace-pre-line rounded-md border border-ax-border bg-ax-black px-3 py-2 text-sm text-ax-silver" data-testid="report-details">
            {report.details}
          </p>
        )}
      </div>

      <label className="flex flex-col gap-1 text-xs text-ax-silver">
        Note (saved with the next action)
        <textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
      </label>

      {error && (
        <p role="alert" className="rounded-md border border-status-error/40 bg-status-error/10 px-3 py-2 text-sm text-status-error">{error}</p>
      )}

      <div className="flex flex-wrap gap-2">
        {t && !t.hidden && (
          <button type="button" disabled={pending} onClick={() => setHidden(true)} data-testid="hide-content"
            className={clsx(btn, "border-status-error/60 bg-status-error/10 text-status-error hover:bg-status-error/20")}>
            Hide {REPORT_TARGET_LABELS[report.targetType].toLowerCase()}
          </button>
        )}
        {t?.hidden && (
          <button type="button" disabled={pending} onClick={() => setHidden(false)} data-testid="unhide-content" className={clsx(btn, "border-ax-border hover:border-ax-silver")}>
            Unhide
          </button>
        )}
        {report.status === "open" && (
          <button type="button" disabled={pending} onClick={() => setStatus("reviewing")} data-testid="mark-reviewing" className={clsx(btn, "border-ax-border hover:border-ax-silver")}>
            Mark reviewing
          </button>
        )}
        {report.status !== "resolved" && (
          <button type="button" disabled={pending} onClick={() => setStatus("resolved")} data-testid="mark-resolved" className={clsx(btn, "border-ax-border hover:border-ax-silver")}>
            Resolve
          </button>
        )}
        {report.status !== "dismissed" && (
          <button type="button" disabled={pending} onClick={() => setStatus("dismissed")} data-testid="mark-dismissed" className={clsx(btn, "border-ax-border hover:border-ax-silver")}>
            Dismiss
          </button>
        )}
        {(report.status === "resolved" || report.status === "dismissed") && (
          <button type="button" disabled={pending} onClick={() => setStatus("open")} data-testid="reopen" className={clsx(btn, "border-ax-border hover:border-ax-silver")}>
            Reopen
          </button>
        )}
      </div>
    </article>
  );
}
