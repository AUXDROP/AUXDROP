import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { storageEnv } from "../storage/config";
import { activeObjectStore, createSupabaseStore, objectStore } from "../storage/objects";
import { limiter } from "../rate-limit";
import { friendlyPackFileError, PACK_FILES_BUCKET, type PackFileBackend } from "./service";
import { rowToPackFile, PACK_FILE_COLUMNS, type PackFileRow } from "./rows";

/**
 * Supabase PackFileBackend. Rows are written as the user (RLS +
 * check_pack_file()); signed upload URLs, stats, reads, and cleanup go
 * through the object store (Supabase Storage with the secret key, or R2 when
 * STORAGE_BACKEND=r2).
 */
export function createSupabasePackFileBackend(client: SupabaseClient, userId: string): PackFileBackend {
  // Where new files go (STORAGE_BACKEND); rows record it, so older files stay readable.
  const env = storageEnv();
  const store = activeObjectStore(env);
  const allStores = () => [createSupabaseStore(), ...(env.r2 ? [objectStore("r2", env)] : [])];

  return {
    userId,
    checkRateLimit: () => limiter("packFiles").check(`packFiles:${userId}`).allowed,
    async ownPack(packId) {
      const { data } = await client.from("packs").select("id, slug").eq("id", packId).eq("creator_id", userId).maybeSingle();
      return data ? { id: data.id as string, slug: data.slug as string } : null;
    },
    async isPro() {
      const { data } = await client.rpc("is_pro", { p_user_id: userId });
      return data === true;
    },
    async listFiles(packId) {
      const { data } = await client.from("pack_files").select(PACK_FILE_COLUMNS).eq("pack_id", packId).order("sort_order");
      return ((data ?? []) as unknown as PackFileRow[]).map(rowToPackFile);
    },
    async logUploads(entries) {
      const { error } = await client.from("upload_log").insert(entries.map((e) => ({ user_id: userId, bucket: e.bucket, path: e.path })));
      if (error) return { ok: false, error: /Rate limit/i.test(error.message) ? "You've hit the hourly upload limit. Try again later." : "Couldn't start the upload. Please try again." };
      return { ok: true };
    },
    async createUploadTargets(entries) {
      return Promise.all(
        entries.map(async (e) => {
          const t = await store.uploadTarget(PACK_FILES_BUCKET, e.path);
          return t.token ? { ...e, token: t.token } : { ...e, uploadUrl: t.uploadUrl };
        }),
      );
    },
    stat: (path) => store.stat(PACK_FILES_BUCKET, path),
    reader: (path) => store.reader(PACK_FILES_BUCKET, path),
    async remove(paths) {
      // Deleting a missing object is a no-op on both, so clear every configured store
      // (a file may predate a STORAGE_BACKEND switch or have been copied to R2).
      for (const s of allStores()) await s.remove(PACK_FILES_BUCKET, paths).catch((e) => console.error("[pack-files] remove failed:", (e as Error).message));
    },
    async insertFiles(rows) {
      const { error } = await client.from("pack_files").insert(rows.map((r) => ({ ...r, creator_id: userId, ...(store.name === "r2" ? { storage_backend: "r2" } : {}) })));
      if (error) {
        console.error("[pack-files] insert failed:", error.message);
        return { ok: false, error: friendlyPackFileError(error.message) };
      }
      return { ok: true };
    },
    async updateFile(id, patch) {
      const { data, error } = await client.from("pack_files").update(patch).eq("id", id).eq("creator_id", userId).select("id").maybeSingle();
      if (error || !data) return { ok: false, error: error ? friendlyPackFileError(error.message) : "File not found." };
      return { ok: true };
    },
    async applyMetadata(packId, patches) {
      const { error } = await client.rpc("apply_pack_file_metadata", { p_pack: packId, p_rows: patches });
      if (error) {
        console.error("[pack-files] metadata import failed:", error.message);
        return { ok: false, error: friendlyPackFileError(error.message) };
      }
      return { ok: true };
    },
    async deleteFile(id) {
      const { data, error } = await client.from("pack_files").delete().eq("id", id).eq("creator_id", userId).select("storage_path").maybeSingle();
      if (error || !data) return { ok: false, error: "File not found." };
      return { ok: true, path: data.storage_path as string };
    },
    async setPrice(packId, priceCents) {
      const { error } = await client.from("packs").update({ price_cents: priceCents }).eq("id", packId).eq("creator_id", userId);
      if (error) return { ok: false, error: friendlyPackFileError(error.message) };
      return { ok: true };
    },
  };
}
