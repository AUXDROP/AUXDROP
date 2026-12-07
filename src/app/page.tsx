import Link from "next/link";
import type { Metadata } from "next";
import { FilterBar } from "@/components/explore/FilterBar";
import { ProjectCard } from "@/components/projects/ProjectCard";
import { getExploreProjects } from "@/lib/projects/queries";
import { parseExploreParams } from "@/lib/validation/project";
import { CATEGORY_LABELS } from "@/lib/types";

export const metadata: Metadata = { title: "Explore" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Explore: filter strip + project grid, straight away (no hero wall). */
export default async function ExplorePage({ searchParams }: { searchParams: SearchParams }) {
  const params = parseExploreParams(await searchParams);
  const { projects, source } = await getExploreProjects(params);

  return (
    <main className="mx-auto flex max-w-[1600px] flex-col gap-5 px-4 pb-28 pt-4 sm:px-6">
      <h1 className="sr-only">Explore</h1>
      <FilterBar params={params} />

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
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6"
        >
          {projects.map((p, i) => (
            <ProjectCard key={p.id} project={p} priority={i < 6} />
          ))}
        </section>
      ) : (
        <div data-testid="empty-state" className="rounded-lg border border-dashed border-ax-border px-6 py-16 text-center">
          <p className="font-display text-lg font-semibold">No projects match yet</p>
          <p className="mt-1 text-sm text-ax-silver">Try another channel or clear your search.</p>
          <Link href="/" className="mt-4 inline-block text-sm font-semibold text-ax-signal hover:underline">
            Clear filters
          </Link>
        </div>
      )}
    </main>
  );
}
