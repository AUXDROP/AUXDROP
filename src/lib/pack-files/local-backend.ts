/** In-memory PackFileBackend (local demo + tests). Mirrors check_pack_file() and the upload quota. */
import { localStore, objectKey } from "../local/store";
import { limiter } from "../rate-limit";
import { bufferReader } from "../validation/audio-metadata";
import { createLocalUploadToken } from "../publish/local-backend";
import { isLocalPro } from "../commerce/local-store";
import { PACK_FILE_LIMITS, isValidPackPrice, packStorageLimit } from "../commerce/fees";
import type { PackFile } from "../types";
import { PACK_FILES_BUCKET, type PackFileBackend } from "./service";

export const LOCAL_PACK_UPLOADS_PER_HOUR = 300;

export function localPackFiles(packId: string): PackFile[] {
  return [...localStore().packFiles.values()]
    .filter((f) => f.packId === packId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt))
    .map((f) => ({
      id: f.id,
      packId: f.packId,
      originalName: f.originalName,
      displayName: f.displayName,
      folder: f.folder,
      ucsCatId: f.ucsCatId,
      fileSizeBytes: f.fileSizeBytes,
      durationSeconds: f.durationSeconds,
      sampleRateHz: f.sampleRateHz,
      bitDepth: f.bitDepth,
      channels: f.channels,
      loopable: f.loopable,
      loopStartSample: f.loopStartSample,
      loopEndSample: f.loopEndSample,
      sortOrder: f.sortOrder,
      bpm: f.bpm ?? null,
      musicalKey: f.musicalKey ?? null,
      tags: f.tags ?? [],
    }));
}

export function createLocalPackFileBackend(userId: string): PackFileBackend {
  const s = localStore();
  const own = (packId: string) => {
    const p = s.packs.get(packId);
    return p && p.creatorId === userId ? p : null;
  };
  return {
    userId,
    checkRateLimit: () => limiter("packFiles").check(`packFiles:${userId}`).allowed,
    async ownPack(packId) {
      const p = own(packId);
      return p ? { id: p.id, slug: p.slug } : null;
    },
    async isPro() {
      return isLocalPro(userId);
    },
    async listFiles(packId) {
      return localPackFiles(packId);
    },
    async logUploads(entries) {
      const since = Date.now() - 3600_000;
      const recent = s.uploadLog.filter((e) => e.userId === userId && e.createdAt > since && e.bucket === PACK_FILES_BUCKET).length;
      if (recent + entries.length > LOCAL_PACK_UPLOADS_PER_HOUR) return { ok: false, error: "You've hit the hourly upload limit. Try again later." };
      if (entries.some((e) => !e.path.startsWith(`${userId}/`))) return { ok: false, error: "Couldn't start the upload." };
      for (const e of entries) s.uploadLog.push({ userId, bucket: e.bucket, path: e.path, createdAt: Date.now() });
      return { ok: true };
    },
    async createUploadTargets(entries) {
      return entries.map((e) => ({
        ...e,
        uploadUrl: `/api/local-storage?${new URLSearchParams({ bucket: e.bucket, path: e.path, token: createLocalUploadToken(e.bucket, e.path, userId) })}`,
      }));
    },
    async stat(path) {
      const o = s.objects.get(objectKey(PACK_FILES_BUCKET, path));
      return o ? { size: o.bytes.byteLength, contentType: o.contentType } : null;
    },
    reader(path) {
      return bufferReader(s.objects.get(objectKey(PACK_FILES_BUCKET, path))?.bytes ?? new Uint8Array());
    },
    async remove(paths) {
      for (const p of paths) s.objects.delete(objectKey(PACK_FILES_BUCKET, p));
    },
    async insertFiles(rows) {
      for (const r of rows) {
        const p = own(r.pack_id);
        if (!p || !r.storage_path.startsWith(`${userId}/${r.pack_id}/`)) return { ok: false, error: "You can only add files to your own packs." };
      }
      const packId = rows[0]!.pack_id;
      const existing = localPackFiles(packId);
      if (existing.length + rows.length > PACK_FILE_LIMITS.maxFiles) return { ok: false, error: `A pack holds up to ${PACK_FILE_LIMITS.maxFiles} files.` };
      const bytes = existing.reduce((n, f) => n + f.fileSizeBytes, 0) + rows.reduce((n, r) => n + r.file_size_bytes, 0);
      if (bytes > packStorageLimit(isLocalPro(userId))) return { ok: false, error: "This pack's storage is full." };
      const now = new Date().toISOString();
      for (const r of rows) {
        s.packFiles.set(r.id, {
          id: r.id,
          packId: r.pack_id,
          creatorId: userId,
          storagePath: r.storage_path,
          originalName: r.original_name,
          displayName: r.display_name,
          folder: r.folder,
          ucsCatId: null,
          fileSizeBytes: r.file_size_bytes,
          durationSeconds: r.duration_seconds,
          sampleRateHz: r.sample_rate_hz,
          bitDepth: r.bit_depth,
          channels: r.channels,
          loopable: r.loopable,
          loopStartSample: r.loop_start_sample,
          loopEndSample: r.loop_end_sample,
          sortOrder: r.sort_order,
          createdAt: now,
        });
      }
      return { ok: true };
    },
    async updateFile(id, patch) {
      const f = s.packFiles.get(id);
      if (!f || !own(f.packId)) return { ok: false, error: "File not found." };
      f.displayName = patch.display_name;
      f.folder = patch.folder;
      f.ucsCatId = patch.ucs_cat_id;
      f.loopable = patch.loopable;
      f.sortOrder = patch.sort_order;
      return { ok: true };
    },
    async applyMetadata(packId, patches) {
      // Same all-or-nothing rule as apply_pack_file_metadata(): check every row first.
      if (!own(packId)) return { ok: false, error: "Pack not found." };
      for (const p of patches) {
        const f = s.packFiles.get(p.id);
        if (!f || f.packId !== packId) return { ok: false, error: "Some details are out of range. Check and try again." };
      }
      for (const p of patches) {
        const f = s.packFiles.get(p.id)!;
        if (p.display_name !== undefined) f.displayName = p.display_name;
        if (p.folder !== undefined) f.folder = p.folder;
        if (p.ucs_cat_id !== undefined) f.ucsCatId = p.ucs_cat_id;
        if (p.loopable !== undefined) f.loopable = p.loopable;
        if (p.sort_order !== undefined) f.sortOrder = p.sort_order;
        if (p.bpm !== undefined) f.bpm = p.bpm;
        if (p.musical_key !== undefined) f.musicalKey = p.musical_key;
        if (p.tags !== undefined) f.tags = p.tags;
      }
      return { ok: true };
    },
    async deleteFile(id) {
      const f = s.packFiles.get(id);
      if (!f || !own(f.packId)) return { ok: false, error: "File not found." };
      s.packFiles.delete(id);
      return { ok: true, path: f.storagePath };
    },
    async setPrice(packId, priceCents) {
      const p = own(packId);
      if (!p || !isValidPackPrice(priceCents)) return { ok: false, error: "Some details are out of range. Check and try again." };
      p.priceCents = priceCents;
      return { ok: true };
    },
  };
}

/** Bytes of a hosted file (download route, local mode). */
export function localPackFileBytes(storagePath: string): Uint8Array | null {
  return localStore().objects.get(objectKey(PACK_FILES_BUCKET, storagePath))?.bytes ?? null;
}
