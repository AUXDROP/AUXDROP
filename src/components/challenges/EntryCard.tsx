import Image from "next/image";
import Link from "next/link";
import type { ChallengeEntry, PlayableTrack } from "@/lib/types";
import { ROLE_LABELS } from "@/lib/types";
import { formatDuration } from "@/lib/validation/audio";
import { PlayButton } from "@/components/projects/PlayButton";
import { AiBadge } from "@/components/projects/AiBadge";
import { skipOptimizer } from "@/components/projects/ProjectCard";
import { ReportButton } from "@/components/moderation/ReportButton";

const FALLBACK_COVER = "/icons/auxdrop_original_icon.svg";

export function entryTrack(entry: ChallengeEntry, coverUrl: string | null): PlayableTrack {
  return {
    id: `entry:${entry.id}`,
    title: entry.title,
    creatorName: entry.creator.displayName,
    coverImageUrl: coverUrl ?? FALLBACK_COVER,
    sources: [entry.audio],
  };
}

/** Audio entry tile: plays through the single app-wide player. */
export function EntryCard({ entry, coverUrl, showChallenge = false }: { entry: ChallengeEntry; coverUrl: string | null; showChallenge?: boolean }) {
  const track = entryTrack(entry, coverUrl);
  return (
    <article data-testid="entry-card" data-entry-id={entry.id} className="flex items-center gap-3 rounded-lg border border-ax-border bg-ax-dark p-3">
      <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-md bg-ax-black">
        <Image src={track.coverImageUrl} alt="" fill sizes="56px" className="object-cover opacity-80" unoptimized={skipOptimizer(track.coverImageUrl)} />
        <PlayButton track={track} className="absolute inset-0 m-auto !h-9 !w-9" />
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="font-display line-clamp-1 text-[15px] font-semibold">{entry.title}</h3>
        <p className="line-clamp-1 text-sm text-ax-silver">
          <Link href={`/u/${entry.creator.username}`} className="text-ax-white hover:underline">
            {entry.creator.displayName}
          </Link>
          {entry.creator.roles[0] && <span> · {ROLE_LABELS[entry.creator.roles[0]]}</span>}
          {showChallenge && entry.challenge && (
            <>
              {" · "}
              <Link href={`/challenges/${entry.challenge.slug}`} className="hover:underline">
                {entry.challenge.title}
              </Link>
            </>
          )}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="tabular text-ax-muted">{formatDuration(entry.audio.durationSeconds)}</span>
          <AiBadge value={entry.aiDisclosure} />
          {entry.promotedProjectSlug && (
            <Link
              href={`/projects/${entry.promotedProjectSlug}`}
              data-testid="entry-in-portfolio"
              className="rounded border border-ax-electric/60 px-1.5 py-0.5 text-[11px] font-medium text-[#a78bfa] hover:underline"
            >
              In portfolio
            </Link>
          )}
          <ReportButton targetType="challenge_submission" targetId={entry.id} targetLabel={entry.title} className="ml-auto !px-1 !py-0.5" />
        </div>
      </div>
    </article>
  );
}
