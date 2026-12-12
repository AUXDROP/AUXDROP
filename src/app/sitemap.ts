import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/seo/metadata";
import { getSitemapData } from "@/lib/seo/sitemap-data";

// Rebuilt at most hourly; new projects show up without a redeploy.
export const revalidate = 3600;

const STATIC_PAGES: { path: string; priority: number; changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"] }[] = [
  { path: "/", priority: 1, changeFrequency: "daily" },
  { path: "/projects", priority: 0.9, changeFrequency: "daily" },
  { path: "/packs", priority: 0.9, changeFrequency: "daily" },
  { path: "/studios", priority: 0.8, changeFrequency: "weekly" },
  { path: "/tools/engine-packager", priority: 0.8, changeFrequency: "monthly" },
  { path: "/challenges", priority: 0.9, changeFrequency: "daily" },
  { path: "/creators", priority: 0.8, changeFrequency: "daily" },
  { path: "/about", priority: 0.5, changeFrequency: "monthly" },
  { path: "/help", priority: 0.4, changeFrequency: "monthly" },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const data = await getSitemapData();
  const date = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? undefined : d;
  };
  return [
    ...STATIC_PAGES.map((p) => ({ url: absoluteUrl(p.path), changeFrequency: p.changeFrequency, priority: p.priority })),
    ...data.projects.map((p) => ({
      url: absoluteUrl(`/projects/${encodeURIComponent(p.slug)}`),
      lastModified: date(p.updatedAt),
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    ...data.creators.map((c) => ({
      url: absoluteUrl(`/u/${encodeURIComponent(c.username)}`),
      lastModified: date(c.updatedAt),
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
    ...data.packs.map((p) => ({
      url: absoluteUrl(`/packs/${encodeURIComponent(p.slug)}`),
      lastModified: date(p.updatedAt),
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    ...data.challenges.map((c) => ({
      url: absoluteUrl(`/challenges/${encodeURIComponent(c.slug)}`),
      lastModified: date(c.updatedAt),
      changeFrequency: "daily" as const,
      priority: 0.7,
    })),
  ];
}
