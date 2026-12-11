import { getPackBySlug } from "@/lib/packs/queries";
import { packFormatFacts } from "@/lib/packs/filters";
import { CATEGORY_LABELS } from "@/lib/types";
import { loadCoverDataUri, OG_SIZE, renderOgCard } from "@/lib/seo/og-image";

export const alt = "Sound pack on AUXDROP";
export const size = OG_SIZE;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const pack = await getPackBySlug((await params).slug);
  if (!pack) return renderOgCard({ eyebrow: "AUXDROP", title: "Pack not found" });
  return renderOgCard({
    eyebrow: `${CATEGORY_LABELS[pack.category]} pack`,
    title: pack.title,
    subtitle: `by ${pack.creator.displayName} · ${pack.itemCount} ${pack.itemCount === 1 ? "preview" : "previews"}`,
    meta: packFormatFacts(pack).slice(0, 4),
    image: await loadCoverDataUri(pack.coverImageUrl),
  });
}
