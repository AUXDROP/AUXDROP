import type { MetadataRoute } from "next";
import { absoluteUrl, isIndexableDeployment } from "./metadata";

/** Private or per-user areas: kept out of crawlers (pages also send noindex). */
export const DISALLOWED_PATHS = ["/admin", "/account", "/api/", "/auth", "/publish", "/search", "/packs/new", "/packs/*/edit"];

export function buildRobots(env: NodeJS.ProcessEnv = process.env): MetadataRoute.Robots {
  if (!isIndexableDeployment(env)) {
    // Vercel Preview/Development deployments: keep them out of search results.
    return { rules: [{ userAgent: "*", disallow: "/" }] };
  }
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: DISALLOWED_PATHS }],
    sitemap: absoluteUrl("/sitemap.xml", env),
  };
}
