/**
 * Challenge entry + portfolio promotion rules, independent of the backend
 * (Supabase in production, the in-memory backend in tests). Same shape as the
 * publish flow: prepare (validate + quota + signed upload target) → browser
 * uploads to Storage → submit (verify the stored file from its header, insert).
 */
import { randomBytes } from "node:crypto";
import { fieldErrors } from "../auth/schemas";
import { slugify } from "../validation/project";
import { storagePaths, validateAudioFile, validateImageFile } from "../validation/audio";
import {
  prepareArtworkSchema,
  prepareEntrySchema,
  promoteEntrySchema,
  submitEntrySchema,
} from "../validation/challenge";
import { challengeStatus } from "./status";
import {
  ARTWORK_BUCKET,
  verifyStoredAudio,
  verifyStoredImage,
  type PublishBackend,
  type Result,
  type UploadTarget,
  gameAudioColumns,
} from "../publish/service";

export const CHALLENGE_AUDIO_BUCKET = "challenge-audio";

function parseFail(error: Parameters<typeof fieldErrors>[0], fallback: string) {
  const fe = fieldErrors(error);
  return { ok: false as const, error: Object.values(fe)[0] ?? fallback, fieldErrors: fe };
}

async function requireOpen(backend: PublishBackend, challengeId: string): Promise<string | null> {
  const ch = await backend.getChallenge(challengeId);
  if (!ch) return "Challenge not found.";
  const status = challengeStatus(ch);
  if (status === "upcoming") return "This challenge hasn't opened yet.";
  if (status === "closed") return "This challenge is closed for entries.";
  return null;
}

/** Step 1: check the challenge is open, the creator hasn't entered, and the file passes guardrails. */
export async function prepareEntryUpload(backend: PublishBackend, raw: unknown): Promise<Result<{ target: UploadTarget }>> {
  const parsed = prepareEntrySchema.safeParse(raw);
  if (!parsed.success) return parseFail(parsed.error, "Check your file.");
  const { challengeId, audio } = parsed.data;

  const closed = await requireOpen(backend, challengeId);
  if (closed) return { ok: false, error: closed };
  if (await backend.findOwnSubmission({ challengeId })) {
    return { ok: false, error: "You've already entered this challenge (one entry per creator)." };
  }
  const v = validateAudioFile(audio);
  if (!v.ok) return { ok: false, error: v.error, fieldErrors: { audio: v.error } };

  if (!backend.checkSubmissionRateLimit() || !backend.checkRateLimit()) {
    return { ok: false, error: "You've hit the hourly entry limit. Try again later." };
  }

  const entry = {
    slot: "entry",
    bucket: CHALLENGE_AUDIO_BUCKET,
    path: storagePaths.challengeAudio(challengeId, backend.userId, `${randomBytes(4).toString("hex")}-${audio.name}`),
  };
  const logged = await backend.logUploads([entry]);
  if (!logged.ok) return logged;
  const [target] = await backend.createUploadTargets([entry], [audio.type]);
  return { ok: true, target: target! };
}

/** Step 2: verify the uploaded file from its header and create the entry. Removes the file on failure. */
export async function submitEntry(backend: PublishBackend, raw: unknown): Promise<Result<{ id: string }>> {
  const parsed = submitEntrySchema.safeParse(raw);
  if (!parsed.success) return parseFail(parsed.error, "Check the form.");
  const { challengeId, audioPath, metadata } = parsed.data;

  // Only paths prepareEntryUpload hands out: <challenge>/<uid>/<file>.
  const prefix = `${challengeId}/${backend.userId}/`;
  if (!audioPath.startsWith(prefix) || audioPath.includes("..") || audioPath.slice(prefix.length).includes("/")) {
    return { ok: false, error: "Audio upload not found. Please try again." };
  }
  const fail = async (error: string, field?: string): Promise<Result<{ id: string }>> => {
    await backend.remove(CHALLENGE_AUDIO_BUCKET, [audioPath]).catch(() => {});
    return { ok: false, error, fieldErrors: field ? { [field]: error } : undefined };
  };

  const closed = await requireOpen(backend, challengeId);
  if (closed) return fail(closed);

  const audio = await verifyStoredAudio(backend, CHALLENGE_AUDIO_BUCKET, audioPath);
  if (!audio.ok) return fail(audio.error, "audio");

  const res = await backend.insertSubmission({
    challenge_id: challengeId,
    title: metadata.title,
    notes: metadata.notes,
    ai_disclosure: metadata.aiDisclosure,
    audio_storage_path: audioPath,
    mime_type: audio.mimeType,
    file_size_bytes: audio.size,
    duration_seconds: audio.durationSeconds,
    audio_label: metadata.audioLabel,
  });
  if (!res.ok) return fail(res.error);
  return res;
}

/** Withdraw an open, unpromoted entry and delete its audio. */
export async function withdrawEntry(backend: PublishBackend, submissionId: string): Promise<Result<object>> {
  const own = await backend.findOwnSubmission({ id: submissionId });
  if (!own) return { ok: false, error: "Entry not found." };
  if (own.promotedProjectId) return { ok: false, error: "This entry is in your portfolio, so it can't be withdrawn." };
  const closed = await requireOpen(backend, own.challengeId);
  if (closed) return { ok: false, error: "Entries can only be withdrawn while the challenge is open." };
  const res = await backend.withdrawSubmission(submissionId);
  if (!res.ok) return res;
  await backend.remove(CHALLENGE_AUDIO_BUCKET, [res.path]).catch(() => {});
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Portfolio promotion: the entry's audio is reused (no second copy); the
// creator adds cover artwork and project details.
// ---------------------------------------------------------------------------

async function promotable(backend: PublishBackend, submissionId: string): Promise<string | null> {
  const own = await backend.findOwnSubmission({ id: submissionId });
  if (!own) return "Entry not found.";
  if (own.promotedProjectId) return "This entry is already in your portfolio.";
  const ch = await backend.getChallenge(own.challengeId);
  if (!ch?.allowPortfolioPromotion) return "Entries from this challenge can't be added to portfolios.";
  return null;
}

export async function preparePromotionArtwork(
  backend: PublishBackend,
  submissionId: string,
  raw: unknown,
): Promise<Result<{ target: UploadTarget }>> {
  const parsed = prepareArtworkSchema.safeParse(raw);
  if (!parsed.success) return parseFail(parsed.error, "Check your artwork.");
  const blocked = await promotable(backend, submissionId);
  if (blocked) return { ok: false, error: blocked };
  const { projectId, artwork } = parsed.data;
  const v = validateImageFile(artwork);
  if (!v.ok) return { ok: false, error: v.error, fieldErrors: { artwork: v.error } };
  if (!backend.checkRateLimit()) return { ok: false, error: "You've hit the hourly upload limit. Try again later." };

  const entry = { slot: "artwork", bucket: ARTWORK_BUCKET, path: storagePaths.artwork(backend.userId, `${projectId}-${artwork.name}`) };
  const logged = await backend.logUploads([entry]);
  if (!logged.ok) return logged;
  const [target] = await backend.createUploadTargets([entry], [artwork.type]);
  return { ok: true, target: target! };
}

export async function promoteEntry(backend: PublishBackend, raw: unknown): Promise<Result<{ slug: string }>> {
  const parsed = promoteEntrySchema.safeParse(raw);
  if (!parsed.success) return parseFail(parsed.error, "Check the form.");
  const { submissionId, projectId, artworkPath, metadata: m } = parsed.data;

  if (!artworkPath.startsWith(`${backend.userId}/${projectId}-`) || artworkPath.includes("..")) {
    return { ok: false, error: "Artwork upload not found. Please try again.", fieldErrors: { artwork: "Upload not found" } };
  }
  const fail = async (error: string, field?: string): Promise<Result<{ slug: string }>> => {
    await backend.remove(ARTWORK_BUCKET, [artworkPath]).catch(() => {});
    return { ok: false, error, fieldErrors: field ? { [field]: error } : undefined };
  };

  const blocked = await promotable(backend, submissionId);
  if (blocked) return fail(blocked);
  const art = await verifyStoredImage(backend, artworkPath, "Artwork");
  if (!art.ok) return fail(art.error, "artwork");

  let slug = slugify(m.title);
  if (await backend.slugTaken(slug)) slug = slugify(m.title, randomBytes(3).toString("hex"));

  const res = await backend.promoteSubmission({
    submission_id: submissionId,
    id: projectId,
    slug,
    title: m.title,
    description: m.description,
    production_notes: m.productionNotes,
    daw: m.daw,
    category: m.category,
    genres: m.genres,
    bpm: m.bpm,
    cover_image_path: artworkPath,
    external_links: m.externalLinks,
    ...gameAudioColumns(m),
    credits: m.credits.map((c) => ({
      credited_name: c.creditedName,
      role_label: c.roleLabel,
      credited_username: c.creditedUsername ?? null,
    })),
  });
  if (!res.ok) return fail(res.error);
  return res;
}

/** Maps Postgres errors from entry inserts / promotion to messages a creator can act on. */
export function friendlyEntryError(message: string | undefined, code?: string): string {
  const m = message ?? "";
  if (/Rate limit/i.test(m) || code === "P0001") return "You've hit the hourly entry limit. Try again later.";
  if (/already in your portfolio/i.test(m)) return "This entry is already in your portfolio.";
  if (/challenge_submissions_challenge_id_creator_id_key|duplicate key/i.test(m) || code === "23505") {
    return "You've already entered this challenge (one entry per creator).";
  }
  if (/projects_slug_key/i.test(m)) return "A project with that title already exists. Try a different title.";
  if (/does not allow portfolio promotion/i.test(m)) return "Entries from this challenge can't be added to portfolios.";
  if (/row-level security/i.test(m)) return "This challenge isn't open for entries.";
  if (/check constraint/i.test(m)) return "Some details are out of range. Check the form and try again.";
  return "Something went wrong. Please try again.";
}
