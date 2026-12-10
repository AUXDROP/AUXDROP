import { OG_SIZE, renderOgCard } from "@/lib/seo/og-image";

export const alt = "AUXDROP: game audio portfolios for sound designers and composers";
export const size = OG_SIZE;
export const contentType = "image/png";

export default function Image() {
  return renderOgCard({
    eyebrow: "Create · Showcase · Discover · Connect",
    title: "A home for game audio.",
    subtitle: "Portfolios for sound designers, composers, and audio implementers",
    meta: ["SFX", "UI Audio", "Game Music"],
  });
}
