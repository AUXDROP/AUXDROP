"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import clsx from "clsx";
import { blockSenderAction, deleteInquiryAction, markInquiryReadAction, unblockSenderAction } from "@/app/inquiry-actions";
import { INQUIRY_KIND_LABELS, type Inquiry } from "@/lib/types";
import { StudioMarker } from "@/components/studio/StudioMarker";

const fmt = (iso: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });

/** A received inquiry: reply by email, mark read, delete, or block the sender. */
export function ReceivedInquiry({ inquiry, fromStudio = false }: { inquiry: Inquiry; fromStudio?: boolean }) {
  const [open, setOpen] = useState(!inquiry.readAt);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) setError(r.error ?? "Something went wrong.");
    });
  const mailto = `mailto:${encodeURIComponent(inquiry.replyEmail).replace(/%40/g, "@")}?subject=${encodeURIComponent(`Re: ${inquiry.subject}`)}`;

  return (
    <li className={clsx("rounded-xl border bg-ax-dark p-4", inquiry.readAt ? "border-ax-border" : "border-ax-signal/50")} data-testid="inquiry-received">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-start justify-between gap-3 text-left" aria-expanded={open}>
        <span className="min-w-0">
          <span className="flex items-center gap-2">
            {!inquiry.readAt && <span className="h-2 w-2 shrink-0 rounded-full bg-ax-signal" aria-label="Unread" />}
            <span className="line-clamp-1 font-semibold">{inquiry.subject}</span>
          </span>
          <span className="text-xs text-ax-silver">
            {inquiry.sender.displayName} {inquiry.sender.username && <>(@{inquiry.sender.username})</>}
            {fromStudio && <StudioMarker className="mx-1 !px-1.5 !py-0 align-middle" />} · {INQUIRY_KIND_LABELS[inquiry.kind]}
            {inquiry.pack && <> · {inquiry.pack.title}</>}
          </span>
        </span>
        <span className="tabular shrink-0 text-xs text-ax-muted">{fmt(inquiry.createdAt)}</span>
      </button>
      {open && (
        <div className="mt-3 flex flex-col gap-3 border-t border-ax-border pt-3">
          <dl className="grid gap-1 text-xs text-ax-silver sm:grid-cols-2">
            {inquiry.studioName && (
              <div>
                <dt className="inline text-ax-muted">Studio: </dt>
                <dd className="inline text-ax-white">{inquiry.studioName}</dd>
              </div>
            )}
            {inquiry.projectUrl && (
              <div>
                <dt className="inline text-ax-muted">Project: </dt>
                <dd className="inline">
                  <a href={inquiry.projectUrl} target="_blank" rel="noopener noreferrer nofollow ugc" className="text-ax-white underline">
                    {inquiry.projectUrl}
                  </a>
                </dd>
              </div>
            )}
            {inquiry.pack && (
              <div>
                <dt className="inline text-ax-muted">Pack: </dt>
                <dd className="inline">
                  <Link href={`/packs/${inquiry.pack.slug}`} className="text-ax-white underline">{inquiry.pack.title}</Link>
                </dd>
              </div>
            )}
          </dl>
          <p className="whitespace-pre-line text-sm leading-relaxed">{inquiry.message}</p>
          <div className="flex flex-wrap items-center gap-2">
            {inquiry.replyEmail && (
              <a href={mailto} className="rounded-md bg-ax-signal px-3 py-1.5 text-sm font-semibold hover:bg-ax-signal/90" data-testid="inquiry-reply">
                Reply by email
              </a>
            )}
            {inquiry.sender.username && (
              <Link href={`/u/${inquiry.sender.username}`} className="rounded-md border border-ax-border px-3 py-1.5 text-sm font-semibold hover:border-ax-silver">
                View profile
              </Link>
            )}
            {!inquiry.readAt && (
              <button type="button" disabled={pending} onClick={() => run(() => markInquiryReadAction(inquiry.id))} className="rounded-md border border-ax-border px-3 py-1.5 text-sm font-semibold hover:border-ax-silver" data-testid="inquiry-mark-read">
                Mark read
              </button>
            )}
            <button type="button" disabled={pending} onClick={() => run(() => deleteInquiryAction(inquiry.id))} className="rounded-md px-3 py-1.5 text-sm text-ax-silver hover:text-ax-white">
              Delete
            </button>
            {inquiry.sender.id && !blocked && (
              <button
                type="button"
                disabled={pending}
                data-testid="inquiry-block"
                onClick={() =>
                  run(async () => {
                    const r = await blockSenderAction(inquiry.sender.id);
                    if (r.ok) setBlocked(true);
                    return r;
                  })
                }
                className="ml-auto rounded-md px-3 py-1.5 text-sm text-status-error hover:underline"
              >
                Block sender
              </button>
            )}
            {blocked && <span className="ml-auto text-xs text-ax-silver" role="status">Blocked. They can&apos;t contact you again.</span>}
          </div>
          {error && <p role="alert" className="text-xs text-status-error">{error}</p>}
        </div>
      )}
    </li>
  );
}

export function UnblockButton({ senderId }: { senderId: string }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} onClick={() => start(async () => void (await unblockSenderAction(senderId)))} className="text-xs font-semibold text-ax-silver hover:text-ax-white">
      Unblock
    </button>
  );
}
