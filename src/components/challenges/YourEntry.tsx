"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { withdrawEntryAction } from "@/app/challenges/actions";
import type { ChallengeEntry, ProjectCategory } from "@/lib/types";
import { PromoteForm } from "./PromoteForm";

/** The signed-in creator's own entry: status, withdraw (while open), and Add to portfolio. */
export function YourEntry({
  entry,
  challengeSlug,
  canWithdraw,
  canPromote,
  defaultCategory,
}: {
  entry: ChallengeEntry;
  challengeSlug: string;
  canWithdraw: boolean;
  canPromote: boolean;
  defaultCategory: ProjectCategory;
}) {
  const router = useRouter();
  const [promoting, setPromoting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function withdraw() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await withdrawEntryAction(entry.id, challengeSlug);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    router.refresh();
  }

  return (
    <section aria-labelledby="your-entry-h" data-testid="your-entry" className="flex flex-col gap-4 rounded-xl border border-ax-signal/40 bg-ax-dark p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="your-entry-h" className="font-display text-lg font-semibold">Your entry</h2>
          <p className="text-sm text-ax-silver">
            <span className="text-ax-white">{entry.title}</span> · one entry per creator
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {entry.promotedProjectSlug ? (
            <Link
              href={`/projects/${entry.promotedProjectSlug}`}
              data-testid="view-in-portfolio"
              className="rounded-md border border-ax-border px-3 py-1.5 text-sm font-semibold hover:border-ax-silver"
            >
              View in portfolio
            </Link>
          ) : (
            canPromote &&
            !promoting && (
              <button
                type="button"
                onClick={() => setPromoting(true)}
                className="rounded-md bg-ax-signal px-3 py-1.5 text-sm font-semibold hover:bg-ax-signal/90"
              >
                Add to portfolio
              </button>
            )
          )}
          {canWithdraw && !entry.promotedProjectSlug && (
            <button
              type="button"
              onClick={withdraw}
              disabled={busy}
              className="rounded-md border border-ax-border px-3 py-1.5 text-sm font-semibold text-ax-silver hover:text-ax-white disabled:opacity-60"
            >
              {busy ? "Withdrawing…" : "Withdraw entry"}
            </button>
          )}
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-status-error">{error}</p>}
      {promoting && !entry.promotedProjectSlug && (
        <PromoteForm entry={entry} challengeSlug={challengeSlug} defaultCategory={defaultCategory} onCancel={() => setPromoting(false)} />
      )}
    </section>
  );
}
