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

  const fromChallenges = entries.filter((e) => e.promotedProjectSlug).length;
  const panel = "rounded-xl border border-ax-border bg-ax-surface p-5";

  return (
    <main className="mx-auto grid max-w-[1600px] gap-6 px-4 pb-32 pt-6 sm:px-6 xl:grid-cols-[minmax(0,1fr)_300px]" data-testid="creator-profile">
      <div className="flex min-w-0 flex-col">
      <header className="overflow-hidden rounded-2xl border border-ax-border bg-ax-surface">
        {profile.bannerUrl ? (
          <div className="relative h-36 sm:h-52" data-testid="profile-banner">
            <Image src={profile.bannerUrl} alt="" fill sizes="100vw" priority className="object-cover" unoptimized={skipOptimizer(profile.bannerUrl)} />
          </div>
        ) : projects[0] ? (
          <div aria-hidden className="relative h-36 sm:h-52">
            <Image src={projects[0].coverImageUrl} alt="" fill sizes="100vw" priority className="object-cover opacity-70" unoptimized={skipOptimizer(projects[0].coverImageUrl)} />
            <div className="absolute inset-0 bg-gradient-to-t from-ax-surface to-transparent" />
          </div>
        ) : (
          <div aria-hidden className="h-24 bg-[radial-gradient(ellipse_at_80%_0%,rgb(124_58_237/0.45),transparent_55%),radial-gradient(ellipse_at_10%_100%,rgb(255_59_48/0.3),transparent_50%),linear-gradient(110deg,#18181b,#111216)] sm:h-32" />
        )}
        <div className="flex flex-col gap-4 px-5 pb-5 sm:px-6">
          <div className="-mt-12 flex flex-col gap-4 sm:-mt-14 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex items-end gap-4">
              <Avatar url={profile.avatarUrl} name={profile.displayName} size={112} className="border-4 border-ax-surface" />
              <div className="min-w-0 pb-1 pt-12 sm:pt-14">
                <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{profile.displayName}</h1>
                <p className="text-sm text-ax-silver">@{profile.username}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <CopyLinkButton path={`/u/${profile.username}`} label="Share profile" />
              {!isOwner && (
                <ReportButton targetType="profile" targetId={profile.id} targetLabel={`${profile.displayName} (@${profile.username})`} />
              )}
              {isOwner && (
                <>
                  <Link href="/account/profile" data-testid="edit-profile" className="rounded-full border border-ax-border px-3.5 py-1.5 text-sm font-semibold hover:border-ax-silver">
                    Edit profile
                  </Link>
                  <Link href="/publish" className="rounded-full bg-ax-signal px-3.5 py-1.5 text-sm font-semibold hover:bg-ax-signal/90">
                    Publish
                  </Link>
                </>
              )}
            </div>
          </div>

          {profile.roles.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label="Roles">
              {profile.roles.map((r, i) => (
                <li
                  key={r}
                  className={clsx(
                    "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                    i === 0 ? "bg-ax-signal/15 text-[#ff6b63]" : "border border-ax-border text-ax-silver",
                  )}
                >
                  {ROLE_LABELS[r]}
                </li>
              ))}
            </ul>
          )}

          <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-ax-silver">
            {profile.location && <span data-testid="profile-location">{profile.location}</span>}
            <span>
              <span className="tabular font-semibold text-ax-white">{projects.length}</span> {projects.length === 1 ? "project" : "projects"}
            </span>
            <span>
              <span className="tabular font-semibold text-ax-white">{entries.length}</span> challenge {entries.length === 1 ? "entry" : "entries"}
            </span>
          </p>

          {profile.bio && <p className="max-w-3xl text-sm leading-relaxed text-ax-white/85" data-testid="profile-bio">{profile.bio}</p>}
          {profile.externalLinks.length > 0 && (
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {profile.externalLinks.map((l) => (
                <li key={l.url}>
                  <a href={l.url} target="_blank" rel="noopener noreferrer nofollow ugc" className="text-sm font-semibold text-ax-silver hover:text-ax-white">
                    {l.label} ↗
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </header>

      <section aria-labelledby="portfolio-h" className="mt-6 flex flex-col gap-4">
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
          <div className="rounded-xl border border-dashed border-ax-border px-6 py-14 text-center" data-testid="profile-empty">
            <p className="font-display text-lg font-semibold">{isOwner ? "Your portfolio is empty" : "No projects yet"}</p>
            {isOwner && (
              <Link href="/publish" className="mt-4 inline-block rounded-full bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90">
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
      </div>

      <aside aria-label="Creator highlights" className="flex flex-col gap-4">
        <section aria-labelledby="glance-h" className={panel}>
          <h2 id="glance-h" className="font-display text-base font-semibold">At a glance</h2>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-xs text-ax-muted">Projects</dt>
              <dd className="tabular font-display text-xl font-bold">{projects.length}</dd>
            </div>
            <div>
              <dt className="text-xs text-ax-muted">Challenge entries</dt>
              <dd className="tabular font-display text-xl font-bold">{entries.length}</dd>
            </div>
            <div>
              <dt className="text-xs text-ax-muted">From challenges</dt>
              <dd className="tabular font-display text-xl font-bold">{fromChallenges}</dd>
            </div>
            <div>
              <dt className="text-xs text-ax-muted">Categories</dt>
              <dd className="tabular font-display text-xl font-bold">{used.length}</dd>
            </div>
          </dl>
        </section>
        {entries.length > 0 && (
          <section aria-labelledby="recent-ch-h" className={panel}>
            <h2 id="recent-ch-h" className="font-display text-base font-semibold">Recent challenges</h2>
            <ul className="mt-2 flex flex-col">
              {entries.slice(0, 4).map(
                (e) =>
                  e.challenge && (
                    <li key={e.id}>
                      <Link href={`/challenges/${e.challenge.slug}`} className="-mx-2 block rounded-lg px-2 py-2 hover:bg-ax-dark">
                        <span className="block truncate text-sm font-semibold">{e.challenge.title}</span>
                        <span className="block truncate text-xs text-ax-silver">{e.title}</span>
                      </Link>
                    </li>
                  ),
              )}
            </ul>
          </section>
        )}
      </aside>
    </main>
  );
}
