import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getChallengeBySlug } from "@/lib/challenges/queries";
import { challengeStatus, formatDeadline } from "@/lib/challenges/status";
import { getCurrentUser } from "@/lib/auth/session";
import { authUrl } from "@/lib/auth/redirect";
import { getBackendMode } from "@/lib/backend";
import { MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS } from "@/lib/validation/audio";
import { CATEGORY_LABELS } from "@/lib/types";
import { ChallengeCover } from "@/components/challenges/ChallengeCard";
import { Countdown } from "@/components/challenges/Countdown";
import { FreeBadge } from "@/components/challenges/FreeBadge";
import { StatusPill } from "@/components/challenges/StatusPill";
import { EntryCard } from "@/components/challenges/EntryCard";
import { EnterChallengeForm } from "@/components/challenges/EnterChallengeForm";
import { YourEntry } from "@/components/challenges/YourEntry";

type Params = Promise<{ slug: string }>;
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const data = await getChallengeBySlug((await params).slug);
  return data ? { title: data.challenge.title, description: data.challenge.prompt } : { title: "Challenge not found" };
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

  return (
    <main className="mx-auto flex max-w-[1200px] flex-col gap-6 px-4 pb-32 pt-6 sm:px-6" data-testid="challenge-detail" data-status={status}>
      <nav aria-label="Breadcrumb" className="text-sm text-ax-muted">
        <Link href="/challenges" className="hover:text-ax-white">Challenges</Link> <span aria-hidden>/</span>{" "}
        <span className="text-ax-silver">{challenge.title}</span>
      </nav>

      <header className="grid overflow-hidden rounded-2xl border border-ax-border bg-[radial-gradient(ellipse_at_90%_20%,rgb(124_58_237/0.35),transparent_50%),linear-gradient(110deg,#18181b,#111216)] md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="relative aspect-[16/9] md:aspect-auto md:min-h-[240px]">
          <ChallengeCover challenge={challenge} sizes="(min-width: 768px) 40vw, 100vw" priority />
        </div>
        <div className="flex flex-col gap-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2 text-xs text-ax-muted">
            <FreeBadge />
            <StatusPill status={status} />
            <span>{CATEGORY_LABELS[challenge.category]}</span>
            <span>· Free to enter</span>
          </div>
          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight">{challenge.title}</h1>
            <p className="mt-2 text-sm leading-relaxed text-ax-silver">{challenge.prompt}</p>
          </div>
          <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
            {status === "closed" ? (
              <p className="flex flex-col gap-0.5">
                <span className="text-xs uppercase tracking-wide text-ax-muted">Closed</span>
                <span className="font-display text-lg font-semibold">{formatDeadline(challenge.endsAt)}</span>
              </p>
            ) : (
              <Countdown target={status === "upcoming" ? challenge.startsAt : challenge.endsAt} serverNow={now} label={status === "upcoming" ? "Opens in" : "Closes in"} />
            )}
            <p className="flex flex-col gap-0.5">
              <span className="text-xs uppercase tracking-wide text-ax-muted">Entries</span>
              <span className="tabular font-display text-2xl font-bold" data-testid="entry-count">{challenge.entryCount}</span>
            </p>
            <p className="flex flex-col gap-0.5">
              <span className="text-xs uppercase tracking-wide text-ax-muted">Deadline</span>
              <span className="text-sm text-ax-white">{formatDeadline(challenge.endsAt)}</span>
            </p>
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

          <section aria-labelledby="entries-h" className="flex flex-col gap-3">
            <h2 id="entries-h" className="font-display text-lg font-semibold">
              Entries <span className="tabular text-ax-muted">{challenge.entryCount}</span>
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
            <h2 id="rules-h" className="font-display mb-2 text-base font-semibold">Rules &amp; prompt</h2>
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
        </aside>
      </div>
    </main>
  );
}
