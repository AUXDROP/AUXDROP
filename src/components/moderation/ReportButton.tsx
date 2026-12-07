"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { fileReportAction } from "@/app/report-actions";
import { authUrl } from "@/lib/auth/redirect";
import { inputClass } from "@/components/forms/Field";
import {
  REPORT_REASONS,
  REPORT_REASON_LABELS,
  REPORT_TARGET_LABELS,
  type ReportReason,
  type ReportTarget,
} from "@/lib/validation/moderation";

/**
 * "Report" link + dialog for a project, profile, or challenge entry.
 * Signed-out visitors are sent to sign in and brought back here.
 */
export function ReportButton({
  targetType,
  targetId,
  targetLabel,
  className,
}: {
  targetType: ReportTarget;
  targetId: string;
  targetLabel: string;
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const uid = useId();
  const pathname = usePathname();
  const [reason, setReason] = useState<ReportReason | "">("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [sent, setSent] = useState(false);

  function open() {
    setError(null);
    setFieldError(null);
    dialog.current?.showModal();
  }
  function close() {
    dialog.current?.close();
    if (sent) {
      setSent(false);
      setReason("");
      setDetails("");
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!reason) return setFieldError("Pick a reason");
    setBusy(true);
    setError(null);
    setFieldError(null);
    try {
      const res = await fileReportAction({ targetType, targetId, reason, details });
      if (res.ok) return setSent(true);
      if (res.signedOut) return setSignedOut(true);
      setError(res.error);
      if (res.fieldErrors?.details) setFieldError(res.fieldErrors.details);
    } catch {
      setError("Couldn't send the report. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const kind = REPORT_TARGET_LABELS[targetType].toLowerCase();

  return (
    <>
      <button
        type="button"
        onClick={open}
        data-testid="report-button"
        className={clsx(
          "inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-ax-muted hover:text-ax-white",
          className,
        )}
      >
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
          <path d="M3 14V2.5M3 2.5h8l-1.5 3L11 8.5H3" strokeLinejoin="round" />
        </svg>
        Report<span className="sr-only"> {kind}</span>
      </button>

      <dialog
        ref={dialog}
        aria-labelledby={`${uid}-title`}
        data-testid="report-dialog"
        onClick={(e) => e.target === dialog.current && close()}
        className="m-auto w-[min(92vw,460px)] rounded-lg border border-ax-border bg-ax-dark p-0 text-ax-white backdrop:bg-black/70"
      >
        <div className="flex flex-col gap-4 p-5">
          <div>
            <h2 id={`${uid}-title`} className="font-display text-lg font-semibold">
              Report this {kind}
            </h2>
            <p className="mt-0.5 line-clamp-1 text-sm text-ax-silver">{targetLabel}</p>
          </div>

          {sent ? (
            <div className="flex flex-col gap-4" data-testid="report-sent">
              <p className="rounded-md border border-status-success/40 bg-status-success/10 px-3 py-2 text-sm text-status-success" role="status">
                Thanks. Your report was sent to the AUXDROP team for review.
              </p>
              <button type="button" onClick={close} className="self-end rounded-md border border-ax-border px-4 py-2 text-sm font-semibold hover:border-ax-silver">
                Done
              </button>
            </div>
          ) : signedOut ? (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-ax-silver">Sign in to send a report. You&apos;ll come back to this page.</p>
              <Link href={authUrl(pathname || "/")} data-testid="report-signin" className="self-start rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90">
                Sign in
              </Link>
            </div>
          ) : (
            <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-sm font-medium">What&apos;s wrong?</legend>
                {REPORT_REASONS.map((r) => (
                  <label
                    key={r}
                    className={clsx(
                      "flex cursor-pointer gap-3 rounded-md border px-3 py-2",
                      reason === r ? "border-ax-silver bg-ax-black" : "border-ax-border hover:border-ax-silver/60",
                    )}
                  >
                    <input
                      type="radio"
                      name={`${uid}-reason`}
                      value={r}
                      checked={reason === r}
                      onChange={() => setReason(r)}
                      className="mt-1 accent-[#FF3B30]"
                    />
                    <span className="flex flex-col">
                      <span className="text-sm font-semibold">{REPORT_REASON_LABELS[r].label}</span>
                      <span className="text-xs text-ax-silver">{REPORT_REASON_LABELS[r].hint}</span>
                    </span>
                  </label>
                ))}
              </fieldset>

              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${uid}-details`} className="text-sm font-medium">
                  Details {reason === "other" ? "" : <span className="text-ax-muted">(optional)</span>}
                </label>
                <textarea
                  id={`${uid}-details`}
                  rows={3}
                  maxLength={2000}
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  placeholder="Links to the original work, timestamps, anything that helps."
                  className={inputClass}
                />
              </div>

              {(fieldError || error) && (
                <p role="alert" data-testid="report-error" className="rounded-md border border-status-error/40 bg-status-error/10 px-3 py-2 text-sm text-status-error">
                  {fieldError ?? error}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <button type="button" onClick={close} className="rounded-md border border-ax-border px-4 py-2 text-sm font-semibold hover:border-ax-silver">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  data-testid="report-submit"
                  className="rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90 disabled:opacity-60"
                >
                  {busy ? "Sending…" : "Send report"}
                </button>
              </div>
            </form>
          )}
        </div>
      </dialog>
    </>
  );
}
