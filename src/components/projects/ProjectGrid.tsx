import Link from "next/link";
import type { ExploreProject } from "@/lib/types";
import type { ExploreParams } from "@/lib/validation/project";
import type { ProjectSource } from "@/lib/projects/queries";
import { CATEGORY_LABELS } from "@/lib/types";
import { ProjectCard } from "./ProjectCard";

/** Result summary + responsive grid (1 column on phones, 2 on tablets, 3+ on wide screens) + empty state. */
export function ProjectGrid({
  projects,
  params,
  source,
  clearHref,
}: {
  projects: ExploreProject[];
  params: ExploreParams;
  source: ProjectSource;
  clearHref: string;
}) {
  const filtered = Boolean(params.q || params.category);
  return (
    <>
      {(params.q || source === "seed") && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ax-muted">
          {params.q && (
            <p data-testid="search-summary">
              <span className="tabular">{projects.length}</span> result{projects.length === 1 ? "" : "s"} for{" "}
              <span className="text-ax-white">&ldquo;{params.q}&rdquo;</span>
              {params.category && <> in {CATEGORY_LABELS[params.category]}</>}
            </p>
          )}
          {source === "seed" && <p data-testid="sample-data-note">Showing sample projects.</p>}
        </div>
      )}

      {projects.length > 0 ? (
        <section
          aria-label="Projects"
          data-testid="project-grid"
          className="grid grid-cols-1 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(250px,1fr))]"
        >
          {projects.map((p, i) => (
            <ProjectCard key={p.id} project={p} priority={i < 6} />
          ))}
        </section>
      ) : (
        <div data-testid="empty-state" className="rounded-xl border border-dashed border-ax-border px-6 py-16 text-center">
          {filtered ? (
            <>
              <p className="font-display text-lg font-semibold">No projects match yet</p>
              <p className="mt-1 text-sm text-ax-silver">Try another category or clear your search.</p>
              <Link href={clearHref} className="mt-4 inline-block text-sm font-semibold text-ax-signal hover:underline">
                Clear filters
              </Link>
            </>
          ) : (
            <>
              <p className="font-display text-lg font-semibold">No projects published yet</p>
              <p className="mt-1 text-sm text-ax-silver">Be the first to add a complete project to your portfolio.</p>
              <Link href="/publish" className="mt-4 inline-block rounded-full bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90">
                Publish a project
              </Link>
            </>
          )}
        </div>
      )}
    </>
  );
}
