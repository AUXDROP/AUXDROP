/**
 * Publish flow, independent of the storage/database backend so the same rules
 * run against Supabase in production and the in-memory backend in tests.
 *
 *  1. prepareUploads: validate file descriptors (type/size/duration), apply
 *     the hourly upload quota, and hand back upload targets at server-chosen
 *     paths inside the user's own folder.
 *  2. The browser uploads straight to Storage (keeps 25 MB bodies off Vercel
 *     functions, which cap request bodies at ~4.5 MB).
 *  3. publishProject: re-validate metadata, then inspect each stored object
 *     (real size, magic bytes, duration from headers) before inserting rows.
 *     Uploaded files are removed again if anything fails.
 */
import { randomBytes } from "node:crypto";
import type { AudioVariant } from "../types";
import {
  MAX_AUDIO_BYTES,
  MAX_AUDIO_SECONDS,
  MAX_IMAGE_BYTES,
  storagePaths,
  validateAudioFile,
  validateImageFile,
} from "../validation/audio";
import { mimeMatches, probeAudio, sniffType, type RangeReader } from "../validation/audio-metadata";
import { probeWav } from "../validation/wav";
import {
  DEFAULT_VARIANT_LABELS,
  stemSetError,
  prepareUploadsSchema,
  publishPayloadSchema,
  type GameAudioInput,
  type PublishMetadata,
} from "../validation/publish";
import { fieldErrors } from "../auth/schemas";
import { slugify } from "../validation/project";

export const ARTWORK_BUCKET = "project-artwork";
export const AUDIO_BUCKET = "project-audio";

export interface UploadTarget {
  /** Which file in the request this target is for: "artwork", an audio variant, "entry", "avatar", or "banner". */
  slot: string;
  bucket: string;
  path: string;
  /** Supabase signed-upload token (Supabase backend). */
  token?: string;
  /** Same-origin PUT URL (local backend). */
  uploadUrl?: string;
}

export interface StoredObject {
  size: number;
  contentType: string | null;
}

export interface PublishRow {
  id: string;
  slug: string;
  title: string;
  description: string;
  production_notes: string;
  daw: string | null;
  category: string;
  genres: string[];
  bpm: number | null;
  ai_disclosure: string;
  cover_image_path: string;
  external_links: { label: string; url: string }[];
  game_title: string | null;
  studio_name: string | null;
  game_url: string | null;
  tools_used: string[];
  loopable: boolean | null;
  sample_rate_hz: number | null;
  bit_depth: number | null;
  channel_layout: string | null;
  audio: {
    /** 'stem' rows are mixer layers (Stage 2); the rest feed the single-track player. */
    variant: AudioVariant | "stem";
    label: string;
    storage_path: string;
    mime_type: string;
    file_size_bytes: number;
    duration_seconds: number;
    /** Stems only: layer order 0..5. */
    sort_order?: number;
    default_gain?: number | null;
    /** Single-track sources only: drawn waveform (0..100) and WAV smpl loop points. */
    waveform_peaks?: number[] | null;
    loop_start_seconds?: number | null;
    loop_end_seconds?: number | null;
  }[];
  credits: { credited_name: string; role_label: string; credited_username: string | null }[];
}

export type Result<T> = ({ ok: true } & T) | { ok: false; error: string; fieldErrors?: Record<string, string> };

/** A challenge entry row (columns of challenge_submissions). */
export interface SubmissionRow {
  challenge_id: string;
  title: string;
  notes: string;
  ai_disclosure: string;
  audio_storage_path: string;
  mime_type: string;
  file_size_bytes: number;
  duration_seconds: number;
  audio_label: string | null;
}

/** Payload for promote_challenge_entry(). */
export interface PromoteRow extends Omit<PublishRow, "audio" | "ai_disclosure"> {
  submission_id: string;
}

export interface ProfileRow {
  display_name: string;
  bio: string;
  location: string | null;
  roles: string[];
  external_links: { label: string; url: string }[];
  open_to_work: boolean;
  hourly_rate_usd: number | null;
  /** Omitted = unchanged; null = cleared. */
  avatar_url?: string | null;
  banner_url?: string | null;
}

export interface ChallengeWindow {
  id: string;
  startsAt: string;
  endsAt: string;
  allowPortfolioPromotion: boolean;
}

export interface OwnSubmission {
  id: string;
  challengeId: string;
  audioStoragePath: string;
  promotedProjectId: string | null;
}

/** What a storage/database backend must provide. */
export interface PublishBackend {
  userId: string;
  /** App-level limiter (first line of defence). */
  checkRateLimit(): boolean;
  /** Records uploads; the database rejects them past the hourly quota. */
  logUploads(entries: { bucket: string; path: string }[]): Promise<Result<object>>;
  createUploadTargets(entries: Omit<UploadTarget, "token" | "uploadUrl">[], contentTypes: string[]): Promise<UploadTarget[]>;
  stat(bucket: string, path: string): Promise<StoredObject | null>;
  reader(bucket: string, path: string): RangeReader;
  remove(bucket: string, paths: string[]): Promise<void>;
  slugTaken(slug: string): Promise<boolean>;
  insertProject(row: PublishRow): Promise<Result<{ slug: string }>>;

  // Slice 3: challenges + profile
  /** Separate app-level limiter for challenge entries (10/hour, like the DB trigger). */
  checkSubmissionRateLimit(): boolean;
  getChallenge(challengeId: string): Promise<ChallengeWindow | null>;
  /** The caller's entry in a challenge (or by id), if any. */
  findOwnSubmission(by: { challengeId: string } | { id: string }): Promise<OwnSubmission | null>;
  insertSubmission(row: SubmissionRow): Promise<Result<{ id: string }>>;
  /** Deletes the caller's open, unpromoted entry; returns its audio path. */
  withdrawSubmission(id: string): Promise<Result<{ path: string }>>;
  promoteSubmission(row: PromoteRow): Promise<Result<{ slug: string }>>;
  /** Updates the caller's profile; returns the image paths it replaced. */
  updateProfile(row: ProfileRow): Promise<Result<{ previous: { avatar: string | null; banner: string | null } }>>;
}

// ---------------------------------------------------------------------------

export async function prepareUploads(backend: PublishBackend, raw: unknown): Promise<Result<{ targets: UploadTarget[] }>> {
  const parsed = prepareUploadsSchema.safeParse(raw);
  if (!parsed.success) {
    const fe = fieldErrors(parsed.error);
    return { ok: false, error: Object.values(fe)[0] ?? "Check your files.", fieldErrors: fe };
  }
  const { projectId, artwork, audio, stems } = parsed.data;

  const art = validateImageFile(artwork);
  if (!art.ok) return { ok: false, error: art.error, fieldErrors: { artwork: art.error } };
  for (const a of audio) {
    const v = validateAudioFile(a);
    if (!v.ok) return { ok: false, error: v.error, fieldErrors: { [`audio.${a.variant}`]: v.error } };
  }
  for (const [i, st] of stems.entries()) {
    const v = validateAudioFile(st);
    if (!v.ok) return { ok: false, error: `Stem ${i + 1}: ${v.error}`, fieldErrors: { stems: v.error } };
  }

  if (!backend.checkRateLimit()) {
    return { ok: false, error: "You've hit the hourly upload limit. Try again later." };
  }

  const uid = backend.userId;
  const entries: Omit<UploadTarget, "token" | "uploadUrl">[] = [
    { slot: "artwork", bucket: ARTWORK_BUCKET, path: storagePaths.artwork(uid, `${projectId}-${artwork.name}`) },
    ...audio.map((a) => ({
      slot: a.variant,
      bucket: AUDIO_BUCKET,
      path: storagePaths.projectAudio(uid, projectId, a.variant, a.name),
    })),
    ...stems.map((st, i) => ({
      slot: stemSlot(i),
      bucket: AUDIO_BUCKET,
      path: storagePaths.projectAudio(uid, projectId, stemSlot(i), st.name),
    })),
  ];

  const logged = await backend.logUploads(entries);
  if (!logged.ok) return logged;

  const targets = await backend.createUploadTargets(entries, [artwork.type, ...audio.map((a) => a.type), ...stems.map((s) => s.type)]);
  return { ok: true, targets };
}

/** Upload slot + storage path prefix of the i-th stem (0-based): "stem1".."stem6". */
export const stemSlot = (i: number) => `stem${i + 1}`;

// ---------------------------------------------------------------------------

const AUDIO_MIME_BY_SNIFF: Record<string, string> = {
  "audio/mpeg": "audio/mpeg",
  "audio/wav": "audio/wav",
  "audio/flac": "audio/flac",
};

export async function publishProject(backend: PublishBackend, raw: unknown): Promise<Result<{ slug: string }>> {
  const parsed = publishPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    const fe = fieldErrors(parsed.error);
    return { ok: false, error: Object.values(fe)[0] ?? "Check the form.", fieldErrors: fe };
  }
  const { projectId, metadata, artworkPath, audio, stems } = parsed.data;
  const uid = backend.userId;

  const cleanup = async () => {
    await backend.remove(ARTWORK_BUCKET, [artworkPath]).catch(() => {});
    await backend.remove(AUDIO_BUCKET, [...audio.map((a) => a.path), ...stems.map((s) => s.path)]).catch(() => {});
  };
  const fail = async (error: string, field?: string): Promise<Result<{ slug: string }>> => {
    await cleanup();
    return { ok: false, error, fieldErrors: field ? { [field]: error } : undefined };
  };

  // Paths must be the ones prepareUploads hands out: inside the caller's folder,
  // tied to this project id. (RLS enforces the folder rule again on insert.)
  if (!artworkPath.startsWith(`${uid}/${projectId}-`) || artworkPath.includes("..")) {
    return { ok: false, error: "Artwork upload not found. Please try again.", fieldErrors: { artwork: "Upload not found" } };
  }
  for (const a of audio) {
    if (!a.path.startsWith(`${uid}/${projectId}/${a.variant}-`) || a.path.includes("..")) {
      return { ok: false, error: "Audio upload not found. Please try again." };
    }
  }
  for (const [i, st] of stems.entries()) {
    if (!st.path.startsWith(`${uid}/${projectId}/${stemSlot(i)}-`) || st.path.includes("..")) {
      return { ok: false, error: "Stem upload not found. Please try again." };
    }
  }

  // Artwork: real size + magic bytes.
  const art = await verifyStoredImage(backend, artworkPath, "Artwork");
  if (!art.ok) return fail(art.error, "artwork");

  // Audio: real size, format from magic bytes, duration from headers.
  const audioRows: PublishRow["audio"] = [];
  for (const a of audio) {
    const field = `audio.${a.variant}`;
    const v = await verifyStoredAudio(backend, AUDIO_BUCKET, a.path);
    if (!v.ok) return fail(v.error, field);
    audioRows.push({
      variant: a.variant,
      label: a.label || DEFAULT_VARIANT_LABELS[a.variant],
      storage_path: a.path,
      mime_type: v.mimeType,
      file_size_bytes: v.size,
      duration_seconds: v.durationSeconds,
      waveform_peaks: a.peaks ?? null,
      loop_start_seconds: v.loop?.start ?? null,
      loop_end_seconds: v.loop?.end ?? null,
    });
  }

  // Stems: same file checks, then the set must line up (lengths from headers, not the client).
  const exact: number[] = [];
  for (const [i, st] of stems.entries()) {
    const v = await verifyStoredAudio(backend, AUDIO_BUCKET, st.path);
    if (!v.ok) return fail(`Stem ${i + 1}: ${v.error}`, "stems");
    exact.push(v.exactSeconds);
    audioRows.push({
      variant: "stem",
      label: st.label,
      storage_path: st.path,
      mime_type: v.mimeType,
      file_size_bytes: v.size,
      duration_seconds: v.durationSeconds,
      sort_order: i,
      default_gain: null,
    });
  }
  const stemErr = stemSetError(exact);
  if (stemErr) return fail(stemErr, "stems");

  let slug = slugify(metadata.title);
  if (await backend.slugTaken(slug)) slug = slugify(metadata.title, randomBytes(3).toString("hex"));

  const result = await backend.insertProject(toRow(projectId, slug, metadata, artworkPath, audioRows));
  if (!result.ok) {
    await cleanup();
    return result;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Stored-file checks shared by publishing, challenge entries, promotion, and profiles.
// ---------------------------------------------------------------------------

export type VerifiedAudio =
  | {
      ok: true;
      mimeType: string;
      size: number;
      durationSeconds: number;
      exactSeconds: number;
      /** WAV only: the first forward loop in the smpl chunk, in seconds. */
      loop?: { start: number; end: number } | null;
    }
  | { ok: false; error: string };

/** Real size, format from magic bytes, and duration from the file header (never the client's numbers). */
export async function verifyStoredAudio(backend: PublishBackend, bucket: string, path: string): Promise<VerifiedAudio> {
  const st = await backend.stat(bucket, path);
  if (!st) return { ok: false, error: "Audio upload not found. Please try again." };
  if (st.size <= 0) return { ok: false, error: "The audio file is empty." };
  if (st.size > MAX_AUDIO_BYTES) return { ok: false, error: "Audio files must be 25 MB or smaller." };
  const probe = await probeAudio(backend.reader(bucket, path), st.size);
  const mime = probe.type ? AUDIO_MIME_BY_SNIFF[probe.type] : undefined;
  if (!mime) return { ok: false, error: "That file isn't a valid MP3, WAV, or FLAC." };
  if (st.contentType && !mimeMatches(probe.type, st.contentType)) {
    return { ok: false, error: "File contents don't match its audio format." };
  }
  if (probe.durationSeconds === null || !Number.isFinite(probe.durationSeconds) || probe.durationSeconds <= 0) {
    return { ok: false, error: "Couldn't read the audio duration. Try re-exporting the file." };
  }
  if (probe.durationSeconds > MAX_AUDIO_SECONDS + 0.5) return { ok: false, error: "Audio must be 10 minutes or shorter." };
  let loop: { start: number; end: number } | null = null;
  if (probe.type === "audio/wav") {
    const wav = await probeWav(backend.reader(bucket, path), st.size).catch(() => null);
    if (wav?.loop && wav.sampleRateHz > 0) {
      loop = { start: wav.loop.start / wav.sampleRateHz, end: wav.loop.end / wav.sampleRateHz };
    }
  }
  return {
    ok: true,
    loop,
    mimeType: mime,
    size: st.size,
    durationSeconds: Math.min(MAX_AUDIO_SECONDS, Math.max(1, Math.round(probe.durationSeconds))),
    exactSeconds: probe.durationSeconds,
  };
}

/** Real size + JPEG/PNG/WebP magic bytes for an object in project-artwork. */
export async function verifyStoredImage(
  backend: PublishBackend,
  path: string,
  label = "Image",
): Promise<{ ok: true } | { ok: false; error: string }> {
  const st = await backend.stat(ARTWORK_BUCKET, path);
  if (!st) return { ok: false, error: `${label} upload not found. Please try again.` };
  if (st.size > MAX_IMAGE_BYTES) return { ok: false, error: `${label} must be 5 MB or smaller.` };
  const head = await backend.reader(ARTWORK_BUCKET, path)(0, 64);
  const type = sniffType(head);
  if (!type || !type.startsWith("image/")) return { ok: false, error: `${label} must be JPEG, PNG, or WebP.` };
  return { ok: true };
}

export function toRow(
  id: string,
  slug: string,
  m: PublishMetadata,
  coverPath: string,
  audio: PublishRow["audio"],
): PublishRow {
  return {
    id,
    slug,
    title: m.title,
    description: m.description,
    production_notes: m.productionNotes,
    daw: m.daw,
    category: m.category,
    genres: m.genres,
    bpm: m.bpm,
    ai_disclosure: m.aiDisclosure,
    cover_image_path: coverPath,
    external_links: m.externalLinks,
    ...gameAudioColumns(m),
    audio,
    credits: m.credits.map((c) => ({
      credited_name: c.creditedName,
      role_label: c.roleLabel,
      credited_username: c.creditedUsername ?? null,
    })),
  };
}

/** The optional game credit + technical columns of a project row. */
export function gameAudioColumns(m: GameAudioInput) {
  return {
    game_title: m.gameTitle,
    studio_name: m.studioName,
    game_url: m.gameUrl,
    tools_used: m.toolsUsed,
    loopable: m.loopable,
    sample_rate_hz: m.sampleRateHz,
    bit_depth: m.bitDepth,
    channel_layout: m.channelLayout,
  };
}

/** Maps Postgres errors from publish_project to messages a creator can act on. */
export function friendlyDbError(message: string | undefined, code?: string): string {
  const m = message ?? "";
  if (/Rate limit/i.test(m) || code === "P0001") return "You've hit the hourly publishing limit. Try again later.";
  if (/projects_slug_key|duplicate key/i.test(m)) return "A project with that title already exists. Try a different title.";
  if (/row-level security/i.test(m)) return "You can only publish to your own portfolio.";
  if (/check constraint/i.test(m)) return "Some project details are out of range. Check the form and try again.";
  return "Publishing failed. Please try again.";
}
