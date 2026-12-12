import Image from "next/image";
import Link from "next/link";
import { CopyLinkButton } from "@/components/profile/CopyLinkButton";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { metaDescription, pageMetadata } from "@/lib/seo/metadata";
import { breadcrumbJsonLd, isMusicCategory, projectJsonLd } from "@/lib/seo/structured-data";
import { JsonLd } from "@/components/seo/JsonLd";
import { getCreatorPortfolio, getProjectBySlug } from "@/lib/projects/queries";
import { CATEGORY_LABELS, ROLE_LABELS } from "@/lib/types";
import { AiBadge } from "@/components/projects/AiBadge";
import { ProjectCard, skipOptimizer, toPlayableTrack } from "@/components/projects/ProjectCard";
import { ProjectPlayer } from "@/components/projects/ProjectPlayer";
import { StemMixer } from "@/components/projects/StemMixer";
import { PreviewLab } from "@/components/projects/PreviewLab";
import { orderedSources } from "@/lib/projects/explore";
import type { ProjectCategory } from "@/lib/types";
import { ReportButton } from "@/components/moderation/ReportButton";
import { Avatar } from "@/components/profile/Avatar";
import { formatDuration } from "@/lib/validation/audio";
import { cardSpecChips, hasGameCredit, specRows } from "@/lib/projects/specs";
import { compactNumber, showcaseCreator, showcaseProjectStats } from "@/lib/seed/showcase";
import { StatRow, VerifiedBadge } from "@/components/showcase/Showcase";
import { FollowButton } from "@/components/showcase/FollowButton";
import { LikeButton } from "@/components/showcase/LikeButton";
import { ContactButton } from "@/components/inquiries/ContactButton";
import { getCurrentUser } from "@/lib/auth/session";
import { getPacksWithProject } from "@/lib/packs/queries";
import { PackCard } from "@/components/packs/PackCard";

const BED_LIKE: ProjectCategory[] = ["ambience", "game_music", "adaptive_music"];

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const project = await getProjectBySlug((await params).slug);
  if (!project) return { title: "Project not found", robots: { index: false } };
  const category = CATEGORY_LABELS[project.category];
  const facts = [category, project.gameAudio.gameTitle, ...project.genres.slice(0, 3), project.bpm ? `${project.bpm} BPM` : null, project.daw]
    .filter(Boolean)
    .join(" · ");
  return pageMetadata({
    title: `${project.title} by ${project.creator.displayName}`,
    description: metaDescription(
      project.description
        ? `${project.description} ${facts}.`
        : `Listen to ${project.title}, a ${category} project by ${project.creator.displayName} (@${project.creator.username}) on AUXDROP. ${facts}.`,
    ),
    path: `/projects/${project.slug}`,
    type: isMusicCategory(project.category) ? "music.song" : "website",
  });
}

export default async function ProjectPage({ params }: { params: Params }) {
  const project = await getProjectBySlug((await params).slug);
  if (!project) notFound();
  const [portfolio, viewer, inPacks] = await Promise.all([
    getCreatorPortfolio(project.creator.username),
    getCurrentUser(),
    getPacksWithProject(project.id),
  ]);
  const more = (portfolio?.projects ?? []).filter((p) => p.id !== project.id).slice(0, 4);
  const creator = portfolio?.profile;
  const track = toPlayableTrack(project, {
    peaks: true,
    hire: creator?.openToWork
      ? {
          username: project.creator.username,
          displayName: project.creator.displayName,
          signedIn: !!viewer,
          isSelf: viewer?.id === project.creator.id,
          hourlyRateUsd: creator.hourlyRateUsd ?? null,
          projectTitle: project.title,
          projectSlug: project.slug,
        }
      : undefined,
  });
  // The creator's own ambience projects can sit under this preview as a background bed.
  const labBeds = (portfolio?.projects ?? [])
    .filter((p) => p.id !== project.id && p.category === "ambience" && p.audio[0])
    .slice(0, 4)
    .map((p) => ({ id: p.id, label: `${p.title} (by ${p.creator.displayName})`, url: orderedSources(p.audio)[0]!.url }));
  const projectCount = portfolio?.projects.length ?? 0;
  const primary = track.sources[0];
  const stats = showcaseProjectStats(project.id);
  const showcase = showcaseCreator(project.creator.username);
  const panel = "rounded-xl border border-ax-border bg-ax-surface p-5";
  const g = project.gameAudio;
  const specs = specRows(g);

  return (
    <main className="mx-auto max-w-[1400px] px-4 pb-32 pt-5 sm:px-6" data-testid="project-detail">
      <JsonLd
        data={[
          projectJsonLd(project),
          breadcrumbJsonLd([
            { name: "Projects", path: "/projects" },
            { name: CATEGORY_LABELS[project.category], path: `/projects?category=${project.category}` },
            { name: project.title, path: `/projects/${project.slug}` },
          ]),
        ]}
      />
      <nav aria-label="Breadcrumb" className="mb-4 text-sm text-ax-muted">
        <Link href="/projects" className="hover:text-ax-white">Projects</Link> <span aria-hidden>/</span>{" "}
        <Link href={`/projects?category=${project.category}`} className="hover:text-ax-white">{CATEGORY_LABELS[project.category]}</Link>{" "}
        <span aria-hidden>/</span> <span className="text-ax-white">{project.title}</span>
      </nav>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-5">
          <div className="relative aspect-[16/9] w-full overflow-hidden rounded-xl sm:aspect-[2/1] border border-ax-border bg-ax-dark">
            <Image
              src={project.coverImageUrl}
              alt={`Artwork for ${project.title}`}
              fill
              priority
              sizes="(min-width: 1024px) 900px, 100vw"
              className="object-cover"
              unoptimized={skipOptimizer(project.coverImageUrl)}
            />
            <div className="absolute inset-x-3 bottom-3 rounded-lg border border-white/10 bg-ax-black/60 px-4 py-3 backdrop-blur-md sm:inset-x-4 sm:bottom-4">
              <h1 className="font-display text-2xl font-bold leading-tight tracking-tight sm:text-3xl">{project.title}</h1>
              <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-ax-white/80 sm:text-sm">
                <span>{CATEGORY_LABELS[project.category]}</span>
                {primary && <span className="tabular">· {formatDuration(primary.durationSeconds)}</span>}
                {project.bpm !== null && (
                  <span>
                    · <span className="tabular" data-testid="project-bpm">{project.bpm} BPM</span>
                  </span>
                )}
              </p>
            </div>
          </div>

          <ProjectPlayer track={track} />

          {primary && (
            <PreviewLab
              projectId={project.id}
              statsProjectId={project.id}
              source={primary}
              defaultLoop={g.loopable ?? BED_LIKE.includes(project.category)}
              beds={labBeds}
            />
          )}

          {project.stems.length >= 2 && (
            <StemMixer
              ownerId={project.id}
              statsProjectId={project.id}
              title={project.title}
              stems={project.stems}
              defaultLoop={g.loopable ?? true}
              specs={cardSpecChips(g, 3)}
            />
          )}

          <div className="flex flex-wrap items-center gap-2">
            {stats && (
              <>
                <LikeButton count={stats.likes} />
                <StatRow stats={stats} className="mr-auto px-2 text-sm" />
              </>
            )}
            <CopyLinkButton path={`/projects/${project.slug}`} label="Share project" />
            <ReportButton targetType="project" targetId={project.id} targetLabel={project.title} />
          </div>

          {(project.description || project.productionNotes) && (
            <section aria-label="About this project" className="flex flex-col gap-5 rounded-xl border border-ax-border bg-ax-dark p-5">
              {project.description && (
                <div>
                  <h2 id="about-h" className="font-display mb-1.5 text-lg font-semibold">Overview</h2>
                  <p className="whitespace-pre-line text-sm leading-relaxed text-ax-silver" data-testid="project-description">{project.description}</p>
                </div>
              )}
              {project.productionNotes && (
                <div>
                  <h2 id="notes-h" className="font-display mb-1.5 text-lg font-semibold">Production &amp; implementation notes</h2>
                  <p className="whitespace-pre-line text-sm leading-relaxed text-ax-silver" data-testid="project-notes">{project.productionNotes}</p>
                </div>
              )}
            </section>
          )}
        </div>

        <aside aria-label="Project details" className="flex flex-col gap-4">
          <section aria-label="Creator" className={panel}>
            <div className="flex items-center gap-3">
              <Avatar url={creator?.avatarUrl ?? null} name={project.creator.displayName} size={64} username={project.creator.username} />
              <div className="min-w-0">
                <p className="font-display truncate text-lg font-semibold">
                  <Link href={`/u/${project.creator.username}`} className="hover:underline" data-testid="creator-link">
                    {project.creator.displayName}
                  </Link>
                  {showcase?.verified && <VerifiedBadge className="ml-1.5 h-4 w-4" />}
                </p>
                <p className="truncate text-xs text-ax-silver">
                  {project.creator.roles.map((r) => ROLE_LABELS[r]).slice(0, 2).join(" · ")}
                  {creator?.location && <> · {creator.location}</>}
                </p>
                <p className="text-xs text-ax-muted">
                  <span className="tabular text-ax-white">{projectCount}</span> {projectCount === 1 ? "project" : "projects"}
                  {showcase && (
                    <>
                      {" "}• <span className="tabular text-ax-white">{compactNumber(showcase.followers)}</span> followers
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {showcase ? (
                <FollowButton />
              ) : (
                <Link
                  href={`/u/${project.creator.username}`}
                  className="rounded-lg bg-ax-signal px-4 py-2 text-center text-sm font-semibold hover:bg-ax-signal/90"
                >
                  View portfolio
                </Link>
              )}
              {creator?.openToWork && viewer?.id !== project.creator.id ? (
                <ContactButton username={project.creator.username} displayName={project.creator.displayName} signedIn={!!viewer} />
              ) : showcase ? (
                <Link
                  href={`/u/${project.creator.username}`}
                  className="rounded-lg border border-ax-border px-4 py-2 text-center text-sm font-semibold hover:border-ax-silver"
                >
                  Portfolio
                </Link>
              ) : null}
            </div>
          </section>

          {project.credits.length > 0 && (
            <section aria-labelledby="credits-h" className={panel}>
              <h2 id="credits-h" className="font-display mb-2 text-base font-semibold">Credits</h2>
              <ul className="flex flex-col gap-1.5" data-testid="credits">
                {project.credits.map((c, i) => (
                  <li key={i} className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-ax-silver">{c.roleLabel}</span>
                    {c.creditedUsername ? (
                      <Link href={`/u/${c.creditedUsername}`} className="font-semibold hover:underline">{c.creditedName}</Link>
                    ) : (
                      <span className="font-semibold">{c.creditedName}</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {hasGameCredit(g) && (
            <section aria-labelledby="game-h" className={panel} data-testid="game-credit">
              <h2 id="game-h" className="font-display mb-2 text-base font-semibold">Game credit</h2>
              <dl className="flex flex-col gap-1.5 text-sm">
                {g.gameTitle && (
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-ax-silver">Game</dt>
                    <dd className="text-right font-semibold">{g.gameTitle}</dd>
                  </div>
                )}
                {g.studioName && (
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-ax-silver">Studio</dt>
                    <dd className="text-right font-semibold">{g.studioName}</dd>
                  </div>
                )}
              </dl>
              {g.gameUrl && (
                <a href={g.gameUrl} target="_blank" rel="noopener noreferrer nofollow ugc"
                  className="mt-3 inline-block rounded-full border border-ax-border px-3 py-1.5 text-sm font-semibold hover:border-ax-silver">
                  View the game ↗
                </a>
              )}
            </section>
          )}

          {specs.length > 0 && (
            <section aria-labelledby="specs-h" className={panel} data-testid="tech-specs">
              <h2 id="specs-h" className="font-display mb-2 text-base font-semibold">Technical specs</h2>
              <dl className="flex flex-col gap-1.5 text-sm">
                {specs.map((r) => (
                  <div key={r.label} className="flex items-baseline justify-between gap-3">
                    <dt className="text-ax-silver">{r.label}</dt>
                    <dd className="tabular font-semibold">{r.value}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-2 text-xs text-ax-muted">As described by the creator.</p>
            </section>
          )}

          {(project.daw || g.toolsUsed.length > 0) && (
            <section aria-labelledby="gear-h" className={panel}>
              <h2 id="gear-h" className="font-display mb-2 text-base font-semibold">Tools</h2>
              {project.daw && (
                <p className="text-sm text-ax-silver">
                  DAW: <span className="font-semibold text-ax-white" data-testid="project-daw">{project.daw}</span>
                </p>
              )}
              {g.toolsUsed.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Tools used" data-testid="project-tools">
                  {g.toolsUsed.map((t) => (
                    <li key={t} className="rounded-full border border-ax-border px-2.5 py-0.5 text-xs text-ax-silver">{t}</li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <section aria-label="AI disclosure" className={`${panel} flex items-center justify-between gap-3`}>
            <p className="text-sm text-ax-silver">AI disclosure</p>
            <AiBadge value={project.aiDisclosure} />
          </section>

          {project.externalLinks.length > 0 && (
            <section aria-labelledby="links-h" className={panel}>
              <h2 id="links-h" className="font-display mb-2 text-base font-semibold">Links</h2>
              <ul className="flex flex-wrap gap-2">
                {project.externalLinks.map((l) => (
                  <li key={l.url}>
                    <a href={l.url} target="_blank" rel="noopener noreferrer nofollow ugc"
                      className="inline-block rounded-full border border-ax-border px-3 py-1.5 text-sm font-semibold hover:border-ax-silver">
                      {l.label} ↗
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {project.genres.length > 0 && (
            <section aria-labelledby="tags-h" className={panel}>
              <h2 id="tags-h" className="font-display mb-2 text-base font-semibold">Tags</h2>
              <ul className="flex flex-wrap gap-1.5" aria-label="Tags">
                {project.genres.map((g) => (
                  <li key={g}>
                    <Link href={`/search?${new URLSearchParams({ q: g })}`} className="block rounded-full border border-ax-border px-2.5 py-0.5 text-xs text-ax-silver hover:border-ax-silver hover:text-ax-white">
                      {g}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>

      {inPacks.length > 0 && (
        <section aria-labelledby="packs-h" className="mt-12" data-testid="project-in-packs">
          <h2 id="packs-h" className="font-display mb-4 text-lg font-semibold">In {inPacks.length === 1 ? "this pack" : "these packs"}</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(250px,1fr))]">
            {inPacks.map((p) => <PackCard key={p.id} pack={p} />)}
          </div>
        </section>
      )}

      {more.length > 0 && (
        <section aria-labelledby="more-h" className="mt-12">
          <h2 id="more-h" className="font-display mb-4 text-lg font-semibold">More from {project.creator.displayName}</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(250px,1fr))]">
            {more.map((p) => <ProjectCard key={p.id} project={p} />)}
          </div>
        </section>
      )}
    </main>
  );
}
