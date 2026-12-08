import Link from "next/link";
import clsx from "clsx";
import type { Metadata } from "next";
import { getEntriesByCreator, listChallenges } from "@/lib/challenges/queries";
import { getCurrentUser } from "@/lib/auth/session";
import { authUrl } from "@/lib/auth/redirect";
import { EntryCard } from "@/components/challenges/EntryCard";
import { challengeStatus } from "@/lib/challenges/status";
import { CATEGORY_LABELS } from "@/lib/types";
import { ChallengeCard, ChallengeCover } from "@/components/challenges/ChallengeCard";
import { Countdown } from "@/components/challenges/Countdown";
import { StatusPill } from "@/components/challenges/StatusPill";
import { FreeBadge } from "@/components/challenges/FreeBadge";

export const metadata: Metadata = { title: "Challenges", description: "Free audio challenges. Entries can join your permanent portfolio." };
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const TABS = ["open", "upcoming", "past", "mine"] as const;
type Tab = (typeof TABS)[number];

const STEPS = [
  "Pick an open prompt.",
  "Make your track before the deadline.",
  "Upload one audio entry (free).",
  "Add it to your portfolio when the challenge allows it.",
];

export default async function ChallengesPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const now = Date.now();
  const [challenges, user] = await Promise.all([listChallenges(), getCurrentUser()]);
  const tab: Tab = TABS.includes(sp.tab as Tab) ? (sp.tab as Tab) : "open";
  const myEntries = tab === "mine" && user ? await getEntriesByCreator(user.id) : [];
  const open = challenges.filter((c) => challengeStatus(c, now) === "open");
  const spotlight = open[0] ?? challenges.find((c) => challengeStatus(c, now) === "upcoming") ?? null;
  const byStatus = {
    open: challenges.filter((c) => challengeStatus(c, now) === "open"),
    upcoming: challenges.filter((c) => challengeStatus(c, now) === "upcoming"),
    past: challenges.filter((c) => challengeStatus(c, now) === "closed"),
  };
  const tabLabels: Record<Tab, string> = { open: "Open", upcoming: "Upcoming", past: "Past", mine: "My entries" };
  const listed = tab === "mine" ? [] : byStatus[tab];

  return (
    <main className="mx-auto flex max-w-[1600px] flex-col gap-8 px-4 pb-28 pt-6 sm:px-6">
      <header>
        <h1 className="font-display text-3xl font-bold tracking-tight">Free creative challenges</h1>
        <p className="mt-1 max-w-2xl text-sm text-ax-silver">
          Prompts to push your craft and grow your portfolio. Entry is free, and eligible entries can join your permanent portfolio.
        </p>
      </header>

      {spotlight ? (
        <section aria-label="Spotlight challenge" data-testid="challenge-spotlight" className="grid overflow-hidden rounded-2xl border border-ax-border bg-[radial-gradient(ellipse_at_90%_20%,rgb(124_58_237/0.35),transparent_50%),linear-gradient(110deg,#18181b,#111216)] md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="relative aspect-[16/9] md:aspect-auto md:min-h-[260px]">
            <ChallengeCover challenge={spotlight} sizes="(min-width: 768px) 40vw, 100vw" priority />
          </div>
          <div className="flex flex-col gap-4 p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ax-muted">
              <FreeBadge />
              <StatusPill status={challengeStatus(spotlight, now)} />
              <span>{CATEGORY_LABELS[spotlight.category]}</span>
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
                className="ml-auto rounded-full bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90"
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

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_280px]">
        <div className="flex min-w-0 flex-col gap-4">
          <nav aria-label="Challenge lists" className="border-b border-ax-border">
            <ul className="-mb-px flex gap-5 overflow-x-auto [scrollbar-width:none]">
              {TABS.map((t) => (
                <li key={t}>
                  <Link
                    href={t === "open" ? "/challenges" : `/challenges?tab=${t}`}
                    aria-current={tab === t ? "page" : undefined}
                    data-testid={`challenge-tab-${t}`}
                    className={clsx(
                      "relative block whitespace-nowrap px-1 pb-2.5 pt-1 text-sm font-medium",
                      tab === t
                        ? "text-ax-white after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-ax-signal"
                        : "text-ax-silver hover:text-ax-white",
                    )}
                  >
                    {tabLabels[t]}
                    {t !== "mine" && <span className="tabular ml-1 text-ax-muted">({byStatus[t].length})</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {tab === "mine" ? (
            !user ? (
              <p className="rounded-xl border border-dashed border-ax-border px-6 py-10 text-center text-sm text-ax-silver">
                <Link href={authUrl("/challenges?tab=mine")} className="font-semibold text-ax-signal hover:underline">Sign in</Link> to see your
                challenge entries.
              </p>
            ) : myEntries.length > 0 ? (
              <div data-testid="my-entries" className="grid gap-3 sm:grid-cols-2">
                {myEntries.map((e) => (
                  <EntryCard key={e.id} entry={e} coverUrl={challenges.find((c) => c.id === e.challengeId)?.coverImageUrl ?? null} showChallenge />
                ))}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-ax-border px-6 py-10 text-center text-sm text-ax-silver" data-testid="my-entries-empty">
                You haven&apos;t entered a challenge yet. Pick an open one and submit a track. It&apos;s free.
              </p>
            )
          ) : listed.length > 0 ? (
            <section aria-label={`${tabLabels[tab]} challenges`} className="grid gap-4 sm:grid-cols-[repeat(auto-fill,minmax(240px,1fr))]">
              {listed.map((c) => (
                <ChallengeCard key={c.id} challenge={c} now={now} />
              ))}
            </section>
          ) : (
            <p className="rounded-xl border border-dashed border-ax-border px-6 py-10 text-center text-sm text-ax-silver">
              {tab === "open" ? "No challenges are open right now." : tab === "upcoming" ? "No upcoming challenges are scheduled yet." : "No past challenges yet."}
            </p>
          )}
        </div>

        <aside aria-label="About challenges" className="flex flex-col gap-4">
          <section aria-labelledby="how-h" className="rounded-xl border border-ax-border bg-ax-surface p-5">
            <h2 id="how-h" className="font-display text-base font-semibold">How challenges work</h2>
            <ol className="mt-3 flex flex-col gap-2 text-sm text-ax-silver">
              {STEPS.map((step, i) => (
                <li key={step} className="flex gap-2.5">
                  <span className="tabular font-semibold text-ax-white">{i + 1}.</span>
                  {step}
                </li>
              ))}
            </ol>
            <p className="mt-4 text-xs text-ax-muted">
              Challenges are free to enter, one entry per creator. There are no entry fees or cash prizes.
            </p>
          </section>
        </aside>
      </div>
    </main>
  );
}
