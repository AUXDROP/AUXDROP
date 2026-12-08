import Image from "next/image";
import Link from "next/link";
import { CopyLinkButton } from "@/components/profile/CopyLinkButton";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getCreatorPortfolio, getProjectBySlug } from "@/lib/projects/queries";
import { CATEGORY_LABELS, ROLE_LABELS } from "@/lib/types";
import { AiBadge } from "@/components/projects/AiBadge";
import { ProjectCard, skipOptimizer, toPlayableTrack } from "@/components/projects/ProjectCard";
import { ProjectPlayer } from "@/components/projects/ProjectPlayer";
import { ReportButton } from "@/components/moderation/ReportButton";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const project = await getProjectBySlug((await params).slug);
  if (!project) return { title: "Project not found" };
  return {
    title: `${project.title} by ${project.creator.displayName}`,
    description: project.description || `${CATEGORY_LABELS[project.category]} project on AUXDROP`,
    openGraph: { images: project.coverImageUrl.endsWith(".svg") ? [] : [project.coverImageUrl] },
  };
}

export default async function ProjectPage({ params }: { params: Params }) {
  const project = await getProjectBySlug((await params).slug);
  if (!project) notFound();
  const portfolio = await getCreatorPortfolio(project.creator.username);
  const more = (portfolio?.projects ?? []).filter((p) => p.id !== project.id).slice(0, 4);
  const track = toPlayableTrack(project);

  return (
    <main className="mx-auto max-w-[1200px] px-4 pb-32 pt-6 sm:px-6" data-testid="project-detail">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_420px]">
        <div className="relative aspect-square w-full overflow-hidden rounded-lg border border-ax-border bg-ax-dark">
          <Image
            src={project.coverImageUrl}
            alt={`Artwork for ${project.title}`}
            fill
            priority
            sizes="(min-width: 1024px) 720px, 100vw"
            className="object-cover"
            unoptimized={skipOptimizer(project.coverImageUrl)}
          />
        </div>

        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-ax-muted">{CATEGORY_LABELS[project.category]}</p>
            <h1 className="font-display text-3xl font-bold leading-tight tracking-tight">{project.title}</h1>
            <p className="text-sm text-ax-silver">
              by{" "}
              <Link href={`/u/${project.creator.username}`} className="font-semibold text-ax-white hover:underline" data-testid="creator-link">
                {project.creator.displayName}
              </Link>
              {project.creator.roles[0] && <> · {ROLE_LABELS[project.creator.roles[0]]}</>}
            </p>
          </div>

          <ProjectPlayer track={track} />

          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-md border border-ax-border p-3">
              <dt className="text-xs text-ax-muted">AI disclosure</dt>
              <dd className="mt-1"><AiBadge value={project.aiDisclosure} /></dd>
            </div>
            {project.bpm !== null && (
              <div className="rounded-md border border-ax-border p-3">
                <dt className="text-xs text-ax-muted">Tempo</dt>
                <dd className="tabular mt-1 font-semibold" data-testid="project-bpm">{project.bpm} BPM</dd>
              </div>
            )}
            {project.daw && (
              <div className="col-span-2 rounded-md border border-ax-border p-3">
                <dt className="text-xs text-ax-muted">DAW</dt>
                <dd className="mt-1 font-semibold" data-testid="project-daw">{project.daw}</dd>
              </div>
            )}
          </dl>

          {project.genres.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label="Tags">
              {project.genres.map((g) => (
                <li key={g}>
                  <Link href={`/search?${new URLSearchParams({ q: g })}`} className="block rounded-full border border-ax-border px-2.5 py-0.5 text-xs text-ax-silver hover:border-ax-silver hover:text-ax-white">
                    {g}
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {project.externalLinks.length > 0 && (
            <section aria-labelledby="links-h">
              <h2 id="links-h" className="mb-2 text-xs font-semibold uppercase tracking-wider text-ax-muted">Listen elsewhere</h2>
              <ul className="flex flex-wrap gap-2">
                {project.externalLinks.map((l) => (
                  <li key={l.url}>
                    <a href={l.url} target="_blank" rel="noopener noreferrer nofollow ugc"
                      className="inline-block rounded-md border border-ax-border px-3 py-1.5 text-sm font-semibold hover:border-ax-silver">
                      {l.label} ↗
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <CopyLinkButton path={`/projects/${project.slug}`} label="Share project" />
            <ReportButton targetType="project" targetId={project.id} targetLabel={project.title} />
          </div>
        </div>
      </div>

      <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_420px]">
        <div className="flex flex-col gap-8">
          {project.description && (
            <section aria-labelledby="about-h">
              <h2 id="about-h" className="font-display mb-2 text-lg font-semibold">About</h2>
              <p className="whitespace-pre-line text-sm leading-relaxed text-ax-silver" data-testid="project-description">{project.description}</p>
            </section>
          )}
          {project.productionNotes && (
            <section aria-labelledby="notes-h">
              <h2 id="notes-h" className="font-display mb-2 text-lg font-semibold">Production notes</h2>
              <p className="whitespace-pre-line text-sm leading-relaxed text-ax-silver" data-testid="project-notes">{project.productionNotes}</p>
            </section>
          )}
        </div>
        {project.credits.length > 0 && (
          <section aria-labelledby="credits-h">
            <h2 id="credits-h" className="font-display mb-2 text-lg font-semibold">Credits</h2>
            <ul className="divide-y divide-ax-border rounded-lg border border-ax-border" data-testid="credits">
              {project.credits.map((c, i) => (
                <li key={i} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  {c.creditedUsername ? (
                    <Link href={`/u/${c.creditedUsername}`} className="font-semibold hover:underline">{c.creditedName}</Link>
                  ) : (
                    <span className="font-semibold">{c.creditedName}</span>
                  )}
                  <span className="text-ax-silver">{c.roleLabel}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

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
