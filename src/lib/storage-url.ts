import { seedCoverPath } from "./seed/data";
import { localObjectUrl } from "./local/store";
import { supabaseUrlFrom } from "./env";
import { r2Key, storageEnv } from "./storage/config";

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

/**
 * Public URLs of a worker-made preview (audio_media.preview_*). Null when
 * there is none, or when it is on R2 and R2_PUBLIC_URL isn't set (the player
 * then streams the original file).
 */
export function previewStreamUrls(
  storage: string | null | undefined,
  mp3Path: string | null | undefined,
  opusPath: string | null | undefined,
): { mp3: string; opus: string | null } | null {
  if (!mp3Path) return null;
  if (storage === "r2") {
    const base = storageEnv().r2PublicUrl;
    if (!base) return null;
    const url = (p: string) => `${base}/${r2Key("project-audio", p).split("/").map(encodeURIComponent).join("/")}`;
    return { mp3: url(mp3Path), opus: opusPath ? url(opusPath) : null };
  }
  return { mp3: publicStorageUrl("project-audio", mp3Path), opus: opusPath ? publicStorageUrl("project-audio", opusPath) : null };
}
