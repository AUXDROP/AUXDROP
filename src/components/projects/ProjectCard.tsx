import Image from "next/image";
import Link from "next/link";
import type { ExploreProject, PlayableTrack } from "@/lib/types";
import { CATEGORY_LABELS, ROLE_LABELS } from "@/lib/types";
import { formatDuration } from "@/lib/validation/audio";
import { hasComparison, orderedSources } from "@/lib/projects/explore";
import { PlayButton } from "./PlayButton";
import { AiBadge } from "./AiBadge";

/** SVG seed art and local-demo uploads (same-origin API route) bypass the image optimizer. */
export function skipOptimizer(url: string): boolean {
  return url.endsWith(".svg") || url.startsWith("/api/");
}

export function toPlayableTrack(p: ExploreProject): PlayableTrack {
  return {
    id: p.id,
    title: p.title,
    creatorName: p.creator.displayName,
    coverImageUrl: p.coverImageUrl,
    sources: orderedSources(p.audio),
  };
}

/** Dense card: artwork with inline play, title, creator + role, key metadata. */
export function ProjectCard({ project, priority = false }: { project: ExploreProject; priority?: boolean }) {
  const track = toPlayableTrack(project);
  const primary = track.sources[0];
  const ab = hasComparison(project.audio);

  return (
    <article
      data-testid="project-card"
      data-project-id={project.id}
      data-category={project.category}
      className="group flex flex-col overflow-hidden rounded-lg border border-ax-border bg-ax-dark"
    >
      <div className="relative aspect-square overflow-hidden">
        <Image
          src={project.coverImageUrl}
          alt=""
          fill
          sizes="(min-width: 1536px) 16vw, (min-width: 1024px) 20vw, (min-width: 640px) 33vw, 50vw"
          className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          priority={priority}
          unoptimized={skipOptimizer(project.coverImageUrl)}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-ax-black/70 via-transparent to-transparent" />
        <PlayButton track={track} className="absolute bottom-3 right-3" />
        <div className="absolute left-3 top-3 flex gap-1.5">
          {ab && (
            <span className="rounded bg-ax-black/80 px-1.5 py-0.5 text-[11px] font-semibold tracking-wide text-ax-white">
              A/B
            </span>
          )}
        </div>
        {primary && (
          <span className="tabular absolute bottom-3 left-3 rounded bg-ax-black/80 px-1.5 py-0.5 text-xs text-ax-silver">
            {formatDuration(primary.durationSeconds)}
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <h2 className="font-display line-clamp-1 text-[15px] font-semibold leading-snug text-ax-white">
          <Link href={`/projects/${project.slug}`} className="hover:underline" data-testid="project-link">
            {project.title}
          </Link>
        </h2>
        <p className="line-clamp-1 text-sm text-ax-silver">
          <Link href={`/u/${project.creator.username}`} className="text-ax-white hover:underline">
            {project.creator.displayName}
          </Link>
          {project.creator.roles[0] && <span> · {ROLE_LABELS[project.creator.roles[0]]}</span>}
        </p>
        <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1 text-xs">
          <span className="text-ax-muted">{CATEGORY_LABELS[project.category]}</span>
          {project.bpm !== null && <span className="tabular text-ax-muted">· {project.bpm} BPM</span>}
          <AiBadge value={project.aiDisclosure} className="ml-auto" />
        </div>
      </div>
    </article>
  );
}
