import { OG_SIZE, renderOgCard } from "@/lib/seo/og-image";

export const alt = "AUXDROP: music portfolios, discovery, and free beat challenges";
export const size = OG_SIZE;
export const contentType = "image/png";

export default function Image() {
  return renderOgCard({
    eyebrow: "Create · Showcase · Discover · Connect",
    title: "A home for music creators.",
    subtitle: "Portfolios, discovery, and free beat challenges",
    meta: ["Producers", "Engineers", "Composers"],
  });
}
