import Image from "next/image";
import Link from "next/link";
import type { ExploreProject, HireContext, PlayableTrack } from "@/lib/types";
import { CATEGORY_LABELS, ROLE_LABELS } from "@/lib/types";
import { formatDuration } from "@/lib/validation/audio";
import { hasComparison, orderedSources } from "@/lib/projects/explore";
import { PlayButton } from "./PlayButton";
import { AiBadge } from "./AiBadge";
import { Avatar } from "@/components/profile/Avatar";
import { showcaseCreator, showcaseProjectStats } from "@/lib/seed/showcase";
import { StatRow, VerifiedBadge } from "@/components/showcase/Showcase";
import { cardSpecChips, gameCreditLine } from "@/lib/projects/specs";

import { ProMarker } from "@/components/creators/ProMarker";
import { skipOptimizer } from "@/lib/image";
export { skipOptimizer };

/**
 * The player's view of a project. Waveform peaks are dropped unless asked for
 * (cards never draw them, and 800 numbers per source would bloat grid pages).
 */
export function toPlayableTrack(p: ExploreProject, opts: { peaks?: boolean; hire?: HireContext } = {}): PlayableTrack {
  return {
    id: p.id,
    title: p.title,
    creatorName: p.creator.displayName,
    coverImageUrl: p.coverImageUrl,
    sources: orderedSources(p.audio).map((s) => (opts.peaks ? s : { ...s, peaks: null })),
    statsProjectId: p.id,
    ...(opts.hire ? { hire: opts.hire } : {}),
  };
}

/** Portfolio card: wide artwork with inline play, title, creator + role, tags, key metadata. */
export function ProjectCard({ project, priority = false }: { project: ExploreProject; priority?: boolean }) {
  const track = toPlayableTrack(project);
  const primary = track.sources[0];
  const ab = hasComparison(project.audio);
  const stats = showcaseProjectStats(project.id);
  const showcase = showcaseCreator(project.creator.username);
  const credit = gameCreditLine(project.gameAudio);
  const chips = cardSpecChips(project.gameAudio);

  return (
    <article
      data-testid="project-card"
      data-project-id={project.id}
      data-category={project.category}
      className="group relative flex flex-col overflow-hidden rounded-xl border border-ax-border bg-ax-dark transition-colors hover:border-ax-muted/60"
    >
      <div className="relative aspect-[16/10] overflow-hidden bg-ax-black">
        <Image
          src={project.coverImageUrl}
          alt=""
          fill
          sizes="(min-width: 1536px) 25vw, (min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
          className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          priority={priority}
          unoptimized={skipOptimizer(project.coverImageUrl)}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-ax-black via-ax-black/30 to-transparent" />
        <PlayButton track={track} variant="overlay" className="absolute right-3 top-3 z-10" />
        {ab && (
          <span className="absolute left-3 top-3 rounded bg-ax-black/80 px-1.5 py-0.5 text-[11px] font-semibold tracking-wide text-ax-white">
            A/B
          </span>
        )}
        <div className="absolute inset-x-0 bottom-0 flex items-end gap-3 p-3.5">
          <div className="min-w-0 flex-1">
            <h2 className="font-display line-clamp-1 text-lg font-bold leading-snug text-ax-white drop-shadow">
              <Link href={`/projects/${project.slug}`} className="hover:underline" data-testid="project-link">
                {project.title}
              </Link>
            </h2>
            <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm text-ax-white/85">
              <Avatar url={null} username={project.creator.username} name={project.creator.displayName} size={18} className="!border-0 !shadow-none" />
              <Link href={`/u/${project.creator.username}`} className="font-medium hover:underline">
                {project.creator.displayName}
              </Link>
              {showcase?.verified && <VerifiedBadge className="ml-1" />}
              {project.creator.isPro && <ProMarker />}
              {project.creator.roles[0] && <span className="truncate text-ax-white/60"> · {ROLE_LABELS[project.creator.roles[0]]}</span>}
            </p>
            {project.genres.length > 0 && (
              <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label="Tags">
                {project.genres.slice(0, 3).map((g) => (
                  <li key={g} className="rounded-full bg-ax-black/60 px-2 py-0.5 text-[11px] text-ax-white/90 backdrop-blur">
                    {g}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {primary && <span className="tabular shrink-0 text-xs font-medium text-ax-white/90">{formatDuration(primary.durationSeconds)}</span>}
        </div>
      </div>

      <div className="flex flex-col gap-1.5 px-3.5 pt-2.5" data-testid="card-specs">
        {credit && (
          <p className="truncate text-xs text-ax-silver" data-testid="card-game-credit">
            <span className="text-ax-muted">Game:</span> {credit}
          </p>
        )}
        <ul className="flex flex-wrap gap-1.5" aria-label="Category and specs, as described by the creator">
          <li className="rounded border border-ax-signal/40 bg-ax-signal/10 px-1.5 py-0.5 text-[11px] font-semibold text-ax-white">
            {CATEGORY_LABELS[project.category]}
          </li>
          {project.stemCount >= 2 && (
            <li className="rounded border border-ax-electric/50 bg-ax-electric/15 px-1.5 py-0.5 text-[11px] font-semibold text-ax-white" data-testid="card-stems">
              {project.stemCount} stems
            </li>
          )}
          {chips.map((c) => (
            <li key={c} className="tabular rounded border border-ax-border px-1.5 py-0.5 text-[11px] text-ax-silver">
              {c}
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 whitespace-nowrap px-3.5 py-2.5 text-xs">
        {stats ? (
          <StatRow stats={stats} />
        ) : (
          <>
            {project.bpm !== null && <span className="tabular shrink-0 text-ax-muted">{project.bpm} BPM</span>}
          </>
        )}
        <AiBadge value={project.aiDisclosure} className="ml-auto shrink-0" />
      </div>
    </article>
  );
}
