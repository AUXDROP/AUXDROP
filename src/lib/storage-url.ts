import { localObjectUrl } from "./local/store";

/**
 * Public URL for a stored file.
 * - Paths starting with "/" (seed content) or absolute URLs are returned as-is.
 * - With Supabase configured: the bucket's public CDN URL.
 * - Otherwise (local demo backend): the same-origin /api/local-media route.
 */
export function publicStorageUrl(bucket: string, path: string): string {
  if (path.startsWith("/") || /^https?:\/\//.test(path)) return path;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return localObjectUrl(bucket, path);
  return `${base}/storage/v1/object/public/${bucket}/${path.split("/").map(encodeURIComponent).join("/")}`;
}
