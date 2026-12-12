import Link from "next/link";
import type { Metadata } from "next";
import { Suspense } from "react";
import clsx from "clsx";
import { searchCatalog } from "@/lib/search/queries";
import { MIN_QUERY_LENGTH } from "@/lib/search/fuzzy";
import { ROLE_LABELS } from "@/lib/types";
import { ProjectCard } from "@/components/projects/ProjectCard";
import { Avatar } from "@/components/profile/Avatar";
import { SearchField } from "@/components/layout/SearchField";
import { PackCard } from "@/components/packs/PackCard";
import { ProMarker } from "@/components/creators/ProMarker";

export const metadata: Metadata = { title: "Search", robots: { index: false } };
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const TABS = ["projects", "creators", "packs"] as const;
const TAB_LABELS: Record<(typeof TABS)[number], string> = { projects: "Projects", creators: "Creators", packs: "Packs" };
type Tab = (typeof TABS)[number];

export default async function SearchPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const q = (typeof sp.q === "string" ? sp.q : "").trim().slice(0, 80);
  const results = q.length >= MIN_QUERY_LENGTH ? await searchCatalog(q) : { projects: [], creators: [], packs: [] };
  const counts = { projects: results.projects.length, creators: results.creators.length, packs: results.packs.length };
  // Default to whichever tab has results (projects first).
  const requested = TABS.includes(sp.tab as Tab) ? (sp.tab as Tab) : null;
  const tab: Tab =
    requested ?? (counts.projects > 0 ? "projects" : counts.creators > 0 ? "creators" : counts.packs > 0 ? "packs" : "projects");
  const tabHref = (t: Tab) => `/search?${new URLSearchParams({ q, tab: t })}`;

  return (
    <main className="mx-auto flex max-w-[1600px] flex-col gap-5 px-4 pb-28 pt-6 sm:px-6">
      <h1 className="font-display text-3xl font-bold tracking-tight">Search</h1>
      <div className="md:hidden">
        <Suspense fallback={null}>
          <SearchField id="page-search" />
        </Suspense>
      </div>

      {q.length < MIN_QUERY_LENGTH ? (
        <p className="text-sm text-ax-silver" data-testid="search-hint">Search projects, creators, and packs by title, name, genre, role, tool, engine, or location. Typos are fine.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-ax-muted" data-testid="search-summary">
              Results for <span className="text-ax-white">&ldquo;{q}&rdquo;</span>
            </p>
            <nav aria-label="Search results" className="flex gap-0.5 rounded-full border border-ax-border bg-ax-dark p-0.5">
              {TABS.map((t) => (
                <Link
                  key={t}
                  href={tabHref(t)}
                  aria-current={tab === t ? "page" : undefined}
                  data-testid={`search-tab-${t}`}
                  className={clsx("rounded-full px-3 py-1 text-sm font-semibold", tab === t ? "bg-ax-white text-ax-black" : "text-ax-silver hover:text-ax-white")}
                >
                  {TAB_LABELS[t]} <span className="tabular">{counts[t]}</span>
                </Link>
              ))}
            </nav>
          </div>

          {tab === "projects" &&
            (results.projects.length > 0 ? (
              <section aria-label="Projects" data-testid="search-projects" className="grid grid-cols-1 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(250px,1fr))]">
                {results.projects.map((h) => h.kind === "project" && <ProjectCard key={h.project.id} project={h.project} />)}
              </section>
            ) : (
              <Empty q={q} what="projects" />
            ))}

          {tab === "packs" &&
            (results.packs.length > 0 ? (
              <section aria-label="Packs" data-testid="search-packs" className="grid grid-cols-1 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
                {results.packs.map((p) => <PackCard key={p.id} pack={p} />)}
              </section>
            ) : (
              <Empty q={q} what="packs" />
            ))}

          {tab === "creators" &&
            (results.creators.length > 0 ? (
              <ul aria-label="Creators" data-testid="search-creators" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {results.creators.map(
                  (h) =>
                    h.kind === "creator" && (
                      <li key={h.creator.id} data-testid="search-creator" className="flex items-center gap-3 rounded-xl border border-ax-border bg-ax-dark p-3 transition-colors hover:border-ax-muted/60">
                        <Avatar url={h.creator.avatarUrl} name={h.creator.displayName} size={48} username={h.creator.username} />
                        <div className="min-w-0">
                          <Link href={`/u/${h.creator.username}`} className="font-display font-semibold hover:underline">
                            {h.creator.displayName}
                          </Link>
                          {h.creator.isPro && <ProMarker className="ml-1.5 align-middle" />}
                          <p className="line-clamp-1 text-sm text-ax-silver">
                            @{h.creator.username}
                            {h.creator.roles[0] && <> · {ROLE_LABELS[h.creator.roles[0]]}</>}
                            {h.creator.location && <> · {h.creator.location}</>}
                          </p>
                        </div>
                      </li>
                    ),
                )}
              </ul>
            ) : (
              <Empty q={q} what="creators" />
            ))}
        </>
      )}
    </main>
  );
}

function Empty({ q, what }: { q: string; what: string }) {
  return (
    <div data-testid="search-empty" className="rounded-xl border border-dashed border-ax-border px-6 py-16 text-center">
      <p className="font-display text-lg font-semibold">No {what} match &ldquo;{q}&rdquo;</p>
      <p className="mt-1 text-sm text-ax-silver">Try a shorter or different word.</p>
    </div>
  );
}
