"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import {
  generateLeadDraftAction,
  optOutLeadAction,
  saveLeadDraftAction,
  setLeadStatusAction,
} from "@/app/admin/leads/actions";
import { inputClass } from "@/components/forms/Field";
import { LEAD_SIGNAL_LABELS, LEAD_STATUS_LABELS, type Lead, type LeadStatus } from "@/lib/marketing/types";
import { formatUtc } from "@/lib/moderation/format";

const STATUS_STYLE: Record<LeadStatus, string> = {
  new: "border-status-info/50 text-status-info",
  drafted: "border-status-warning/50 text-status-warning",
  contacted: "border-status-success/50 text-status-success",
  replied: "border-status-success/50 text-status-success",
  dismissed: "border-ax-border text-ax-muted",
  opted_out: "border-status-error/50 text-status-error",
};

const SOURCE_LABEL: Record<Lead["source"], string> = { reddit: "Reddit", itch: "itch.io", discord: "Discord", manual: "Manual" };

/** One lead: the public post, its draft (editable), and the hand-off actions. */
export function LeadCard({ lead }: { lead: Lead }) {
  const router = useRouter();
  const [draft, setDraft] = useState(lead.draft ?? "");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const optedOut = lead.status === "opted_out";

  function run(fn: () => Promise<{ ok: boolean; error?: string; draft?: string }>) {
    setError(null);
    start(async () => {
      const res = await fn();
      if (!res.ok) setError(res.error ?? "Something went wrong.");
      else {
        if (typeof res.draft === "string") setDraft(res.draft);
        router.refresh();
      }
    });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(draft);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError("Couldn't copy. Select the text and copy it by hand.");
    }
  }

  const btn = "rounded-md border px-3 py-1.5 text-xs font-semibold disabled:opacity-50";
  const plain = clsx(btn, "border-ax-border hover:border-ax-silver");

  return (
    <article
      data-testid="lead-card"
      data-lead-id={lead.id}
      data-status={lead.status}
      className="flex flex-col gap-3 rounded-lg border border-ax-border bg-ax-dark p-4"
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={clsx("rounded-full border px-2 py-0.5 font-semibold uppercase tracking-wide", STATUS_STYLE[lead.status])} data-testid="lead-status">
          {LEAD_STATUS_LABELS[lead.status]}
        </span>
        <span className="rounded-full border border-ax-border px-2 py-0.5 text-ax-silver">
          {SOURCE_LABEL[lead.source]}
          {lead.community ? ` · ${lead.community}` : ""}
        </span>
        <span className="font-semibold text-ax-white">{LEAD_SIGNAL_LABELS[lead.signal]}</span>
        <span className="rounded-full border border-ax-border px-2 py-0.5 text-ax-muted">{lead.audience === "studio" ? "Studio" : "Creator"}</span>
        <span className="tabular text-ax-muted">score {lead.score}</span>
        <span className="tabular ml-auto text-ax-muted">{formatUtc(lead.createdAt)}</span>
      </div>

      <div className="flex flex-col gap-1">
        <a
          href={lead.url}
          target="_blank"
          rel="noopener noreferrer nofollow ugc"
          className="text-sm font-semibold hover:underline"
          data-testid="lead-title"
        >
          {lead.title || "(untitled)"}
        </a>
        {lead.authorHandle && (
          <p className="text-xs text-ax-silver">
            by{" "}
            {lead.authorUrl ? (
              <a href={lead.authorUrl} target="_blank" rel="noopener noreferrer nofollow ugc" className="hover:underline">
                {lead.authorHandle}
              </a>
            ) : (
              lead.authorHandle
            )}
          </p>
        )}
        {lead.excerpt && (
          <p className="mt-1 line-clamp-4 whitespace-pre-line rounded-md border border-ax-border bg-ax-black px-3 py-2 text-sm text-ax-silver">
            {lead.excerpt}
          </p>
        )}
        {lead.matchedKeywords.length > 0 && <p className="text-[11px] text-ax-muted">Matched: {lead.matchedKeywords.join(", ")}</p>}
      </div>

      {!optedOut && (
        <label className="flex flex-col gap-1 text-xs text-ax-silver">
          {lead.draftChannel === "reddit_reply" ? "Suggested public reply (expand it before posting)" : "Draft message"}
          {lead.draftSource && <span className="text-ax-muted">Drafted by {lead.draftSource === "claude" ? "Claude" : lead.draftSource}; review before sending.</span>}
          <textarea
            rows={6}
            maxLength={2000}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="No draft yet."
            className={inputClass}
            data-testid="lead-draft"
          />
        </label>
      )}

      {error && (
        <p role="alert" className="rounded-md border border-status-error/40 bg-status-error/10 px-3 py-2 text-sm text-status-error">{error}</p>
      )}

      {!optedOut && (
        <div className="flex flex-wrap gap-2">
          {draft.trim() ? (
            <>
              <button type="button" onClick={copy} className={clsx(btn, "border-ax-white bg-ax-white text-ax-black")} data-testid="copy-draft">
                {copied ? "Copied" : "Copy draft"}
              </button>
              <button type="button" disabled={pending} onClick={() => run(() => saveLeadDraftAction({ id: lead.id, draft }))} className={plain} data-testid="save-draft">
                Save draft
              </button>
            </>
          ) : (
            <button type="button" disabled={pending} onClick={() => run(() => generateLeadDraftAction(lead.id))} className={plain} data-testid="generate-draft">
              Write a draft
            </button>
          )}
          <a href={lead.url} target="_blank" rel="noopener noreferrer nofollow ugc" className={plain}>
            Open post
          </a>
          {(lead.status === "new" || lead.status === "drafted") && (
            <button type="button" disabled={pending} onClick={() => run(() => setLeadStatusAction({ id: lead.id, status: "contacted" }))}
              className={clsx(btn, "border-status-success/60 text-status-success hover:bg-status-success/10")} data-testid="mark-contacted">
              I sent it
            </button>
          )}
          {lead.status === "contacted" && (
            <button type="button" disabled={pending} onClick={() => run(() => setLeadStatusAction({ id: lead.id, status: "replied" }))} className={plain} data-testid="mark-replied">
              They replied
            </button>
          )}
          {lead.status !== "dismissed" && lead.status !== "contacted" && lead.status !== "replied" && (
            <button type="button" disabled={pending} onClick={() => run(() => setLeadStatusAction({ id: lead.id, status: "dismissed" }))} className={plain} data-testid="dismiss-lead">
              Dismiss
            </button>
          )}
          {lead.status === "dismissed" && (
            <button type="button" disabled={pending} onClick={() => run(() => setLeadStatusAction({ id: lead.id, status: "new" }))} className={plain}>
              Restore
            </button>
          )}
          <button type="button" disabled={pending} onClick={() => run(() => optOutLeadAction(lead.id))}
            className={clsx(btn, "border-status-error/60 text-status-error hover:bg-status-error/10")} data-testid="opt-out-lead">
            They opted out
          </button>
        </div>
      )}
    </article>
  );
}
