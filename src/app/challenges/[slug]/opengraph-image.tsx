import { getChallengeBySlug } from "@/lib/challenges/queries";
import { CATEGORY_LABELS } from "@/lib/types";
import { loadCoverDataUri, OG_SIZE, renderOgCard } from "@/lib/seo/og-image";

export const alt = "Game audio brief on AUXDROP";
export const size = OG_SIZE;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const data = await getChallengeBySlug((await params).slug);
  if (!data) return renderOgCard({ eyebrow: "AUXDROP", title: "Challenge not found" });
  const { challenge } = data;
  const closes = new Date(challenge.endsAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return renderOgCard({
    eyebrow: `Game audio brief · ${CATEGORY_LABELS[challenge.category]}`,
    title: challenge.title,
    subtitle: challenge.prompt,
    meta: [`Closes ${closes}`, "Portfolio piece"],
    image: await loadCoverDataUri(challenge.coverImageUrl),
  });
}
