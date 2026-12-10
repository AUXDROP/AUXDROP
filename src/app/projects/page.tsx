import { pageMetadata } from "@/lib/seo/metadata";
import type { Metadata } from "next";
import { FilterBar } from "@/components/explore/FilterBar";
import { ProjectGrid } from "@/components/projects/ProjectGrid";
import { getExploreProjects } from "@/lib/projects/queries";
import { parseExploreParams } from "@/lib/validation/project";

export const metadata: Metadata = pageMetadata({
  title: "Game audio projects: SFX, UI, ambience, and game music",
  description:
    "Browse game audio projects on AUXDROP: sound effects, UI audio, ambience, foley, game music, and adaptive music, with audio previews, technical specs, and credits.",
  path: "/projects",
});

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** /projects: the full portfolio project directory, filterable by category and sortable. */
export default async function ProjectsPage({ searchParams }: { searchParams: SearchParams }) {
  const params = parseExploreParams(await searchParams);
  const { projects, source } = await getExploreProjects(params);

  return (
    <main className="mx-auto flex max-w-[1600px] flex-col gap-5 px-4 pb-28 pt-6 sm:px-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">Projects</h1>
          <p className="mt-1 text-sm text-ax-silver">Sound effects, UI audio, ambience, foley, and game music from independent creators.</p>
        </div>
        <form role="search" action="/projects" className="relative w-full sm:w-80">
          <label htmlFor="projects-q" className="sr-only">Filter projects</label>
          <input
            id="projects-q"
            type="search"
            name="q"
            defaultValue={params.q}
            maxLength={80}
            placeholder="Filter projects"
            className="h-10 w-full rounded-full border border-ax-border bg-ax-dark px-4 text-sm text-ax-white placeholder:text-ax-muted focus:border-ax-silver focus:outline-none"
          />
          {params.category && <input type="hidden" name="category" value={params.category} />}
          {params.sort !== "trending" && <input type="hidden" name="sort" value={params.sort} />}
        </form>
      </header>
      <FilterBar params={params} basePath="/projects" />
      <ProjectGrid projects={projects} params={params} source={source} clearHref="/projects" />
    </main>
  );
}
