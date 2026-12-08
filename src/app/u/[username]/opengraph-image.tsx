import { getCreatorPortfolio } from "@/lib/projects/queries";
import { ROLE_LABELS } from "@/lib/types";
import { loadCoverDataUri, OG_SIZE, renderOgCard } from "@/lib/seo/og-image";

export const alt = "Creator portfolio on AUXDROP";
export const size = OG_SIZE;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ username: string }> }) {
  const data = await getCreatorPortfolio(decodeURIComponent((await params).username));
  if (!data) return renderOgCard({ eyebrow: "AUXDROP", title: "Creator not found" });
  const { profile, projects } = data;
  const avatar = await loadCoverDataUri(profile.avatarUrl);
  const image = avatar ?? (await loadCoverDataUri(projects[0]?.coverImageUrl));
  return renderOgCard({
    eyebrow: profile.roles.length ? profile.roles.slice(0, 2).map((r) => ROLE_LABELS[r]).join(" · ") : "Creator portfolio",
    title: profile.displayName,
    subtitle: `@${profile.username}${profile.location ? ` · ${profile.location}` : ""}`,
    meta: [`${projects.length} ${projects.length === 1 ? "project" : "projects"}`],
    image,
    roundImage: Boolean(avatar),
  });
}
