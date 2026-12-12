/**
 * In-memory PublishBackend (BackendMode "local"). Mirrors the database rules:
 * own-folder paths, 40 uploads/hour, 10 projects/hour, unique slugs.
 */
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { localStore, localBytesUsed, LOCAL_STORAGE_BUDGET_BYTES, objectKey } from "../local/store";
import { SEED_CREATORS, SEED_PROJECTS } from "../seed/data";
import { limiter } from "../rate-limit";
import { bufferReader } from "../validation/audio-metadata";
import { isValidPeaks } from "../audio/peaks";
import { MAX_AUDIO_BYTES, MAX_IMAGE_BYTES } from "../validation/audio";
import { ARTWORK_BUCKET, type PublishBackend } from "./service";
import { localChallengeRows } from "../challenges/local-source";
import { challengeStatus } from "../challenges/status";
import type { ChannelLayout } from "../types";
import { PACK_FILE_LIMITS } from "../commerce/fees";

const HOUR = 60 * 60 * 1000;
export const LOCAL_UPLOADS_PER_HOUR = 40;
export const LOCAL_PROJECTS_PER_HOUR = 10;
export const LOCAL_ENTRIES_PER_HOUR = 10;

function tokenPayload(bucket: string, path: string, uid: string, exp: number, maxBytes: number) {
  return `${bucket}|${path}|${uid}|${exp}|${maxBytes}`;
}

export function createLocalUploadToken(bucket: string, path: string, uid: string, nowMs = Date.now()): string {
  const exp = Math.floor(nowMs / 1000) + 2 * 60 * 60;
  const maxBytes = bucket === ARTWORK_BUCKET ? MAX_IMAGE_BYTES : bucket === "pack-files" ? PACK_FILE_LIMITS.maxFileBytes : MAX_AUDIO_BYTES;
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
      // Pack files have their own budget (enforce_upload_quota()).
      const recent = s.uploadLog.filter((e) => e.userId === userId && e.createdAt > since && e.bucket !== "pack-files").length;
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
      // Stem rules (migration 6): 2..6 stems, unique order 0..5, 120 s each, and a main mix.
      const stemRows = row.audio.filter((a) => a.variant === "stem");
      if (stemRows.length > 0) {
        const orders = stemRows.map((a) => a.sort_order ?? 0);
        if (
          stemRows.length < 2 ||
          stemRows.length > 6 ||
          new Set(orders).size !== orders.length ||
          orders.some((o) => o < 0 || o > 5) ||
          stemRows.some((a) => a.duration_seconds > 120) ||
          !row.audio.some((a) => a.variant === "primary")
        ) {
          return { ok: false, error: "Some project details are out of range. Check the form and try again." };
        }
      }
      // Migration 11 CHECKs: valid waveform peaks, loop points inside the file.
      for (const a of row.audio) {
        if (a.waveform_peaks != null && !isValidPeaks(a.waveform_peaks)) {
          return { ok: false, error: "Some project details are out of range. Check the form and try again." };
        }
        const ls = a.loop_start_seconds ?? null;
        const le = a.loop_end_seconds ?? null;
        if ((ls === null) !== (le === null) || (ls !== null && le !== null && (ls < 0 || le <= ls || le > a.duration_seconds + 1))) {
          return { ok: false, error: "Some project details are out of range. Check the form and try again." };
        }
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
        gameAudio: {
          gameTitle: row.game_title,
          studioName: row.studio_name,
          gameUrl: row.game_url,
          toolsUsed: row.tools_used,
          loopable: row.loopable,
          sampleRateHz: row.sample_rate_hz,
          bitDepth: row.bit_depth,
          channelLayout: row.channel_layout as ChannelLayout | null,
        },
        createdAt: new Date().toISOString(),
        playsCount: 0,
        audio: row.audio.flatMap((a) =>
          a.variant === "stem"
            ? []
            : [
                {
                  id: `${row.id}:${a.variant}`,
                  variant: a.variant,
                  label: a.label,
                  storagePath: a.storage_path,
                  mimeType: a.mime_type,
                  fileSizeBytes: a.file_size_bytes,
                  durationSeconds: a.duration_seconds,
                  peaks: a.waveform_peaks ?? null,
                  loop:
                    a.loop_start_seconds != null && a.loop_end_seconds != null
                      ? { start: a.loop_start_seconds, end: a.loop_end_seconds }
                      : null,
                },
              ],
        ),
        stems: stemRows.map((a) => ({
          id: `${row.id}:stem${a.sort_order ?? 0}`,
          label: a.label,
          storagePath: a.storage_path,
          mimeType: a.mime_type,
          fileSizeBytes: a.file_size_bytes,
          durationSeconds: a.duration_seconds,
          sortOrder: a.sort_order ?? 0,
          defaultGain: a.default_gain ?? null,
        })),
        credits: row.credits.map((c) => ({
          creditedName: c.credited_name,
          roleLabel: c.role_label,
          creditedUsername: c.credited_username && usernames.has(c.credited_username) ? c.credited_username : undefined,
        })),
      });
      return { ok: true, slug: row.slug };
    },

    // ---- Slice 3 (mirrors the challenge_submissions / promote / profile rules in migration 3)
    checkSubmissionRateLimit: () => limiter("submission").check(`submission:${userId}`).allowed,
    async getChallenge(challengeId) {
      const c = localChallengeRows().find((x) => x.id === challengeId);
      return c ? { id: c.id, startsAt: c.startsAt, endsAt: c.endsAt, allowPortfolioPromotion: c.allowPortfolioPromotion } : null;
    },
    async findOwnSubmission(by) {
      const sub = [...s.submissions.values()].find(
        (x) => x.creatorId === userId && ("id" in by ? x.id === by.id : x.challengeId === by.challengeId),
      );
      return sub
        ? { id: sub.id, challengeId: sub.challengeId, audioStoragePath: sub.audioStoragePath, promotedProjectId: sub.promotedProjectId }
        : null;
    },
    async insertSubmission(row) {
      const ch = await this.getChallenge(row.challenge_id);
      if (!ch || challengeStatus(ch) !== "open") return { ok: false, error: "This challenge isn't open for entries." };
      if (!row.audio_storage_path.startsWith(`${row.challenge_id}/${userId}/`)) {
        return { ok: false, error: "This challenge isn't open for entries." };
      }
      if (await this.findOwnSubmission({ challengeId: row.challenge_id })) {
        return { ok: false, error: "You've already entered this challenge (one entry per creator)." };
      }
      const since = Date.now() - HOUR;
      const recent = [...s.submissions.values()].filter((x) => x.creatorId === userId && Date.parse(x.createdAt) > since).length;
      if (recent >= LOCAL_ENTRIES_PER_HOUR) return { ok: false, error: "You've hit the hourly entry limit. Try again later." };
      const id = randomUUID();
      s.submissions.set(id, {
        id,
        challengeId: row.challenge_id,
        creatorId: userId,
        title: row.title,
        notes: row.notes,
        aiDisclosure: row.ai_disclosure as never,
        audioStoragePath: row.audio_storage_path,
        mimeType: row.mime_type,
        fileSizeBytes: row.file_size_bytes,
        durationSeconds: row.duration_seconds,
        audioLabel: row.audio_label,
        promotedProjectId: null,
        createdAt: new Date().toISOString(),
      });
      return { ok: true, id };
    },
    async withdrawSubmission(id) {
      const sub = s.submissions.get(id);
      const ch = sub ? await this.getChallenge(sub.challengeId) : null;
      if (!sub || sub.creatorId !== userId || sub.promotedProjectId || !ch || challengeStatus(ch) !== "open") {
        return { ok: false, error: "This entry can't be withdrawn." };
      }
      s.submissions.delete(id);
      return { ok: true, path: sub.audioStoragePath };
    },
    async promoteSubmission(row) {
      const sub = s.submissions.get(row.submission_id);
      if (!sub || sub.creatorId !== userId) return { ok: false, error: "Entry not found." };
      if (sub.promotedProjectId) return { ok: false, error: "This entry is already in your portfolio." };
      const ch = await this.getChallenge(sub.challengeId);
      if (!ch?.allowPortfolioPromotion) return { ok: false, error: "Entries from this challenge can't be added to portfolios." };
      const res = await this.insertProject({
        ...row,
        ai_disclosure: sub.aiDisclosure,
        audio: [],
      });
      if (!res.ok) return res;
      const p = s.projects.get(row.id)!;
      p.sourceSubmissionId = sub.id;
      p.audio = [
        {
          id: `${row.id}:primary`,
          bucket: "challenge-audio",
          variant: "primary",
          label: sub.audioLabel ?? "Challenge Entry",
          storagePath: sub.audioStoragePath,
          mimeType: sub.mimeType,
          fileSizeBytes: sub.fileSizeBytes,
          durationSeconds: sub.durationSeconds,
        },
      ];
      sub.promotedProjectId = row.id;
      return res;
    },
    async updateProfile(row) {
      const prof = s.profiles.get(userId);
      if (!prof) return { ok: false, error: "Profile not found." };
      for (const path of [row.avatar_url, row.banner_url]) {
        if (path && !path.startsWith(`${userId}/`)) return { ok: false, error: "Images must be in your own folder." };
      }
      const previous = { avatar: prof.avatarPath ?? null, banner: prof.bannerPath ?? null };
      prof.displayName = row.display_name;
      prof.bio = row.bio;
      prof.location = row.location;
      prof.roles = row.roles as never;
      prof.externalLinks = row.external_links;
      if (row.hourly_rate_usd !== null && !(Number.isInteger(row.hourly_rate_usd) && row.hourly_rate_usd >= 1 && row.hourly_rate_usd <= 1000)) {
        return { ok: false, error: "Some profile details are out of range. Check the form and try again." };
      }
      prof.openToWork = row.open_to_work;
      prof.hourlyRateUsd = row.hourly_rate_usd;
      if (row.avatar_url !== undefined) prof.avatarPath = row.avatar_url;
      if (row.banner_url !== undefined) prof.bannerPath = row.banner_url;
      return { ok: true, previous };
    },
  };
}
