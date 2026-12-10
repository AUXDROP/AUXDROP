import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { metaDescription, pageMetadata } from "@/lib/seo/metadata";
import { breadcrumbJsonLd, challengeJsonLd } from "@/lib/seo/structured-data";
import { JsonLd } from "@/components/seo/JsonLd";
import { getChallengeBySlug } from "@/lib/challenges/queries";
import { challengeStatus, formatDeadline } from "@/lib/challenges/status";
import { getCurrentUser } from "@/lib/auth/session";
import { authUrl } from "@/lib/auth/redirect";
import { getBackendMode } from "@/lib/backend";
import { MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS } from "@/lib/validation/audio";
import { CATEGORY_LABELS } from "@/lib/types";
import { ChallengeCover, displayEntryCount } from "@/components/challenges/ChallengeCard";
import { listCreators } from "@/lib/creators/queries";
import { SHOWCASE_LEADERBOARD, showcaseChallenge } from "@/lib/seed/showcase";
import { Avatar } from "@/components/profile/Avatar";
import { TrophyIcon } from "@/components/showcase/Showcase";
import { LogoMark } from "@/components/brand/Logo";
import { Countdown } from "@/components/challenges/Countdown";
import { BriefBadge } from "@/components/challenges/BriefBadge";
import { StatusPill } from "@/components/challenges/StatusPill";
import { EntryCard } from "@/components/challenges/EntryCard";
import { EnterChallengeForm } from "@/components/challenges/EnterChallengeForm";
import { YourEntry } from "@/components/challenges/YourEntry";

type Params = Promise<{ slug: string }>;
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const data = await getChallengeBySlug((await params).slug);
  if (!data) return { title: "Challenge not found", robots: { index: false } };
  const { challenge } = data;
  return pageMetadata({
    title: `${challenge.title} · ${CATEGORY_LABELS[challenge.category]} game audio brief`,
    description: metaDescription(`${challenge.prompt} A game audio brief on AUXDROP.`),
    path: `/challenges/${challenge.slug}`,
  });
}

export default async function ChallengePage({ params }: { params: Params }) {
  const { slug } = await params;
  const [data, user] = await Promise.all([getChallengeBySlug(slug), getCurrentUser()]);
  if (!data) notFound();
  const { challenge, entries } = data;
  const now = Date.now();
  const status = challengeStatus(challenge, now);
  const mine = user ? entries.find((e) => e.creator.id === user.id) : undefined;
  const others = entries.filter((e) => e.id !== mine?.id);
  const accounts = getBackendMode() !== "none";
  const showcase = showcaseChallenge(challenge.slug);
  const entryTotal = displayEntryCount(challenge);
  const creators = showcase ? await listCreators({ sort: "projects", role: null, location: "", openToWork: false }) : [];
  const judges = (showcase?.judges ?? []).flatMap((u) => creators.filter((c) => c.username === u));
  const contenders = SHOWCASE_LEADERBOARD.flatMap((l) => creators.filter((c) => c.username === l.username));

  return (
    <main className="mx-auto flex max-w-[1200px] flex-col gap-6 px-4 pb-32 pt-6 sm:px-6" data-testid="challenge-detail" data-status={status}>
      <JsonLd
        data={[
          challengeJsonLd(challenge),
          breadcrumbJsonLd([
            { name: "Challenges", path: "/challenges" },
            { name: challenge.title, path: `/challenges/${challenge.slug}` },
          ]),
        ]}
      />
      <nav aria-label="Breadcrumb" className="text-sm text-ax-muted">
        <Link href="/challenges" className="hover:text-ax-white">Challenges</Link> <span aria-hidden>/</span>{" "}
        <span className="text-ax-silver">{challenge.title}</span>
      </nav>

      <header className="relative isolate overflow-hidden rounded-2xl border border-ax-electric/50 bg-[#120d1c] shadow-[0_0_40px_rgb(124_58_237/0.2)]">
        <div className="absolute inset-y-0 right-0 -z-20 w-full md:w-[50%]">
          <ChallengeCover challenge={challenge} sizes="(min-width: 768px) 50vw, 100vw" priority />
        </div>
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-[#120d1c] via-[#120d1c]/92 to-[#120d1c]/10" />
        <div className="flex max-w-3xl flex-col gap-4 p-5 sm:p-7">
          <div className="flex flex-wrap items-center gap-2 text-xs text-ax-silver">
            {showcase && (
              <span className="rounded-md border border-ax-electric/60 bg-ax-electric/20 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[#d8b4fe]">
                {showcase.series}
              </span>
            )}
            <BriefBadge />
            <StatusPill status={status} />
            <span>{CATEGORY_LABELS[challenge.category]}</span>
          </div>
          <div>
            <h1 className="font-display bg-gradient-to-r from-[#e879f9] via-[#c084fc] to-[#a78bfa] bg-clip-text text-3xl font-bold uppercase tracking-tight text-transparent sm:text-5xl">
              {challenge.title}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-ax-white/80">{challenge.prompt}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 text-sm">
            {status === "closed" ? (
              <p className="rounded-lg border border-ax-border bg-ax-black/60 px-3 py-1.5">
                Closed <span className="font-semibold">{formatDeadline(challenge.endsAt)}</span>
              </p>
            ) : (
              <div className="rounded-lg border border-ax-electric/60 bg-ax-black/60 px-3 py-1.5">
                <Countdown boxes target={status === "upcoming" ? challenge.startsAt : challenge.endsAt} serverNow={now} label={status === "upcoming" ? "Opens in" : "Ends in"} />
              </div>
            )}
            <p className="rounded-lg border border-ax-border bg-ax-black/60 px-3 py-1.5 text-ax-silver">
              ♫ <span className="tabular font-semibold text-ax-white" data-testid="entry-count">{entryTotal}</span> Entries Submitted
            </p>
            {showcase && (
              <p className="rounded-lg border border-ax-border bg-ax-black/60 px-3 py-1.5 text-ax-silver">
                🎁 Reward: <span className="font-semibold text-ax-white">{showcase.prize}</span>
              </p>
            )}
          </div>
          <p className="text-xs text-ax-silver">
            Duration: max {MAX_AUDIO_SECONDS / 60} min | File format: WAV/MP3/FLAC | AI disclosure required | Deadline {formatDeadline(challenge.endsAt)}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {status === "open" && !mine && (
              <a href="#enter-h" className="rounded-lg bg-ax-signal px-5 py-2.5 text-sm font-semibold shadow-[0_0_24px_rgb(255_59_48/0.4)] hover:bg-ax-signal/90">
                ⇪ Submit Your Entry
              </a>
            )}
            <a href="#entries" className="rounded-lg border border-ax-silver/40 bg-ax-black/40 px-5 py-2.5 text-sm font-semibold hover:border-ax-white">
              ▷ Listen to Entries (<span className="tabular">{entryTotal}</span>)
            </a>
            {challenge.allowPortfolioPromotion && (
              <span className="text-xs text-ax-silver">Entries can be promoted to your portfolio without re-uploading.</span>
            )}
          </div>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-6">
          {!mine && status === "open" && (
            <section aria-labelledby="enter-h" className="flex flex-col gap-4 rounded-xl border border-ax-border bg-ax-dark p-5">
              <h2 id="enter-h" className="font-display text-lg font-semibold">Enter this challenge</h2>
              {user ? (
                <EnterChallengeForm challengeId={challenge.id} challengeSlug={challenge.slug} />
              ) : accounts ? (
                <p className="text-sm text-ax-silver">
                  <Link href={authUrl(`/challenges/${challenge.slug}`)} className="font-semibold text-ax-signal hover:underline" data-testid="enter-signin">
                    Sign in
                  </Link>{" "}
                  to submit your entry. It&apos;s free, one entry per creator.
                </p>
              ) : (
                <p className="text-sm text-ax-silver">Accounts aren&apos;t connected on this deployment yet.</p>
              )}
            </section>
          )}

          <section aria-labelledby="entries-h" id="entries" className="flex scroll-mt-20 flex-col gap-3">
            <h2 id="entries-h" className="font-display border-b border-ax-border pb-2.5 text-base font-semibold">
              <span className="relative after:absolute after:inset-x-0 after:-bottom-[11px] after:h-0.5 after:rounded-full after:bg-ax-signal">
                All Entries (<span className="tabular">{entryTotal}</span>)
              </span>
            </h2>
            {entries.length > 0 ? (
              <div data-testid="entries-grid" className="grid gap-3 sm:grid-cols-2">
                {mine && <EntryCard entry={mine} coverUrl={challenge.coverImageUrl} />}
                {others.map((e) => (
                  <EntryCard key={e.id} entry={e} coverUrl={challenge.coverImageUrl} />
                ))}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-ax-border px-6 py-10 text-center text-sm text-ax-silver" data-testid="entries-empty">
                {status === "upcoming" ? "Entries open when the challenge starts." : "No entries yet. Be the first."}
              </p>
            )}
          </section>
        </div>

        <aside aria-label="Challenge details" className="flex flex-col gap-4">
          {mine && (
            <YourEntry
              entry={mine}
              challengeSlug={challenge.slug}
              canWithdraw={status === "open"}
              canPromote={challenge.allowPortfolioPromotion}
              defaultCategory={challenge.category}
            />
          )}
          <section aria-labelledby="rules-h" className="rounded-xl border border-ax-border bg-ax-surface p-5">
            <h2 id="rules-h" className="font-display mb-2 text-base font-semibold">Challenge Rules &amp; Prompt</h2>
            <p className="text-sm leading-relaxed text-ax-silver" data-testid="challenge-rules">{challenge.rules}</p>
            <ul className="mt-3 flex flex-col gap-1 text-xs text-ax-muted">
              <li>Audio: MP3, WAV, or FLAC, up to {Math.round(MAX_AUDIO_BYTES / 1048576)} MB and {MAX_AUDIO_SECONDS / 60} minutes.</li>
              <li>One entry per creator. AI disclosure required.</li>
              <li>Free to enter. No entry fees or cash prizes.</li>
            </ul>
            {challenge.allowPortfolioPromotion && (
              <p className="mt-3 text-sm text-ax-silver">Entries can be added to your permanent portfolio, during or after the challenge.</p>
            )}
          </section>
          {showcase && (
            <section aria-labelledby="host-h" className="rounded-xl border border-ax-border bg-ax-surface p-5">
              <h2 id="host-h" className="font-display mb-3 text-base font-semibold">Challenge Host &amp; Judges</h2>
              <p className="text-xs text-ax-muted">Host</p>
              <p className="mt-1 flex items-center gap-2 text-sm font-semibold">
                <span className="grid h-6 w-6 place-items-center rounded-full bg-ax-dark"><LogoMark className="h-3.5 w-4" title="" /></span>
                AUXDROP Official
              </p>
              {judges.length > 0 && (
                <>
                  <p className="mt-3 text-xs text-ax-muted">Guest Judges</p>
                  <ul className="mt-1 flex flex-wrap gap-3">
                    {judges.map((j) => (
                      <li key={j.id}>
                        <Link href={`/u/${j.username}`} className="flex items-center gap-2 text-sm font-semibold hover:underline">
                          <Avatar url={j.avatarUrl} username={j.username} name={j.displayName} size={24} className="!shadow-none" />
                          {j.displayName}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}
          {contenders.length > 0 && (
            <section aria-labelledby="top-h" className="rounded-xl border border-ax-border bg-ax-surface p-5">
              <h2 id="top-h" className="font-display mb-2 text-base font-semibold">Top Contenders / Leaderboard</h2>
              <ol className="flex flex-col gap-2">
                {contenders.map((c, i) => (
                  <li key={c.id} className="flex items-center gap-2.5 text-sm">
                    <TrophyIcon className={i === 0 ? "text-[#F59E0B]" : i === 1 ? "text-ax-silver" : "text-[#b4693c]"} />
                    <Avatar url={c.avatarUrl} username={c.username} name={c.displayName} size={24} className="!shadow-none" />
                    <Link href={`/u/${c.username}`} className="font-semibold hover:underline">{c.displayName}</Link>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </aside>
      </div>
    </main>
  );
}
