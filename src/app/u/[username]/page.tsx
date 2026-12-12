import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { metaDescription, pageMetadata } from "@/lib/seo/metadata";
import { creatorJsonLd } from "@/lib/seo/structured-data";
import { JsonLd } from "@/components/seo/JsonLd";
import clsx from "clsx";
import { getCreatorPortfolio } from "@/lib/projects/queries";
import { getCurrentUser } from "@/lib/auth/session";
import { CATEGORY_LABELS, PROJECT_CATEGORIES, ROLE_LABELS, type ProjectCategory } from "@/lib/types";
import { OpenToWorkBadge } from "@/components/creators/OpenToWorkBadge";
import { ProjectCard } from "@/components/projects/ProjectCard";
import { CopyLinkButton } from "@/components/profile/CopyLinkButton";
import { Avatar } from "@/components/profile/Avatar";
import { EntryCard } from "@/components/challenges/EntryCard";
import { getEntriesByCreator } from "@/lib/challenges/queries";
import { skipOptimizer } from "@/components/projects/ProjectCard";
import Image from "next/image";
import { ReportButton } from "@/components/moderation/ReportButton";
import { compactNumber, showcaseCreator } from "@/lib/seed/showcase";
import { BadgePill, TrophyIcon, VerifiedBadge } from "@/components/showcase/Showcase";
import { FollowButton } from "@/components/showcase/FollowButton";
import { ContactButton } from "@/components/inquiries/ContactButton";
import { HireButton } from "@/components/commissions/HireButton";
import { isProCreator } from "@/lib/commerce/queries";
import { getStudioMemberIds, studioBackendForCurrentUser } from "@/lib/studio/context";
import { StudioMarker } from "@/components/studio/StudioMarker";
import { ShortlistButton } from "@/components/studio/ShortlistButton";
import { PackCard } from "@/components/packs/PackCard";
import { getPacksByCreator } from "@/lib/packs/queries";

type Params = Promise<{ username: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const data = await getCreatorPortfolio(decodeURIComponent((await params).username));
  if (!data) return { title: "Creator not found", robots: { index: false } };
  const { profile, projects } = data;
  const roles = profile.roles.map((r) => ROLE_LABELS[r]);
  const who = roles.length ? roles.join(", ").toLowerCase() : "game audio creator";
  const fallback = `${profile.displayName} (@${profile.username}) is a ${who}${profile.location ? ` based in ${profile.location}` : ""} on AUXDROP. Listen to ${projects.length} ${projects.length === 1 ? "project" : "projects"} in their portfolio.`;
  return pageMetadata({
    title: `${profile.displayName} (@${profile.username})${roles[0] ? ` · ${roles[0]}` : ""}`,
    description: metaDescription(profile.bio ? `${profile.bio} ${roles.join(" · ")}` : fallback),
    path: `/u/${profile.username}`,
    type: "profile",
    // An empty portfolio is a thin page; it can be indexed once it has work in it.
    noindex: projects.length === 0,
  });
}

export default async function CreatorPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const username = decodeURIComponent((await params).username);
  const [data, viewer, sp] = await Promise.all([getCreatorPortfolio(username), getCurrentUser(), searchParams]);
  if (!data) notFound();
  const { profile, projects } = data;
  const [entries, packs] = await Promise.all([getEntriesByCreator(profile.id), getPacksByCreator(profile.id)]);
  const isOwner = viewer?.id === profile.id;

  const used = PROJECT_CATEGORIES.filter((c) => projects.some((p) => p.category === c));
  const filter = typeof sp.category === "string" && (used as string[]).includes(sp.category) ? (sp.category as ProjectCategory) : null;
  const shown = filter ? projects.filter((p) => p.category === filter) : projects;

  const fromChallenges = entries.filter((e) => e.promotedProjectSlug).length;
  const panel = "rounded-xl border border-ax-border bg-ax-surface p-5";
  const showcase = showcaseCreator(profile.username);
  const isPro = await isProCreator(profile.id);
  // AUXDROP Studio: public marker for the profile, Shortlist button for a Studio viewer.
  const studioIds = await getStudioMemberIds(viewer && viewer.id !== profile.id ? [profile.id, viewer.id] : [profile.id]);
  const viewerIsStudio = !!viewer && viewer.id !== profile.id && studioIds.has(viewer.id);
  let shortlisted = false;
  if (viewerIsStudio) {
    const ctx = await studioBackendForCurrentUser();
    shortlisted = ctx.ok ? await ctx.backend.isShortlisted(profile.id).catch(() => false) : false;
  }
  const banner = profile.bannerUrl ?? showcase?.bannerUrl ?? null;

  return (
    <main className="mx-auto grid max-w-[1600px] gap-6 px-4 pb-32 pt-6 sm:px-6 xl:grid-cols-[minmax(0,1fr)_300px]" data-testid="creator-profile">
      <JsonLd data={creatorJsonLd(profile, projects)} />
      <div className="flex min-w-0 flex-col">
      <header className="overflow-hidden rounded-2xl border border-ax-border bg-ax-surface">
        {banner ? (
          <div className="relative h-36 sm:h-52" data-testid="profile-banner">
            <Image src={banner} alt="" fill sizes="100vw" priority className="object-cover" unoptimized={skipOptimizer(banner)} />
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
              <Avatar url={profile.avatarUrl} name={profile.displayName} size={128} username={profile.username} className="border-4 border-ax-surface" />
              <div className="min-w-0 pb-1 pt-12 sm:pt-14">
                <h1 className="font-display flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
                  {profile.displayName}
                  {showcase?.verified && <VerifiedBadge className="h-5 w-5" />}
                  {isPro && (
                    <span className="rounded-full border border-ax-electric/60 bg-ax-electric/15 px-2 py-0.5 text-xs font-semibold text-ax-white" data-testid="pro-badge">
                      PRO
                    </span>
                  )}
                  {studioIds.has(profile.id) && <StudioMarker />}
                </h1>
                <p className="text-sm text-ax-silver">@{profile.username}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <CopyLinkButton path={`/u/${profile.username}`} label="Share profile" />
              {!isOwner && showcase && <FollowButton />}
              {viewerIsStudio && <ShortlistButton username={profile.username} initial={shortlisted} />}
              {!isOwner && profile.openToWork && (
                <>
                  <HireButton username={profile.username} displayName={profile.displayName} signedIn={!!viewer} className="!rounded-full !px-3.5 !py-1.5" />
                  <ContactButton username={profile.username} displayName={profile.displayName} signedIn={!!viewer} className="!px-3.5" />
                </>
              )}
              {!isOwner && (
                <ReportButton targetType="profile" targetId={profile.id} targetLabel={`${profile.displayName} (@${profile.username})`} />
              )}
              {isOwner && (
                <>
                  <Link href="/account/profile" data-testid="edit-profile" className="rounded-full border border-ax-border px-3.5 py-1.5 text-sm font-semibold hover:border-ax-silver">
                    Edit profile
                  </Link>
                  <Link href="/packs/new" data-testid="profile-new-pack" className="rounded-full border border-ax-border px-3.5 py-1.5 text-sm font-semibold hover:border-ax-silver">
                    List a pack
                  </Link>
                  <Link href="/publish" className="rounded-full bg-ax-signal px-3.5 py-1.5 text-sm font-semibold hover:bg-ax-signal/90">
                    Publish
                  </Link>
                </>
              )}
            </div>
          </div>

          {showcase && (
            <ul className="flex flex-wrap gap-1.5" aria-label="Badges" data-testid="profile-badges">
              {showcase.badges.map((b) => (
                <li key={b.label}>
                  <BadgePill badge={b} />
                </li>
              ))}
            </ul>
          )}
          {profile.roles.length > 0 && !showcase && (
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

          {(profile.openToWork || profile.hourlyRateUsd) && (
            <div className="flex flex-wrap items-center gap-2">
              {profile.openToWork && <OpenToWorkBadge />}
              {profile.hourlyRateUsd ? (
                <span className="rounded-full border border-ax-border px-2.5 py-0.5 text-xs text-ax-silver" data-testid="profile-rate">
                  <span className="tabular font-semibold text-ax-white">${profile.hourlyRateUsd}</span>/hr
                </span>
              ) : null}
            </div>
          )}

          <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-ax-silver">
            {profile.location && <span data-testid="profile-location">⌖ {profile.location}</span>}
            {showcase && <span>▦ Member since {showcase.memberSince}</span>}
          </p>
          <p className="flex flex-wrap gap-x-2 gap-y-1 text-sm text-ax-silver">
            <span>
              <span className="tabular font-semibold text-ax-white">{projects.length}</span> {projects.length === 1 ? "Project" : "Projects"}
            </span>
            <span>
              • <span className="tabular font-semibold text-ax-white">{showcase ? showcase.challengeEntries : entries.length}</span> Challenges
            </span>
            {showcase && (
              <>
                <span>
                  • <span className="tabular font-semibold text-ax-white">{compactNumber(showcase.followers)}</span> Followers
                </span>
                <span>
                  • <span className="tabular font-semibold text-ax-white">{compactNumber(showcase.likes)}</span> Likes
                </span>
              </>
            )}
          </p>

          {profile.bio && <p className="max-w-3xl text-sm leading-relaxed text-ax-white/85" data-testid="profile-bio">{profile.bio}</p>}
          {profile.externalLinks.length > 0 && (
            <ul id="links" className="flex scroll-mt-24 flex-wrap gap-x-4 gap-y-1">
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
            Portfolio <span className="tabular text-ax-muted">({projects.length})</span>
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
      {packs.length > 0 && (
        <section aria-labelledby="packs-h" className="mt-10 flex flex-col gap-4" data-testid="profile-packs">
          <h2 id="packs-h" className="font-display text-lg font-semibold">
            Packs <span className="tabular text-ax-muted">({packs.length})</span>
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(250px,1fr))]">
            {packs.map((p) => <PackCard key={p.id} pack={p} />)}
          </div>
        </section>
      )}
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
        {showcase && (
          <section aria-labelledby="stats-h" className={panel} data-testid="profile-stats">
            <h2 id="stats-h" className="font-display text-base font-semibold">Stats &amp; Badges</h2>
            <div className="mt-4 flex flex-col gap-4 text-sm">
              {[
                { label: "Progress", value: `${projects.length}/25`, pct: Math.min(100, (projects.length / 25) * 100), bar: "bg-ax-signal" },
                { label: "Project Badges", value: "🏆".repeat(Math.min(3, showcase.challengeWins)), pct: Math.min(100, showcase.challengeWins * 25), bar: "bg-[#F59E0B]" },
                { label: "Win Rate", value: `${showcase.winRate}%`, pct: showcase.winRate, bar: "bg-ax-electric" },
              ].map((row) => (
                <div key={row.label}>
                  <p className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-ax-white/90">
                      <TrophyIcon className="text-ax-silver" /> {row.label}
                    </span>
                    <span className="tabular text-ax-silver">{row.value}</span>
                  </p>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ax-border">
                    <div className={`h-full rounded-full ${row.bar}`} style={{ width: `${row.pct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
        {showcase && showcase.services.length > 0 && (
          <section aria-labelledby="services-h" className={panel}>
            <h2 id="services-h" className="font-display text-base font-semibold">Services &amp; Licensing</h2>
            <ul className="mt-3 flex flex-col gap-2 text-sm text-ax-white/90">
              {showcase.services.map((sv) => (
                <li key={sv} className="flex items-center gap-2">
                  <span className="text-ax-silver">▣</span> {sv}
                </li>
              ))}
            </ul>
            {!isOwner && profile.openToWork && (
              <ContactButton username={profile.username} displayName={profile.displayName} signedIn={!!viewer} label="Inquire for custom work" className="mt-4 w-full" />
            )}
          </section>
        )}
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
            <h2 id="recent-ch-h" className="font-display text-base font-semibold">Recent Challenges</h2>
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
