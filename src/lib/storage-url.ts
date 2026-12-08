import { seedCoverPath } from "./seed/data";
import { localObjectUrl } from "./local/store";
import { supabaseUrlFrom } from "./env";

/**
 * Public URL for a stored file.
 * - Paths starting with "/" (seed content) or absolute URLs are returned as-is.
 * - With Supabase configured: the bucket's public CDN URL.
 * - Otherwise (local demo backend): the same-origin /api/local-media route.
 */
export function publicStorageUrl(bucket: string, path: string): string {
  // Sample data rows may predate the artwork swap (.svg -> .jpg); always serve the current seed file.
  const seedArt = /^\/seed\/art\/([a-z0-9-]+)\.(?:svg|jpg)$/.exec(path);
  if (seedArt) return seedCoverPath(seedArt[1]!);
  if (path.startsWith("/") || /^https?:\/\//.test(path)) return path;
  const base = supabaseUrlFrom();
  if (!base) return localObjectUrl(bucket, path);
  return `${base}/storage/v1/object/public/${bucket}/${path.split("/").map(encodeURIComponent).join("/")}`;
}
