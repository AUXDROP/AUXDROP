import { getProjectBySlug } from "@/lib/projects/queries";
import { CATEGORY_LABELS } from "@/lib/types";
import { loadCoverDataUri, OG_SIZE, renderOgCard } from "@/lib/seo/og-image";

export const alt = "Project on AUXDROP";
export const size = OG_SIZE;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const project = await getProjectBySlug((await params).slug);
  if (!project) return renderOgCard({ eyebrow: "AUXDROP", title: "Project not found" });
  return renderOgCard({
    eyebrow: CATEGORY_LABELS[project.category],
    title: project.title,
    subtitle: `by ${project.creator.displayName}`,
    meta: [...project.genres.slice(0, 2), ...(project.bpm ? [`${project.bpm} BPM`] : [])],
    image: await loadCoverDataUri(project.coverImageUrl),
  });
}
