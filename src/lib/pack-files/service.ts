/**
 * Hosted pack files (Stage 5), independent of the backend.
 *  1. preparePackFileUploads: WAV only, 50 MB each, pack file + storage
 *     limits, hourly upload quota; signed upload targets at
 *     pack-files/<uid>/<pack>/<file id>.wav (private bucket).
 *  2. The browser uploads straight to Storage.
 *  3. confirmPackFiles: re-reads each object's real size and WAV header
 *     (format, duration, loop points from the smpl chunk), then inserts rows.
 *     Bad files are removed.
 * The database repeats the limits (check_pack_file(), upload quota trigger).
 */
import { z } from "zod";
import { fieldErrors } from "../auth/schemas";
import { PACK_FILE_LIMITS, isValidPackPrice, packStorageLimit } from "../commerce/fees";
import type { RangeReader } from "../validation/audio-metadata";
import { probeWav } from "../validation/wav";
import type { PackFile } from "../types";
import type { Result, StoredObject, UploadTarget } from "../publish/service";
import { parseMetadataFile, validateMetadataRows, MAX_IMPORT_BYTES, type ImportError, type MetadataPatch } from "./metadata-import";

export const PACK_FILES_BUCKET = "pack-files";
export const WAV_TYPES = ["audio/wav", "audio/x-wav"] as const;

export interface NewPackFileRow {
  id: string;
  pack_id: string;
  storage_path: string;
  original_name: string;
  display_name: string;
  folder: string;
  file_size_bytes: number;
  duration_seconds: number;
  sample_rate_hz: number;
  bit_depth: number;
  channels: number;
  loopable: boolean;
  loop_start_sample: number | null;
  loop_end_sample: number | null;
  sort_order: number;
}

export interface PackFileBackend {
  userId: string;
  checkRateLimit(): boolean;
  /** The caller's own pack (null if missing or someone else's). */
  ownPack(packId: string): Promise<{ id: string; slug: string } | null>;
  isPro(): Promise<boolean>;
  listFiles(packId: string): Promise<PackFile[]>;
  logUploads(entries: { bucket: string; path: string }[]): Promise<Result<object>>;
  createUploadTargets(entries: { slot: string; bucket: string; path: string }[]): Promise<UploadTarget[]>;
  stat(path: string): Promise<StoredObject | null>;
  reader(path: string): RangeReader;
  remove(paths: string[]): Promise<void>;
  insertFiles(rows: NewPackFileRow[]): Promise<Result<object>>;
  updateFile(id: string, patch: { display_name: string; folder: string; ucs_cat_id: string | null; loopable: boolean; sort_order: number }): Promise<Result<object>>;
  deleteFile(id: string): Promise<Result<{ path: string }>>;
  /** Applies every patch in one transaction, or none (apply_pack_file_metadata()). */
  applyMetadata(packId: string, patches: MetadataPatch[]): Promise<Result<object>>;
  setPrice(packId: string, priceCents: number | null): Promise<Result<object>>;
}

const UUID = z.string().uuid();
const FOLDER = /^([A-Za-z0-9][A-Za-z0-9 _-]{0,39})?$/;

export const prepareSchema = z.object({
  packId: UUID,
  files: z
    .array(
      z.object({
        fileId: UUID,
        name: z.string().trim().min(1).max(200),
        size: z.number().int().positive(),
        type: z.string().max(100),
      }),
    )
    .min(1, "Pick at least one WAV")
    .max(50, "Upload up to 50 files at a time"),
});

export const confirmSchema = z.object({
  packId: UUID,
  files: z.array(z.object({ fileId: UUID, name: z.string().trim().min(1).max(200), folder: z.string().trim().max(40).default("") })).min(1).max(50),
});

export const fileEditSchema = z.object({
  fileId: UUID,
  displayName: z.string().trim().min(1, "Add a name").max(80),
  folder: z.string().trim().max(40).regex(FOLDER, "Letters, numbers, spaces, - and _ only").default(""),
  ucsCatId: z
    .string()
    .trim()
    .max(16)
    .regex(/^([A-Z][A-Za-z]{1,15})?$/, "UCS CatID looks like UIClick or AMBForest")
    .default("")
    .transform((v) => (v ? v : null)),
  loopable: z.boolean().default(false),
  sortOrder: z.number().int().min(0).max(999).default(0),
});

export const priceSchema = z.object({
  packId: UUID,
  priceCents: z
    .number()
    .int()
    .nullable()
    .refine(isValidPackPrice, "Free, or $1 to $1,000"),
});

export const packFilePath = (uid: string, packId: string, fileId: string) => `${uid}/${packId}/${fileId}.wav`;

/** "Laser_Blast-02.wav" -> "Laser Blast 02" */
export function displayNameFromFile(name: string): string {
  const base = name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  return (base || "Sound").slice(0, 80);
}

const parseFail = (e: z.ZodError) => {
  const fe = fieldErrors(e);
  return { ok: false as const, error: Object.values(fe)[0] ?? "Check the files.", fieldErrors: fe };
};

export async function preparePackFileUploads(backend: PackFileBackend, raw: unknown): Promise<Result<{ targets: UploadTarget[] }>> {
  const parsed = prepareSchema.safeParse(raw);
  if (!parsed.success) return parseFail(parsed.error);
  const { packId, files } = parsed.data;
  const pack = await backend.ownPack(packId);
  if (!pack) return { ok: false, error: "Pack not found." };

  for (const f of files) {
    if (!/\.wav$/i.test(f.name) || !(WAV_TYPES as readonly string[]).includes(f.type || "audio/wav")) {
      return { ok: false, error: `${f.name}: hosted pack files must be WAV.` };
    }
    if (f.size > PACK_FILE_LIMITS.maxFileBytes) return { ok: false, error: `${f.name} is over 50 MB.` };
  }
  const existing = await backend.listFiles(packId);
  if (existing.length + files.length > PACK_FILE_LIMITS.maxFiles) {
    return { ok: false, error: `A pack holds up to ${PACK_FILE_LIMITS.maxFiles} files.` };
  }
  const limit = packStorageLimit(await backend.isPro());
  const used = existing.reduce((n, f) => n + f.fileSizeBytes, 0);
  if (used + files.reduce((n, f) => n + f.size, 0) > limit) {
    return { ok: false, error: `That's more than this pack's ${Math.round(limit / 1048576)} MB of storage.` };
  }
  if (!backend.checkRateLimit()) return { ok: false, error: "You've hit the hourly upload limit. Try again later." };

  const entries = files.map((f) => ({ slot: f.fileId, bucket: PACK_FILES_BUCKET, path: packFilePath(backend.userId, packId, f.fileId) }));
  const logged = await backend.logUploads(entries);
  if (!logged.ok) return logged;
  return { ok: true, targets: await backend.createUploadTargets(entries) };
}

export async function confirmPackFiles(backend: PackFileBackend, raw: unknown): Promise<Result<{ added: number; rejected: string[] }>> {
  const parsed = confirmSchema.safeParse(raw);
  if (!parsed.success) return parseFail(parsed.error);
  const { packId, files } = parsed.data;
  if (!(await backend.ownPack(packId))) return { ok: false, error: "Pack not found." };

  const existing = await backend.listFiles(packId);
  let order = existing.reduce((m, f) => Math.max(m, f.sortOrder + 1), 0);
  const rows: NewPackFileRow[] = [];
  const rejected: string[] = [];
  const bad: string[] = [];
  for (const f of files) {
    const path = packFilePath(backend.userId, packId, f.fileId);
    const obj = await backend.stat(path);
    if (!obj) {
      rejected.push(`${f.name}: upload didn't finish`);
      continue;
    }
    const info = obj.size > 0 && obj.size <= PACK_FILE_LIMITS.maxFileBytes ? await probeWav(backend.reader(path), obj.size).catch(() => null) : null;
    if (!info || ![8, 16, 24, 32].includes(info.bitDepth) || info.channels > 8 || info.durationSeconds <= 0 || info.durationSeconds > PACK_FILE_LIMITS.maxSeconds) {
      rejected.push(`${f.name}: not a readable WAV (PCM or float, up to 8 channels, up to 60 minutes)`);
      bad.push(path);
      continue;
    }
    const folder = FOLDER.test(f.folder) ? f.folder : "";
    rows.push({
      id: f.fileId,
      pack_id: packId,
      storage_path: path,
      original_name: f.name,
      display_name: displayNameFromFile(f.name),
      folder,
      file_size_bytes: obj.size,
      duration_seconds: Number(info.durationSeconds.toFixed(3)),
      sample_rate_hz: info.sampleRateHz,
      bit_depth: info.bitDepth,
      channels: info.channels,
      loopable: !!info.loop,
      loop_start_sample: info.loop?.start ?? null,
      loop_end_sample: info.loop?.end ?? null,
      sort_order: Math.min(order++, 999),
    });
  }
  if (bad.length) await backend.remove(bad);
  if (rows.length === 0) return { ok: false, error: rejected[0] ?? "No files were added." };
  const inserted = await backend.insertFiles(rows);
  if (!inserted.ok) {
    await backend.remove(rows.map((r) => r.storage_path));
    return inserted;
  }
  return { ok: true, added: rows.length, rejected };
}

export async function editPackFile(backend: PackFileBackend, raw: unknown): Promise<Result<object>> {
  const parsed = fileEditSchema.safeParse(raw);
  if (!parsed.success) return parseFail(parsed.error);
  const v = parsed.data;
  return backend.updateFile(v.fileId, { display_name: v.displayName, folder: v.folder, ucs_cat_id: v.ucsCatId, loopable: v.loopable, sort_order: v.sortOrder });
}

export async function removePackFile(backend: PackFileBackend, fileId: unknown): Promise<Result<object>> {
  const id = UUID.safeParse(fileId);
  if (!id.success) return { ok: false, error: "File not found." };
  const res = await backend.deleteFile(id.data);
  if (!res.ok) return res;
  await backend.remove([res.path]);
  return { ok: true };
}

export async function setPackPrice(backend: PackFileBackend, raw: unknown): Promise<Result<object>> {
  const parsed = priceSchema.safeParse(raw);
  if (!parsed.success) return parseFail(parsed.error);
  if (!(await backend.ownPack(parsed.data.packId))) return { ok: false, error: "Pack not found." };
  return backend.setPrice(parsed.data.packId, parsed.data.priceCents);
}

export const importSchema = z.object({
  packId: UUID,
  fileName: z.string().trim().min(1).max(200).regex(/\.(json|csv)$/i, "Upload a manifest.json or a .csv file."),
  text: z.string().max(MAX_IMPORT_BYTES * 2),
});

/**
 * Bulk metadata from manifest.json / CSV: parse, check every row against the
 * pack's files, and only then write all rows in one transaction. Any error
 * returns the full row-level list and changes nothing.
 */
export async function importPackMetadata(
  backend: PackFileBackend,
  raw: unknown,
): Promise<Result<{ updated: number }> | { ok: false; error: string; importErrors: ImportError[] }> {
  const parsed = importSchema.safeParse(raw);
  if (!parsed.success) return parseFail(parsed.error);
  const { packId, fileName, text } = parsed.data;
  if (!(await backend.ownPack(packId))) return { ok: false, error: "Pack not found." };
  const read = parseMetadataFile(text, fileName);
  if (!read.ok) return { ok: false, error: "Nothing was saved. Fix these problems and upload again.", importErrors: read.errors };
  const files = await backend.listFiles(packId);
  if (files.length === 0) return { ok: false, error: "Upload the WAVs first, then their metadata." };
  const checked = validateMetadataRows(read.rows, files);
  if (!checked.ok) return { ok: false, error: "Nothing was saved. Fix these problems and upload again.", importErrors: checked.errors };
  const res = await backend.applyMetadata(packId, checked.patches);
  if (!res.ok) return res;
  return { ok: true, updated: checked.patches.length };
}

export function friendlyPackFileError(message: string | undefined): string {
  const m = message ?? "";
  if (/200 files/i.test(m)) return `A pack holds up to ${PACK_FILE_LIMITS.maxFiles} files.`;
  if (/storage is full/i.test(m)) return "This pack's storage is full.";
  if (/Rate limit/i.test(m)) return "You've hit the hourly upload limit. Try again later.";
  if (/own pack|row-level security/i.test(m)) return "You can only add files to your own packs.";
  if (/apply_pack_file_metadata|bpm|musical_key|tags/i.test(m) && /does not exist|schema cache|Could not find/i.test(m)) {
    return "Bulk metadata needs the latest database update.";
  }
  if (/check constraint|price/i.test(m)) return "Some details are out of range. Check and try again.";
  return "Saving failed. Please try again.";
}
