import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import clsx from "clsx";
import { getCreatorPortfolio } from "@/lib/projects/queries";
import { getCurrentUser } from "@/lib/auth/session";
import { CATEGORY_LABELS, PROJECT_CATEGORIES, ROLE_LABELS, type ProjectCategory } from "@/lib/types";
import { ProjectCard } from "@/components/projects/ProjectCard";
import { CopyLinkButton } from "@/components/profile/CopyLinkButton";
import { Avatar } from "@/components/profile/Avatar";
import { EntryCard } from "@/components/challenges/EntryCard";
import { getEntriesByCreator } from "@/lib/challenges/queries";
import { skipOptimizer } from "@/components/projects/ProjectCard";
import Image from "next/image";
import { ReportButton } from "@/components/moderation/ReportButton";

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
  const entries = await getEntriesByCreator(profile.id);
  const isOwner = viewer?.id === profile.id;

  const used = PROJECT_CATEGORIES.filter((c) => projects.some((p) => p.category === c));
  const filter = typeof sp.category === "string" && (used as string[]).includes(sp.category) ? (sp.category as ProjectCategory) : null;
  const shown = filter ? projects.filter((p) => p.category === filter) : projects;

  return (
    <main className="mx-auto max-w-[1600px] px-4 pb-32 pt-6 sm:px-6" data-testid="creator-profile">
      {profile.bannerUrl && (
        <div className="relative -mx-4 mb-4 h-32 overflow-hidden sm:mx-0 sm:h-44 sm:rounded-lg" data-testid="profile-banner">
          <Image src={profile.bannerUrl} alt="" fill sizes="100vw" priority className="object-cover" unoptimized={skipOptimizer(profile.bannerUrl)} />
        </div>
      )}
      <header className="flex flex-col gap-5 rounded-2xl border border-ax-border bg-ax-surface p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-center gap-4">
          <Avatar url={profile.avatarUrl} name={profile.displayName} size={80} />
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold tracking-tight">{profile.displayName}</h1>
            <p className="text-sm text-ax-silver">
              @{profile.username}
              {profile.location && <span data-testid="profile-location"> · {profile.location}</span>}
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
          {!isOwner && (
            <ReportButton targetType="profile" targetId={profile.id} targetLabel={`${profile.displayName} (@${profile.username})`} />
          )}
          {isOwner && (
            <>
              <Link href="/account/profile" data-testid="edit-profile" className="rounded-full border border-ax-border px-3.5 py-1.5 text-sm font-semibold hover:border-ax-silver">
                Edit profile
              </Link>
              <Link href="/account" className="rounded-full border border-ax-border px-3.5 py-1.5 text-sm font-semibold hover:border-ax-silver">
                Account
              </Link>
              <Link href="/publish" className="rounded-full bg-ax-signal px-3.5 py-1.5 text-sm font-semibold hover:bg-ax-signal/90">
                Publish
              </Link>
            </>
          )}
        </div>
      </header>

      {(profile.bio || profile.externalLinks.length > 0) && (
        <div className="flex flex-col gap-3 py-5">
          {profile.bio && <p className="max-w-2xl text-sm leading-relaxed text-ax-silver" data-testid="profile-bio">{profile.bio}</p>}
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
          <div data-testid="profile-grid" className="grid grid-cols-1 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(250px,1fr))]">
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
      {entries.length > 0 && (
        <section aria-labelledby="entries-h" className="mt-10 flex flex-col gap-4" data-testid="profile-entries">
          <h2 id="entries-h" className="font-display text-lg font-semibold">
            Challenge entries <span className="tabular text-ax-muted">{entries.length}</span>
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {entries.map((e) => <EntryCard key={e.id} entry={e} coverUrl={null} showChallenge />)}
          </div>
        </section>
      )}
    </main>
  );
}
