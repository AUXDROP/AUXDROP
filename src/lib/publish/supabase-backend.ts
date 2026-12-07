import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "../supabase/admin";
import { limiter } from "../rate-limit";
import { publicStorageUrl } from "../storage-url";
import type { RangeReader } from "../validation/audio-metadata";
import { friendlyDbError, type PublishBackend } from "./service";

/**
 * Supabase PublishBackend.
 * - Row writes use the signed-in user's client, so RLS + triggers apply.
 * - Signed upload URLs, object stats, and cleanup use the secret-key client
 *   (direct client inserts into the buckets are disabled by the migration).
 */
export function createSupabasePublishBackend(userClient: SupabaseClient, userId: string): PublishBackend {
  const admin = createSupabaseAdminClient();

  const reader =
    (bucket: string, path: string): RangeReader =>
    async (start, end) => {
      if (end <= start) return new Uint8Array();
      const res = await fetch(publicStorageUrl(bucket, path), {
        headers: { Range: `bytes=${start}-${end - 1}` },
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`Storage read failed: ${res.status}`);
      const buf = new Uint8Array(await res.arrayBuffer());
      // Servers that ignore Range return the whole object.
      return res.status === 206 ? buf : buf.subarray(start, end);
    };

  return {
    userId,
    checkRateLimit: () => limiter("upload").check(`upload:${userId}`).allowed,
    async logUploads(entries) {
      const { error } = await userClient
        .from("upload_log")
        .insert(entries.map((e) => ({ user_id: userId, bucket: e.bucket, path: e.path })));
      if (error) {
        return {
          ok: false,
          error: /Rate limit/i.test(error.message)
            ? "You've hit the hourly upload limit. Try again later."
            : "Couldn't start the upload. Please try again.",
        };
      }
      return { ok: true };
    },
    async createUploadTargets(entries) {
      return Promise.all(
        entries.map(async (e) => {
          const { data, error } = await admin.storage.from(e.bucket).createSignedUploadUrl(e.path, { upsert: true });
          if (error || !data) throw new Error(`Could not create upload URL: ${error?.message}`);
          return { ...e, token: data.token };
        }),
      );
    },
    async stat(bucket, path) {
      const { data, error } = await admin.storage.from(bucket).info(path);
      if (error || !data) return null;
      const info = data as { size?: number; contentType?: string };
      return { size: Number(info.size ?? 0), contentType: info.contentType ?? null };
    },
    reader,
    async remove(bucket, paths) {
      if (paths.length) await admin.storage.from(bucket).remove(paths);
    },
    async slugTaken(slug) {
      const { count } = await admin.from("projects").select("id", { count: "exact", head: true }).eq("slug", slug);
      return (count ?? 0) > 0;
    },
    async insertProject(row) {
      const { data, error } = await userClient.rpc("publish_project", { p: row });
      if (error) {
        console.error("[publish] publish_project failed:", error.message);
        return { ok: false, error: friendlyDbError(error.message, error.code) };
      }
      return { ok: true, slug: (data as { slug: string }).slug };
    },
  };
}
