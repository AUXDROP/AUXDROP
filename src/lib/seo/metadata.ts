import type { Metadata } from "next";
import { getSiteUrl } from "../env";

export const SITE_NAME = "AUXDROP";
export const SITE_TITLE = "AUXDROP · Game audio portfolios for sound designers and composers";
export const SITE_DESCRIPTION =
  "AUXDROP is a portfolio-first home for game audio: sound designers, game composers, foley artists, and audio implementers. Publish SFX, UI sounds, ambience, and game music with credits and technical specs, list your sound packs, and get hired by indie studios.";
export const SITE_KEYWORDS = [
  "game audio portfolio",
  "sound designer portfolio",
  "game composer",
  "game sound effects",
  "UI sounds",
  "ambience",
  "foley",
  "adaptive music",
  "audio implementation",
  "indie game audio",
  "game audio packs",
  "sound packs for games",
  "hire a game sound designer",
  "stems",
];

/** Absolute URL on the canonical site origin. */
export function absoluteUrl(path = "/", env: NodeJS.ProcessEnv = process.env): string {
  return new URL(path, `${getSiteUrl(env)}/`).toString();
}

/**
 * Search engines should index only the production deployment. Vercel Preview
 * and Development deployments set VERCEL_ENV to something else; self-hosted or
 * local runs (no VERCEL_ENV) are treated as indexable.
 */
export function isIndexableDeployment(env: NodeJS.ProcessEnv = process.env): boolean {
  return !env.VERCEL_ENV || env.VERCEL_ENV === "production";
}

/** One-line meta description: collapsed whitespace, cut on a word boundary. */
export function metaDescription(text: string | null | undefined, max = 160): string | undefined {
  const flat = (text ?? "").replace(/\s+/g, " ").trim();
  if (!flat) return undefined;
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, "")}…`;
}

export interface PageSeo {
  /** Page title without the " · AUXDROP" suffix (the root layout adds it). */
  title: string;
  description?: string;
  /** Canonical path, e.g. "/projects/night-drive". Query strings are dropped on purpose. */
  path: string;
  type?: "website" | "profile" | "music.song" | "article";
  noindex?: boolean;
}

/**
 * Title, description, canonical link, Open Graph, and Twitter card for a page.
 * Social images come from the nearest opengraph-image file (root default, or
 * the generated card for project, creator, and challenge pages).
 */
export function pageMetadata({ title, description, path, type = "website", noindex }: PageSeo): Metadata {
  const fullTitle = `${title} · ${SITE_NAME}`;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      title: fullTitle,
      description,
      url: path,
      siteName: SITE_NAME,
      locale: "en_US",
      type: type === "music.song" ? "music.song" : type === "profile" ? "profile" : type === "article" ? "article" : "website",
    },
    twitter: { card: "summary_large_image", title: fullTitle, description },
    ...(noindex ? { robots: { index: false, follow: true } } : {}),
  };
}
