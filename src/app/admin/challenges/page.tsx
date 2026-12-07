import { notFound } from "next/navigation";
import Link from "next/link";
import { getAdminContext } from "@/lib/moderation/backend-for-user";
import { challengeStatus } from "@/lib/challenges/status";
import { CATEGORY_LABELS } from "@/lib/types";
import { StatusPill } from "@/components/challenges/StatusPill";
import { formatUtc } from "@/lib/moderation/format";

export default async function AdminChallengesPage() {
  const ctx = await getAdminContext();
  // Layout and page render in parallel, so check here too.
  if (!ctx) notFound();
  const challenges = await ctx.backend.listChallenges();
  return (
    <section aria-labelledby="ch-h" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 id="ch-h" className="font-display text-lg font-semibold">
          Challenges <span className="tabular text-ax-muted">{challenges.length}</span>
        </h2>
        <Link href="/admin/challenges/new" data-testid="new-challenge" className="rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90">
          New challenge
        </Link>
      </div>
      <ul className="divide-y divide-ax-border rounded-lg border border-ax-border" data-testid="admin-challenges">
        {challenges.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3" data-testid="admin-challenge-row">
            <StatusPill status={challengeStatus(c)} />
            <div className="min-w-0 flex-1">
              <p className="line-clamp-1 font-semibold">{c.title}</p>
              <p className="tabular text-xs text-ax-muted">
                {CATEGORY_LABELS[c.category]} · {formatUtc(c.startsAt)} → {formatUtc(c.endsAt)} · {c.entryCount} {c.entryCount === 1 ? "entry" : "entries"}
              </p>
            </div>
            <Link href={`/challenges/${c.slug}`} className="text-sm text-ax-silver hover:text-ax-white">View</Link>
            <Link href={`/admin/challenges/${c.id}`} data-testid="edit-challenge" className="rounded-md border border-ax-border px-3 py-1.5 text-sm font-semibold hover:border-ax-silver">
              Edit
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
