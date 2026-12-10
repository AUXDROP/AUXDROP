import Link from "next/link";
import clsx from "clsx";
import { pageMetadata } from "@/lib/seo/metadata";
import type { Metadata } from "next";
import { getEntriesByCreator, listChallenges } from "@/lib/challenges/queries";
import { getCurrentUser } from "@/lib/auth/session";
import { authUrl } from "@/lib/auth/redirect";
import { EntryCard } from "@/components/challenges/EntryCard";
import { challengeStatus } from "@/lib/challenges/status";
import { CATEGORY_LABELS } from "@/lib/types";
import { ChallengeCard, ChallengeCover, displayEntryCount } from "@/components/challenges/ChallengeCard";
import { listCreators } from "@/lib/creators/queries";
import { SHOWCASE_LEADERBOARD, showcaseChallenge } from "@/lib/seed/showcase";
import { Avatar } from "@/components/profile/Avatar";
import { FlameIcon, TrophyIcon } from "@/components/showcase/Showcase";
import { Countdown } from "@/components/challenges/Countdown";
import { StatusPill } from "@/components/challenges/StatusPill";
import { FreeBadge } from "@/components/challenges/FreeBadge";

export const metadata: Metadata = pageMetadata({
  title: "Free game audio challenges",
  description:
    "Free game audio briefs on AUXDROP: UI sets, foley passes, loops, and stings that read like real game jobs. No entry fees, and eligible entries can join your portfolio.",
  path: "/challenges",
});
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
  const [challenges, user, creators] = await Promise.all([
    listChallenges(),
    getCurrentUser(),
    listCreators({ sort: "projects", role: null, location: "", openToWork: false }),
  ]);
  const tab: Tab = TABS.includes(sp.tab as Tab) ? (sp.tab as Tab) : "open";
  const myEntries = tab === "mine" && user ? await getEntriesByCreator(user.id) : [];
  const open = challenges.filter((c) => challengeStatus(c, now) === "open");
  const spotlight = open[0] ?? challenges.find((c) => challengeStatus(c, now) === "upcoming") ?? null;
  const byStatus = {
    open: challenges.filter((c) => challengeStatus(c, now) === "open"),
    upcoming: challenges.filter((c) => challengeStatus(c, now) === "upcoming"),
    past: challenges.filter((c) => challengeStatus(c, now) === "closed"),
  };
  const spotSeries = spotlight ? showcaseChallenge(spotlight.slug)?.series : undefined;
  const leaders = SHOWCASE_LEADERBOARD.flatMap((l) => {
    const c = creators.find((x) => x.username === l.username);
    return c ? [{ ...l, creator: c }] : [];
  });
  const winning = byStatus.past.find((c) => showcaseChallenge(c.slug)?.winner);
  const winner = winning ? creators.find((c) => c.username === showcaseChallenge(winning.slug)?.winner) : undefined;
  const tabLabels: Record<Tab, string> = { open: "Open Challenges", upcoming: "Upcoming", past: "Past Challenges", mine: "My Entries" };
  const listed = tab === "mine" ? [] : byStatus[tab];

  return (
    <main className="mx-auto flex max-w-[1600px] flex-col gap-8 px-4 pb-28 pt-6 sm:px-6">
      <header>
        <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">Challenges</h1>
        <p className="mt-1 max-w-2xl text-sm text-ax-silver sm:text-base">
          Free game audio briefs that read like real jobs: UI sets, foley passes, loops, and stings. Entries can join your portfolio.
        </p>
      </header>

      {spotlight ? (
        <section
          aria-label="Spotlight challenge"
          data-testid="challenge-spotlight"
          className="relative isolate overflow-hidden rounded-2xl border border-ax-electric/50 bg-[#120d1c] shadow-[0_0_40px_rgb(124_58_237/0.25)]"
        >
          <div className="absolute inset-y-0 right-0 -z-20 w-full md:w-[58%]">
            <ChallengeCover challenge={spotlight} sizes="(min-width: 768px) 60vw, 100vw" priority />
          </div>
          <div className="absolute inset-0 -z-10 bg-gradient-to-r from-[#120d1c] via-[#120d1c]/90 to-[#120d1c]/10 md:via-[#120d1c]/80" />
          <div className="flex max-w-2xl flex-col gap-4 p-5 sm:p-7">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ax-silver">
              <FreeBadge />
              <StatusPill status={challengeStatus(spotlight, now)} />
              <span>{CATEGORY_LABELS[spotlight.category]}</span>
            </div>
            <div>
              {spotSeries && (
                <p className="font-display text-sm font-bold uppercase tracking-wide text-[#c084fc] sm:text-base">{spotSeries}:</p>
              )}
              <h2 className="font-display text-3xl font-bold uppercase tracking-tight sm:text-[2.6rem] sm:leading-[1.05]">{spotlight.title}</h2>
            </div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <Countdown
                boxes
                target={challengeStatus(spotlight, now) === "upcoming" ? spotlight.startsAt : spotlight.endsAt}
                serverNow={now}
                label={challengeStatus(spotlight, now) === "upcoming" ? "Opens in" : "Ends in"}
              />
              <p className="text-sm text-ax-silver">
                Entry Count:{" "}
                <span className="tabular font-bold text-ax-white" data-testid="spotlight-entry-count">{displayEntryCount(spotlight)}</span>{" "}
                <span className="font-bold text-ax-white">Creators</span>
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                href={`/challenges/${spotlight.slug}`}
                className="rounded-lg bg-ax-signal px-5 py-2.5 text-sm font-bold uppercase tracking-wide shadow-[0_0_24px_rgb(255_59_48/0.4)] hover:bg-ax-signal/90"
              >
                {challengeStatus(spotlight, now) === "open" ? "Enter challenge" : "View challenge"}
              </Link>
              <Link
                href={`/challenges/${spotlight.slug}#entries`}
                className="rounded-lg border border-ax-silver/40 bg-ax-black/40 px-5 py-2.5 text-sm font-semibold hover:border-ax-white"
              >
                Listen to Entries
              </Link>
            </div>
            <p className="max-w-xl text-sm leading-relaxed text-ax-white/80">{spotlight.prompt}</p>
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
          {leaders.length > 0 && (
            <section aria-labelledby="lead-h" className="rounded-xl border border-ax-border bg-ax-surface p-5" data-testid="challenge-leaderboard">
              <h2 id="lead-h" className="font-display text-base font-semibold">Challenge Leaderboard</h2>
              <p className="mt-0.5 text-xs text-ax-silver">Top-voted creators across recent challenges.</p>
              <ol className="mt-3 flex flex-col gap-1">
                {leaders.map((l, i) => (
                  <li key={l.username} className="flex items-center gap-3 py-1.5">
                    <span
                      className={clsx(
                        "tabular grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold",
                        i === 0 ? "bg-[#F59E0B] text-ax-black" : i === 1 ? "bg-ax-silver text-ax-black" : i === 2 ? "bg-[#b4693c] text-ax-white" : "text-ax-silver",
                      )}
                    >
                      {i + 1}
                    </span>
                    <Avatar url={l.creator.avatarUrl} username={l.username} name={l.creator.displayName} size={40} />
                    <Link href={`/u/${l.username}`} className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold hover:underline">{l.creator.displayName}</span>
                      <span className="tabular block text-xs text-ax-silver">{l.creator.projectCount} projects</span>
                    </Link>
                    <span className="tabular flex items-center gap-1 text-sm font-semibold">
                      {l.streak ? <FlameIcon className="text-ax-signal" /> : <TrophyIcon className="text-[#F59E0B]" />}
                      {l.wins}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          )}
          {winning && winner && (
            <section aria-labelledby="win-h" className="rounded-xl border border-ax-border bg-ax-surface p-5">
              <h2 id="win-h" className="font-display text-base font-semibold">Recent Winning Entry</h2>
              <Link href={`/challenges/${winning.slug}`} className="mt-3 flex items-center gap-3">
                <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg">
                  <ChallengeCover challenge={winning} sizes="56px" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{winning.title}</span>
                  <span className="block truncate text-xs text-ax-silver">by {winner.displayName}</span>
                </span>
                <span aria-hidden className="text-ax-white">▶</span>
              </Link>
              <div className="mt-3 h-1 overflow-hidden rounded-full bg-ax-border">
                <div className="h-full w-1/3 rounded-full bg-ax-electric" />
              </div>
              <p className="mt-2 flex items-center gap-1.5 text-xs text-ax-silver">
                <TrophyIcon className="text-[#F59E0B]" /> 1st Place • {showcaseChallenge(winning.slug)?.series}
              </p>
            </section>
          )}
          <section aria-labelledby="how-h" className="rounded-xl border border-ax-border bg-ax-surface p-5">
            <h2 id="how-h" className="font-display text-base font-semibold">How Challenges Work</h2>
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
