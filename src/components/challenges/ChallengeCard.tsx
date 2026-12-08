import Image from "next/image";
import Link from "next/link";
import type { Challenge } from "@/lib/types";
import { CATEGORY_LABELS } from "@/lib/types";
import { challengeStatus, formatDeadline } from "@/lib/challenges/status";
import { skipOptimizer } from "@/components/projects/ProjectCard";
import { StatusPill } from "./StatusPill";
import { FreeBadge } from "./FreeBadge";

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

/** Compact card for the challenge lists. */
export function ChallengeCard({ challenge, now }: { challenge: Challenge; now: number }) {
  const status = challengeStatus(challenge, now);
  return (
    <article data-testid="challenge-card" data-status={status} className="group flex flex-col overflow-hidden rounded-xl border border-ax-border bg-ax-dark">
      <div className="relative aspect-[16/9] overflow-hidden">
        <ChallengeCover challenge={challenge} sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw" />
        <div className="absolute left-3 top-3 flex gap-1.5">
          <StatusPill status={status} />
          <FreeBadge className="bg-ax-black/80" />
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <h3 className="font-display text-[15px] font-semibold leading-snug">
          <Link href={`/challenges/${challenge.slug}`} className="hover:underline">
            {challenge.title}
          </Link>
        </h3>
        <p className="line-clamp-2 text-sm text-ax-silver">{challenge.prompt}</p>
        <p className="mt-auto flex flex-wrap gap-x-2 pt-1 text-xs text-ax-muted">
          <span>{CATEGORY_LABELS[challenge.category]}</span>
          <span>
            · <span className="tabular">{challenge.entryCount}</span> {challenge.entryCount === 1 ? "entry" : "entries"}
          </span>
          <span>
            · {status === "upcoming" ? "Opens" : status === "open" ? "Closes" : "Closed"}{" "}
            {formatDeadline(status === "upcoming" ? challenge.startsAt : challenge.endsAt)}
          </span>
        </p>
      </div>
    </article>
  );
}
