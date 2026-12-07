import Link from "next/link";
import type { Metadata } from "next";
import { listChallenges } from "@/lib/challenges/queries";
import { challengeStatus } from "@/lib/challenges/status";
import { CATEGORY_LABELS } from "@/lib/types";
import { ChallengeCard, ChallengeCover } from "@/components/challenges/ChallengeCard";
import { Countdown } from "@/components/challenges/Countdown";
import { StatusPill } from "@/components/challenges/StatusPill";

export const metadata: Metadata = { title: "Challenges", description: "Free audio challenges. Entries can join your permanent portfolio." };
export const dynamic = "force-dynamic";

export default async function ChallengesPage() {
  const now = Date.now();
  const challenges = await listChallenges();
  const open = challenges.filter((c) => challengeStatus(c, now) === "open");
  const spotlight = open[0] ?? challenges.find((c) => challengeStatus(c, now) === "upcoming") ?? null;
  const rest = challenges.filter((c) => c.id !== spotlight?.id);
  const groups = [
    { key: "open", title: "Open now", items: rest.filter((c) => challengeStatus(c, now) === "open") },
    { key: "upcoming", title: "Upcoming", items: rest.filter((c) => challengeStatus(c, now) === "upcoming") },
    { key: "closed", title: "Past challenges", items: rest.filter((c) => challengeStatus(c, now) === "closed") },
  ].filter((g) => g.items.length > 0);

  return (
    <main className="mx-auto flex max-w-[1600px] flex-col gap-8 px-4 pb-28 pt-6 sm:px-6">
      <h1 className="sr-only">Challenges</h1>

      {spotlight ? (
        <section aria-label="Spotlight challenge" data-testid="challenge-spotlight" className="grid overflow-hidden rounded-xl border border-ax-border bg-ax-dark md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="relative aspect-[16/9] md:aspect-auto md:min-h-[260px]">
            <ChallengeCover challenge={spotlight} sizes="(min-width: 768px) 40vw, 100vw" priority />
          </div>
          <div className="flex flex-col gap-4 p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ax-muted">
              <StatusPill status={challengeStatus(spotlight, now)} />
              <span>{CATEGORY_LABELS[spotlight.category]}</span>
              <span>· Free entry</span>
            </div>
            <div>
              <h2 className="font-display text-3xl font-bold tracking-tight">{spotlight.title}</h2>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ax-silver">{spotlight.prompt}</p>
            </div>
            <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
              <Countdown
                target={challengeStatus(spotlight, now) === "upcoming" ? spotlight.startsAt : spotlight.endsAt}
                serverNow={now}
                label={challengeStatus(spotlight, now) === "upcoming" ? "Opens in" : "Closes in"}
              />
              <p className="flex flex-col gap-0.5">
                <span className="text-xs uppercase tracking-wide text-ax-muted">Entries</span>
                <span className="tabular font-display text-2xl font-bold" data-testid="spotlight-entry-count">{spotlight.entryCount}</span>
              </p>
              <Link
                href={`/challenges/${spotlight.slug}`}
                className="ml-auto rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90"
              >
                {challengeStatus(spotlight, now) === "open" ? "Enter challenge" : "View challenge"}
              </Link>
            </div>
          </div>
        </section>
      ) : (
        <div className="rounded-lg border border-dashed border-ax-border px-6 py-14 text-center" data-testid="challenges-empty">
          <p className="font-display text-lg font-semibold">No open challenges right now</p>
          <p className="mt-1 text-sm text-ax-silver">New free challenges are posted regularly. Check back soon.</p>
        </div>
      )}

      {groups.map((g) => (
        <section key={g.key} aria-labelledby={`ch-${g.key}`} className="flex flex-col gap-3">
          <h2 id={`ch-${g.key}`} className="font-display text-lg font-semibold">{g.title}</h2>
          <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
            {g.items.map((c) => (
              <ChallengeCard key={c.id} challenge={c} now={now} />
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}
