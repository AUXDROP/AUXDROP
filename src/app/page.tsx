import Image from "next/image";
import Link from "next/link";
import type { Metadata } from "next";
import { FilterBar } from "@/components/explore/FilterBar";
import { ExploreRail } from "@/components/explore/ExploreRail";
import { ProjectGrid } from "@/components/projects/ProjectGrid";
import { getExploreProjects } from "@/lib/projects/queries";
import { parseExploreParams } from "@/lib/validation/project";
import { getCurrentUser } from "@/lib/auth/session";
import { authUrl } from "@/lib/auth/redirect";

export const metadata: Metadata = { title: "Explore" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Explore: a short intro line, the category tabs, and the project grid right
 * away (no tall hero wall), with highlights in a right rail on wide screens.
 */
export default async function ExplorePage({ searchParams }: { searchParams: SearchParams }) {
  const params = parseExploreParams(await searchParams);
  const [{ projects, source }, user] = await Promise.all([getExploreProjects(params), getCurrentUser()]);
  const showIntro = !params.q && !params.category;

  return (
    <main className="mx-auto flex max-w-[1600px] flex-col gap-5 px-4 pb-28 pt-4 sm:px-6 lg:pt-6">
      {showIntro ? (
        <section
          aria-labelledby="explore-title"
          data-testid="explore-intro"
          className="relative isolate flex flex-col gap-3 overflow-hidden rounded-2xl border border-ax-border bg-ax-surface px-4 py-4 sm:min-h-[150px] sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-7 sm:py-6"
        >
          <Image src="/brand/explore-hero.svg" alt="" fill priority unoptimized sizes="100vw" className="-z-20 object-cover opacity-90" />
          <div aria-hidden className="absolute inset-0 -z-10 bg-ax-black/70 sm:bg-transparent sm:bg-[linear-gradient(90deg,#09090B_0%,rgb(9_9_11/0.85)_35%,rgb(9_9_11/0.2)_75%,rgb(9_9_11/0.5)_100%)]" />
          <div>
            <h1 id="explore-title" className="font-display text-xl font-bold leading-tight tracking-tight sm:text-4xl">
              A home for music <span className="text-ax-signal">creators.</span>
            </h1>
            <p className="mt-1 text-[13px] text-ax-white/80 sm:text-base">Showcase complete projects and get discovered.</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Link href="/projects" className="rounded-full bg-ax-signal px-3.5 py-1.5 text-[13px] font-semibold hover:bg-ax-signal/90 sm:px-4 sm:py-2 sm:text-sm">
              Explore projects →
            </Link>
            <Link
              href={user ? `/u/${user.username}` : authUrl("/publish", "signup")}
              className="rounded-full border border-ax-white/40 px-3.5 py-1.5 text-[13px] font-semibold sm:px-4 sm:py-2 sm:text-sm hover:border-ax-white"
            >
              {user ? "View your portfolio" : "Create your portfolio"}
            </Link>
          </div>
        </section>
      ) : (
        <h1 className="sr-only">Explore</h1>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_280px]">
        <div className="flex min-w-0 flex-col gap-5">
          <FilterBar params={params} />
          <ProjectGrid projects={projects} params={params} source={source} clearHref="/" />
        </div>
        <ExploreRail projects={projects} />
      </div>
    </main>
  );
}
