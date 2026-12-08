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

/** Portfolio card: wide artwork with inline play, title, creator + role, tags, key metadata. */
export function ProjectCard({ project, priority = false }: { project: ExploreProject; priority?: boolean }) {
  const track = toPlayableTrack(project);
  const primary = track.sources[0];
  const ab = hasComparison(project.audio);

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
        <div className="absolute inset-0 bg-gradient-to-t from-ax-black/80 via-transparent to-transparent" />
        <PlayButton track={track} variant="overlay" className="absolute right-3 top-3 z-10" />
        {ab && (
          <span className="absolute left-3 top-3 rounded bg-ax-black/80 px-1.5 py-0.5 text-[11px] font-semibold tracking-wide text-ax-white">
            A/B
          </span>
        )}
        {primary && (
          <span className="tabular absolute bottom-3 right-3 rounded bg-ax-black/70 px-1.5 py-0.5 text-xs text-ax-white">
            {formatDuration(primary.durationSeconds)}
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-2 p-3.5">
        <div className="min-w-0">
          <h2 className="font-display line-clamp-1 text-base font-semibold leading-snug text-ax-white">
            <Link href={`/projects/${project.slug}`} className="hover:underline" data-testid="project-link">
              {project.title}
            </Link>
          </h2>
          <p className="line-clamp-1 text-sm text-ax-silver">
            <Link href={`/u/${project.creator.username}`} className="text-ax-white/90 hover:underline">
              {project.creator.displayName}
            </Link>
            {project.creator.roles[0] && <span> · {ROLE_LABELS[project.creator.roles[0]]}</span>}
          </p>
        </div>
        {project.genres.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Tags">
            {project.genres.slice(0, 3).map((g) => (
              <li key={g} className="rounded-full bg-ax-border/70 px-2 py-0.5 text-[11px] text-ax-white/85">
                {g}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-0.5 text-xs">
          <span className="text-ax-muted">{CATEGORY_LABELS[project.category]}</span>
          {project.bpm !== null && <span className="tabular text-ax-muted">· {project.bpm} BPM</span>}
          <AiBadge value={project.aiDisclosure} className="ml-auto" />
        </div>
      </div>
    </article>
  );
}
