"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { sendInquiryAction } from "@/app/inquiry-actions";
import { authUrl } from "@/lib/auth/redirect";
import { inputClass } from "@/components/forms/Field";
import { INQUIRY_KINDS, INQUIRY_KIND_LABELS, type InquiryKind } from "@/lib/types";

/**
 * "Contact" button + dialog. The form goes to a server action: the creator's
 * email address never reaches the browser. AUXDROP emails the creator with
 * Reply-To set to the sender's account email, and keeps a copy in the
 * creator's inbox at /account/inquiries.
 */
export function ContactButton({
  username,
  displayName,
  packSlug = null,
  packTitle = null,
  signedIn,
  isSelf = false,
  className,
  label = "Contact",
}: {
  username: string;
  displayName: string;
  packSlug?: string | null;
  packTitle?: string | null;
  signedIn: boolean;
  isSelf?: boolean;
  className?: string;
  label?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const uid = useId();
  const pathname = usePathname();
  const [kind, setKind] = useState<InquiryKind>(packSlug ? "license" : "commission");
  const [studioName, setStudioName] = useState("");
  const [projectUrl, setProjectUrl] = useState("");
  const [subject, setSubject] = useState(packTitle ? `About ${packTitle}` : "");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [sent, setSent] = useState<null | "emailed" | "inbox">(null);

  if (isSelf) return null;

  const btn = clsx(
    "inline-flex items-center justify-center gap-1.5 rounded-lg border border-ax-border px-4 py-2 text-sm font-semibold hover:border-ax-silver",
    className,
  );

  if (!signedIn) {
    return (
      <Link href={authUrl(pathname || `/u/${username}`)} className={btn} data-testid="contact-signin">
        ✉ {label}
      </Link>
    );
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const res = await sendInquiryAction({ recipientUsername: username, packSlug, kind, studioName, projectUrl, subject, message });
      if (res.ok) return setSent(res.emailStatus === "sent" ? "emailed" : "inbox");
      setError(res.error);
      setFieldErrors(res.fieldErrors ?? {});
    } catch {
      setError("Couldn't send your message. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const close = () => dialog.current?.close();

  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()} className={btn} data-testid="contact-button">
        ✉ {label}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={`${uid}-title`}
        data-testid="contact-dialog"
        onClick={(e) => e.target === dialog.current && close()}
        className="m-auto w-[min(94vw,520px)] rounded-lg border border-ax-border bg-ax-dark p-0 text-ax-white backdrop:bg-black/70"
      >
        <div className="flex flex-col gap-4 p-5">
          <div>
            <h2 id={`${uid}-title`} className="font-display text-lg font-semibold">
              Contact {displayName}
            </h2>
            <p className="mt-0.5 text-sm text-ax-silver">
              {packTitle ? <>About the pack <span className="text-ax-white">{packTitle}</span>. </> : null}
              They get your message by email and reply to your account email. AUXDROP only passes contact along: agree on terms
              and payment directly.
            </p>
          </div>

          {sent ? (
            <div className="flex flex-col gap-4" data-testid="contact-sent">
              <p role="status" className="rounded-md border border-status-success/40 bg-status-success/10 px-3 py-2 text-sm text-status-success">
                {sent === "emailed"
                  ? `Sent. ${displayName} will reply to your account email.`
                  : `Sent to ${displayName}'s AUXDROP inbox. They'll reply to your account email.`}
              </p>
              <div className="flex justify-end gap-2">
                <Link href="/account/inquiries" className="rounded-md border border-ax-border px-4 py-2 text-sm font-semibold hover:border-ax-silver">
                  Your inquiries
                </Link>
                <button type="button" onClick={close} className="rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90">
                  Done
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
              <fieldset className="flex flex-wrap gap-2">
                <legend className="mb-1.5 text-sm font-medium">What is this about?</legend>
                {INQUIRY_KINDS.map((k) => (
                  <label
                    key={k}
                    className={clsx(
                      "cursor-pointer rounded-full border px-3 py-1.5 text-sm",
                      kind === k ? "border-ax-signal bg-ax-signal/15 text-ax-white" : "border-ax-border text-ax-silver hover:border-ax-silver",
                    )}
                  >
                    <input type="radio" className="sr-only" name={`${uid}-kind`} value={k} checked={kind === k} onChange={() => setKind(k)} />
                    {INQUIRY_KIND_LABELS[k]}
                  </label>
                ))}
              </fieldset>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm">
                  <span>Studio or game <span className="text-ax-muted">(optional)</span></span>
                  <input value={studioName} onChange={(e) => setStudioName(e.target.value)} maxLength={80} className={inputClass} data-testid="contact-studio" />
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  <span>Project link <span className="text-ax-muted">(optional, https)</span></span>
                  <input
                    value={projectUrl}
                    onChange={(e) => setProjectUrl(e.target.value)}
                    type="url"
                    inputMode="url"
                    placeholder="https://"
                    maxLength={500}
                    aria-invalid={!!fieldErrors.projectUrl}
                    className={inputClass}
                  />
                  {fieldErrors.projectUrl && <span className="text-xs text-status-error">{fieldErrors.projectUrl}</span>}
                </label>
              </div>
              <label className="flex flex-col gap-1 text-sm">
                <span>Subject</span>
                <input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  maxLength={120}
                  required
                  aria-invalid={!!fieldErrors.subject}
                  className={inputClass}
                  data-testid="contact-subject"
                />
                {fieldErrors.subject && <span className="text-xs text-status-error">{fieldErrors.subject}</span>}
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span>Message</span>
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  rows={6}
                  maxLength={4000}
                  required
                  aria-invalid={!!fieldErrors.message}
                  placeholder="What you need, scope, timeline, and budget range."
                  className={inputClass}
                  data-testid="contact-message"
                />
                {fieldErrors.message && <span className="text-xs text-status-error">{fieldErrors.message}</span>}
              </label>
              {error && (
                <p role="alert" data-testid="contact-error" className="rounded-md border border-status-error/40 bg-status-error/10 px-3 py-2 text-sm text-status-error">
                  {error}
                </p>
              )}
              <p className="text-xs text-ax-muted">Up to 10 inquiries a day (30 with AUXDROP Studio), and 2 a day to the same creator.</p>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={close} className="rounded-md border border-ax-border px-4 py-2 text-sm font-semibold hover:border-ax-silver">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  data-testid="contact-submit"
                  className="rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90 disabled:opacity-60"
                >
                  {busy ? "Sending…" : "Send"}
                </button>
              </div>
            </form>
          )}
        </div>
      </dialog>
    </>
  );
}
