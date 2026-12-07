/**
 * In-memory PublishBackend (BackendMode "local"). Mirrors the database rules:
 * own-folder paths, 40 uploads/hour, 10 projects/hour, unique slugs.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { localStore, localBytesUsed, LOCAL_STORAGE_BUDGET_BYTES, objectKey } from "../local/store";
import { SEED_CREATORS, SEED_PROJECTS } from "../seed/data";
import { limiter } from "../rate-limit";
import { bufferReader } from "../validation/audio-metadata";
import { MAX_AUDIO_BYTES, MAX_IMAGE_BYTES } from "../validation/audio";
import { ARTWORK_BUCKET, type PublishBackend } from "./service";

const HOUR = 60 * 60 * 1000;
export const LOCAL_UPLOADS_PER_HOUR = 40;
export const LOCAL_PROJECTS_PER_HOUR = 10;

function tokenPayload(bucket: string, path: string, uid: string, exp: number, maxBytes: number) {
  return `${bucket}|${path}|${uid}|${exp}|${maxBytes}`;
}

export function createLocalUploadToken(bucket: string, path: string, uid: string, nowMs = Date.now()): string {
  const exp = Math.floor(nowMs / 1000) + 2 * 60 * 60;
  const maxBytes = bucket === ARTWORK_BUCKET ? MAX_IMAGE_BYTES : MAX_AUDIO_BYTES;
  const mac = createHmac("sha256", localStore().secret).update(tokenPayload(bucket, path, uid, exp, maxBytes)).digest("base64url");
  return `${uid}.${exp}.${maxBytes}.${mac}`;
}

export function verifyLocalUploadToken(
  token: string,
  bucket: string,
  path: string,
  nowMs = Date.now(),
): { uid: string; maxBytes: number } | null {
  const [uid, expStr, maxStr, mac] = token.split(".");
  if (!uid || !expStr || !maxStr || !mac) return null;
  const expected = createHmac("sha256", localStore().secret)
    .update(tokenPayload(bucket, path, uid, Number(expStr), Number(maxStr)))
    .digest("base64url");
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  if (Number(expStr) * 1000 < nowMs) return null;
  return { uid, maxBytes: Number(maxStr) };
}

/** Stores an uploaded object (called by the local upload route). */
export function putLocalObject(bucket: string, path: string, bytes: Uint8Array, contentType: string, ownerId: string) {
  if (localBytesUsed() + bytes.byteLength > LOCAL_STORAGE_BUDGET_BYTES) {
    throw new Error("Local demo storage is full. Restart the dev server to clear it.");
  }
  localStore().objects.set(objectKey(bucket, path), { bytes, contentType, ownerId, createdAt: Date.now() });
}

export function createLocalPublishBackend(userId: string): PublishBackend {
  const s = localStore();
  return {
    userId,
    checkRateLimit: () => limiter("upload").check(`upload:${userId}`).allowed,
    async logUploads(entries) {
      const since = Date.now() - HOUR;
      const recent = s.uploadLog.filter((e) => e.userId === userId && e.createdAt > since).length;
      if (recent + entries.length > LOCAL_UPLOADS_PER_HOUR) {
        return { ok: false, error: "You've hit the hourly upload limit. Try again later." };
      }
      for (const e of entries) s.uploadLog.push({ userId, bucket: e.bucket, path: e.path, createdAt: Date.now() });
      return { ok: true };
    },
    async createUploadTargets(entries) {
      return entries.map((e) => ({
        ...e,
        uploadUrl: `/api/local-storage?${new URLSearchParams({
          bucket: e.bucket,
          path: e.path,
          token: createLocalUploadToken(e.bucket, e.path, userId),
        })}`,
      }));
    },
    async stat(bucket, path) {
      const o = s.objects.get(objectKey(bucket, path));
      return o ? { size: o.bytes.byteLength, contentType: o.contentType } : null;
    },
    reader(bucket, path) {
      const o = s.objects.get(objectKey(bucket, path));
      return bufferReader(o?.bytes ?? new Uint8Array());
    },
    async remove(bucket, paths) {
      for (const p of paths) s.objects.delete(objectKey(bucket, p));
    },
    async slugTaken(slug) {
      if (SEED_PROJECTS.some((p) => p.slug === slug)) return true;
      for (const p of s.projects.values()) if (p.slug === slug) return true;
      return false;
    },
    async insertProject(row) {
      // Same rules the database enforces (RLS + triggers + constraints).
      if (!row.cover_image_path.startsWith(`${userId}/`)) return { ok: false, error: "You can only publish to your own portfolio." };
      if (row.audio.some((a) => !a.storage_path.startsWith(`${userId}/${row.id}/`))) {
        return { ok: false, error: "You can only publish to your own portfolio." };
      }
      if (s.projects.has(row.id) || (await this.slugTaken(row.slug))) {
        return { ok: false, error: "A project with that title already exists. Try a different title." };
      }
      const since = Date.now() - HOUR;
      const recent = [...s.projects.values()].filter((p) => p.creatorId === userId && Date.parse(p.createdAt) > since).length;
      if (recent >= LOCAL_PROJECTS_PER_HOUR) return { ok: false, error: "You've hit the hourly publishing limit. Try again later." };

      const usernames = new Set([...SEED_CREATORS, ...s.profiles.values()].map((p) => p.username));
      s.projects.set(row.id, {
        id: row.id,
        creatorId: userId,
        slug: row.slug,
        title: row.title,
        description: row.description,
        productionNotes: row.production_notes,
        category: row.category as never,
        genres: row.genres,
        bpm: row.bpm,
        aiDisclosure: row.ai_disclosure as never,
        coverImagePath: row.cover_image_path,
        externalLinks: row.external_links,
        daw: row.daw,
        createdAt: new Date().toISOString(),
        playsCount: 0,
        audio: row.audio.map((a) => ({
          id: `${row.id}:${a.variant}`,
          variant: a.variant,
          label: a.label,
          storagePath: a.storage_path,
          mimeType: a.mime_type,
          fileSizeBytes: a.file_size_bytes,
          durationSeconds: a.duration_seconds,
        })),
        credits: row.credits.map((c) => ({
          creditedName: c.credited_name,
          roleLabel: c.role_label,
          creditedUsername: c.credited_username && usernames.has(c.credited_username) ? c.credited_username : undefined,
        })),
      });
      return { ok: true, slug: row.slug };
    },
  };
}
