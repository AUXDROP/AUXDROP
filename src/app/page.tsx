import Image from "next/image";
import Link from "next/link";
import { pageMetadata, SITE_DESCRIPTION, SITE_TITLE } from "@/lib/seo/metadata";
import type { Metadata } from "next";
import { FilterBar } from "@/components/explore/FilterBar";
import { ExploreRail } from "@/components/explore/ExploreRail";
import { ProjectGrid } from "@/components/projects/ProjectGrid";
import { getExploreProjects } from "@/lib/projects/queries";
import { parseExploreParams } from "@/lib/validation/project";
import { getCurrentUser } from "@/lib/auth/session";
import { authUrl } from "@/lib/auth/redirect";

export const metadata: Metadata = {
  ...pageMetadata({ title: "Explore game audio portfolios", description: SITE_DESCRIPTION, path: "/" }),
  title: { absolute: SITE_TITLE },
};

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
          className="relative isolate flex min-h-[220px] flex-col justify-center gap-4 overflow-hidden rounded-2xl border border-ax-border bg-ax-surface px-5 py-6 sm:px-9 lg:min-h-[280px]"
        >
          <div aria-hidden className="absolute inset-y-0 right-0 -z-20 w-full sm:w-[62%]">
            <Image src="/brand/explore-hero.jpg" alt="" fill priority sizes="(min-width: 1024px) 60vw, 100vw" className="object-cover object-right" />
          </div>
          <div aria-hidden className="absolute inset-0 -z-10 bg-ax-black/70 sm:bg-[linear-gradient(90deg,#111216_0%,#111216_38%,rgb(17_18_22/0.6)_55%,rgb(17_18_22/0)_80%)]" />
          <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_70%_30%,rgb(124_58_237/0.35),transparent_55%)]" />
          <div className="max-w-xl">
            <h1 id="explore-title" className="font-display text-3xl font-bold leading-[1.02] tracking-tight sm:text-5xl lg:text-6xl">
              A home for{" "}
              <br />
              game <span className="text-ax-signal">audio.</span>
            </h1>
            <p className="mt-3 text-sm text-ax-white/85 sm:text-lg">Show your sound design and game music. Get found by indie studios.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/projects" className="rounded-full bg-ax-signal px-5 py-2.5 text-sm font-semibold shadow-[0_0_24px_rgb(255_59_48/0.35)] hover:bg-ax-signal/90">
              Explore projects →
            </Link>
            <Link
              href={user ? `/u/${user.username}` : authUrl("/publish", "signup")}
              className="rounded-full border border-ax-white/50 px-5 py-2.5 text-sm font-semibold hover:border-ax-white"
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
