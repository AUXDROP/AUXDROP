import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import clsx from "clsx";
import { getCreatorPortfolio } from "@/lib/projects/queries";
import { getCurrentUser } from "@/lib/auth/session";
import { CATEGORY_LABELS, PROJECT_CATEGORIES, ROLE_LABELS, type ProjectCategory } from "@/lib/types";
import { ProjectCard } from "@/components/projects/ProjectCard";
import { CopyLinkButton } from "@/components/profile/CopyLinkButton";

type Params = Promise<{ username: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const data = await getCreatorPortfolio(decodeURIComponent((await params).username));
  if (!data) return { title: "Creator not found" };
  return { title: `${data.profile.displayName} (@${data.profile.username})`, description: data.profile.bio || undefined };
}

export default async function CreatorPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const username = decodeURIComponent((await params).username);
  const [data, viewer, sp] = await Promise.all([getCreatorPortfolio(username), getCurrentUser(), searchParams]);
  if (!data) notFound();
  const { profile, projects } = data;
  const isOwner = viewer?.id === profile.id;

  const used = PROJECT_CATEGORIES.filter((c) => projects.some((p) => p.category === c));
  const filter = typeof sp.category === "string" && (used as string[]).includes(sp.category) ? (sp.category as ProjectCategory) : null;
  const shown = filter ? projects.filter((p) => p.category === filter) : projects;

  return (
    <main className="mx-auto max-w-[1600px] px-4 pb-32 pt-6 sm:px-6" data-testid="creator-profile">
      <header className="flex flex-col gap-5 border-b border-ax-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-center gap-4">
          <div className="font-display grid h-20 w-20 shrink-0 place-items-center rounded-full border border-ax-border bg-gradient-to-br from-ax-electric to-ax-signal text-3xl font-bold uppercase">
            {profile.displayName.slice(0, 1)}
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold tracking-tight">{profile.displayName}</h1>
            <p className="text-sm text-ax-silver">
              @{profile.username}
              {profile.location && <> · {profile.location}</>}
            </p>
            {profile.roles.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Roles">
                {profile.roles.map((r) => (
                  <li key={r} className="rounded-full border border-ax-border px-2.5 py-0.5 text-xs text-ax-silver">{ROLE_LABELS[r]}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <CopyLinkButton path={`/u/${profile.username}`} />
          {isOwner && (
            <>
              <Link href="/account" className="rounded-md border border-ax-border px-3 py-1.5 text-sm font-semibold hover:border-ax-silver">
                Account
              </Link>
              <Link href="/publish" className="rounded-md bg-ax-signal px-3 py-1.5 text-sm font-semibold hover:bg-ax-signal/90">
                Publish
              </Link>
            </>
          )}
        </div>
      </header>

      {(profile.bio || profile.externalLinks.length > 0) && (
        <div className="flex flex-col gap-3 py-5">
          {profile.bio && <p className="max-w-2xl text-sm leading-relaxed text-ax-silver">{profile.bio}</p>}
          {profile.externalLinks.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {profile.externalLinks.map((l) => (
                <li key={l.url}>
                  <a href={l.url} target="_blank" rel="noopener noreferrer nofollow ugc" className="text-sm font-semibold text-ax-white hover:underline">
                    {l.label} ↗
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <section aria-labelledby="portfolio-h" className="mt-4 flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="portfolio-h" className="font-display mr-2 text-lg font-semibold">
            Projects <span className="tabular text-ax-muted">{projects.length}</span>
          </h2>
          {used.length > 1 && (
            <nav aria-label="Filter projects" className="flex flex-wrap gap-1.5">
              {[null, ...used].map((c) => (
                <Link
                  key={c ?? "all"}
                  href={c ? `/u/${profile.username}?category=${c}` : `/u/${profile.username}`}
                  aria-current={filter === c ? "page" : undefined}
                  className={clsx(
                    "rounded-full border px-3 py-1 text-xs font-semibold",
                    filter === c ? "border-ax-white bg-ax-white text-ax-black" : "border-ax-border text-ax-silver hover:text-ax-white",
                  )}
                >
                  {c ? CATEGORY_LABELS[c] : "All"}
                </Link>
              ))}
            </nav>
          )}
        </div>

        {shown.length > 0 ? (
          <div data-testid="profile-grid" className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
            {shown.map((p) => <ProjectCard key={p.id} project={p} />)}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-ax-border px-6 py-14 text-center" data-testid="profile-empty">
            <p className="font-display text-lg font-semibold">{isOwner ? "Your portfolio is empty" : "No projects yet"}</p>
            {isOwner && (
              <Link href="/publish" className="mt-4 inline-block rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90">
                Publish your first project
              </Link>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
