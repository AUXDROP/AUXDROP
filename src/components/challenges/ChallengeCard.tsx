import Image from "next/image";
import Link from "next/link";
import type { Challenge } from "@/lib/types";
import { challengeStatus, countdownParts } from "@/lib/challenges/status";
import { skipOptimizer } from "@/lib/image";
import { compactNumber, showcaseChallenge } from "@/lib/seed/showcase";
import { StatusPill } from "./StatusPill";
import { BriefBadge } from "./BriefBadge";

export function ChallengeCover({ challenge, sizes, priority }: { challenge: Challenge; sizes: string; priority?: boolean }) {
  return challenge.coverImageUrl ? (
    <Image
      src={challenge.coverImageUrl}
      alt=""
      fill
      sizes={sizes}
      priority={priority}
      className="object-cover"
      unoptimized={skipOptimizer(challenge.coverImageUrl)}
    />
  ) : (
    <div className="absolute inset-0 bg-gradient-to-br from-ax-electric to-ax-signal" />
  );
}

/** Entries shown for a challenge: real entries, plus the sample showcase total for seed challenges. */
export function displayEntryCount(c: Challenge): number {
  return (showcaseChallenge(c.slug)?.entries ?? 0) + c.entryCount;
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function remaining(iso: string, now: number): string {
  const p = countdownParts(Date.parse(iso), now);
  return p.days > 0 ? `${p.days}d ${String(p.hours).padStart(2, "0")}h remaining` : `${String(p.hours).padStart(2, "0")}h ${String(p.minutes).padStart(2, "0")}m remaining`;
}

const KICKER = { open: "Open Challenge", upcoming: "Upcoming Challenge", closed: "Past Challenge" } as const;

/** Compact card for the challenge lists. */
export function ChallengeCard({ challenge, now }: { challenge: Challenge; now: number }) {
  const status = challengeStatus(challenge, now);
  const showcase = showcaseChallenge(challenge.slug);
  const entries = displayEntryCount(challenge);
  const entriesLabel = (
    <>
      <span className="tabular">{entries}</span> {entries === 1 ? "entry" : "entries"}
    </>
  );
  return (
    <article data-testid="challenge-card" data-status={status} className="group flex flex-col overflow-hidden rounded-xl border border-ax-border bg-ax-dark transition-colors hover:border-ax-muted/60">
      <div className="relative aspect-[16/9] overflow-hidden">
        <ChallengeCover challenge={challenge} sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw" />
        <BriefBadge className="absolute left-3 top-3 bg-ax-black/80" />
        <StatusPill status={status} className="absolute right-3 top-3" />
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3.5">
        <p className="text-xs text-ax-silver">{KICKER[status]}</p>
        <h3 className="font-display text-base font-semibold leading-snug">
          <Link href={`/challenges/${challenge.slug}`} className="hover:underline">
            {challenge.title}
          </Link>
        </h3>
        <p className="mt-auto flex flex-wrap items-center gap-x-1.5 pt-1 text-xs text-ax-silver">
          {status === "open" && (
            <>
              <span className="tabular">{remaining(challenge.endsAt, now)}</span> • {entriesLabel}
            </>
          )}
          {status === "upcoming" && (
            <>
              <span>Starts {shortDate(challenge.startsAt)}</span>
              {showcase && <span className="w-full pt-1.5 text-ax-muted">👥 {compactNumber(showcase.interested)}+ interested</span>}
            </>
          )}
          {status === "closed" && (
            <>
              {showcase?.winner ? <span>🏆 Winner: {showcase.winner}</span> : <span>Closed {shortDate(challenge.endsAt)}</span>} • {entriesLabel}
            </>
          )}
        </p>
        {status === "open" && (
          <Link
            href={`/challenges/${challenge.slug}`}
            className="mt-2 rounded-lg border border-ax-border py-1.5 text-center text-sm font-medium text-ax-white hover:border-ax-silver"
          >
            View Rules &amp; Enter
          </Link>
        )}
      </div>
    </article>
  );
}
