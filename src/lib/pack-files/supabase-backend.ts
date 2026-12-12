import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "../supabase/admin";
import { limiter } from "../rate-limit";
import type { RangeReader } from "../validation/audio-metadata";
import { friendlyPackFileError, PACK_FILES_BUCKET, type PackFileBackend } from "./service";
import { rowToPackFile, PACK_FILE_COLUMNS, type PackFileRow } from "./rows";

/**
 * Supabase PackFileBackend. Rows are written as the user (RLS +
 * check_pack_file()); signed upload URLs, stats, reads, and cleanup of the
 * private bucket use the secret-key client.
 */
export function createSupabasePackFileBackend(client: SupabaseClient, userId: string): PackFileBackend {
  const admin = createSupabaseAdminClient();
  const bucket = () => admin.storage.from(PACK_FILES_BUCKET);

  const reader =
    (path: string): RangeReader =>
    async (start, end) => {
      if (end <= start) return new Uint8Array();
      const { data, error } = await bucket().createSignedUrl(path, 120);
      if (error || !data) throw new Error(`Signed URL failed: ${error?.message}`);
      const res = await fetch(data.signedUrl, { headers: { Range: `bytes=${start}-${end - 1}` }, cache: "no-store" });
      if (!res.ok) throw new Error(`Storage read failed: ${res.status}`);
      const buf = new Uint8Array(await res.arrayBuffer());
      return res.status === 206 ? buf : buf.subarray(start, end);
    };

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
          const { data, error } = await bucket().createSignedUploadUrl(e.path, { upsert: true });
          if (error || !data) throw new Error(`Could not create upload URL: ${error?.message}`);
          return { ...e, token: data.token };
        }),
      );
    },
    async stat(path) {
      const { data, error } = await bucket().info(path);
      if (error || !data) return null;
      const info = data as { size?: number; contentType?: string };
      return { size: Number(info.size ?? 0), contentType: info.contentType ?? null };
    },
    reader,
    async remove(paths) {
      for (let i = 0; i < paths.length; i += 100) await bucket().remove(paths.slice(i, i + 100));
    },
    async insertFiles(rows) {
      const { error } = await client.from("pack_files").insert(rows.map((r) => ({ ...r, creator_id: userId })));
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
