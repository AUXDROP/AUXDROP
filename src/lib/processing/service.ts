/**
 * Audio processing jobs (FFmpeg worker), independent of the backend.
 *
 *  enqueue():        one job per subject at a time (unique index on active
 *                    jobs). Preview jobs get signed PUT URLs for an MP3 and an
 *                    Opus file, so the worker never holds storage keys.
 *  handleCallback(): the worker's signed result. Previews + loudness + peaks
 *                    land on audio_media; pack files get their loudness only
 *                    (the creator's WAVs are never changed).
 *  backfill():       times out stuck jobs and queues everything not yet processed.
 *
 * With no worker configured none of this runs and the site behaves as before.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { isValidPeaks } from "../audio/peaks";
import type { StorageBackendName } from "../storage/config";

export type SubjectType = "audio_media" | "pack_file";
export type JobKind = "preview" | "analyze";
export type JobStatus = "queued" | "processing" | "done" | "failed";
export const MAX_ATTEMPTS = 3;
/** A dispatched job with no callback after this long is failed (and retried by backfill). */
export const STALE_AFTER_MS = 30 * 60 * 1000;
export const PREVIEW_BUCKET = "project-audio";

/**
 * EBU R128 targets for audition previews (Technical Architecture §3.2):
 * SFX -16 to -14 LUFS, beds and music loops -23 to -18 LUFS. The worker aims
 * at the middle of each range, true peak -1 dBTP.
 */
export const LOUDNESS_TARGETS = {
  sfx: { integratedLufs: -15, minLufs: -16, maxLufs: -14, truePeakDb: -1 },
  bed: { integratedLufs: -20, minLufs: -23, maxLufs: -18, truePeakDb: -1 },
} as const;
export type LoudnessProfile = keyof typeof LOUDNESS_TARGETS;

const BED_CATEGORIES = new Set(["ambience", "game_music", "adaptive_music"]);
export const profileForCategory = (category: string | null | undefined): LoudnessProfile => (BED_CATEGORIES.has(category ?? "") ? "bed" : "sfx");

export interface Subject {
  type: SubjectType;
  id: string;
  creatorId: string;
  profile: LoudnessProfile;
  input: { storage: StorageBackendName; bucket: string; path: string };
}

export interface JobOutputs {
  storage: StorageBackendName;
  bucket: string;
  mp3Path: string;
  opusPath: string;
}

export interface JobRow {
  id: string;
  subjectType: SubjectType;
  subjectId: string;
  creatorId: string;
  kind: JobKind;
  status: JobStatus;
  attempts: number;
  outputs: JobOutputs | null;
  updatedAt: string;
}

export interface ProcessingStore {
  activeJob(type: SubjectType, id: string): Promise<JobRow | null>;
  failedAttempts(type: SubjectType, id: string): Promise<number>;
  /** False when an active job already exists (unique index). */
  insertJob(job: { id: string; subjectType: SubjectType; subjectId: string; creatorId: string; kind: JobKind; attempts: number; outputs: JobOutputs | null }): Promise<boolean>;
  updateJob(id: string, patch: { status: JobStatus; error?: string | null; result?: unknown; started?: boolean; finished?: boolean }): Promise<void>;
  getJob(id: string): Promise<JobRow | null>;
  /** Stores the preview; returns the previous preview (to delete) or null when the subject is gone. */
  applyPreview(
    subjectId: string,
    v: { storage: StorageBackendName; mp3Path: string; opusPath: string | null; lufs: number; truePeak: number | null; peaks: number[] | null },
  ): Promise<{ previous: { storage: StorageBackendName; paths: string[] } | null } | null>;
  /** False when the pack file is gone. */
  applyAnalysis(subjectId: string, v: { lufs: number; truePeak: number | null }): Promise<boolean>;
  /** Subjects with no preview / analysis yet. */
  unprocessed(limit: number): Promise<Subject[]>;
  /** queued/processing jobs last touched before `before`. */
  stale(before: Date): Promise<JobRow[]>;
}

export interface StorageAccess {
  previewStorage(): StorageBackendName;
  inputUrl(input: Subject["input"]): Promise<string>;
  uploadUrl(storage: StorageBackendName, bucket: string, path: string): Promise<string>;
  remove(storage: StorageBackendName, bucket: string, paths: string[]): Promise<void>;
}

export interface WorkerRequest {
  jobId: string;
  kind: JobKind;
  profile: LoudnessProfile;
  target: { integratedLufs: number; truePeakDb: number };
  input: { url: string };
  outputs: { mp3?: { url: string; contentType: string }; opus?: { url: string; contentType: string } };
  callbackUrl: string;
}

export interface Dispatcher {
  send(req: WorkerRequest): Promise<{ ok: true } | { ok: false; error: string }>;
}

export interface ProcessingDeps {
  store: ProcessingStore;
  storage: StorageAccess;
  dispatcher: Dispatcher;
  callbackUrl: string;
}

export const previewPaths = (creatorId: string, subjectId: string, jobId: string) => ({
  mp3Path: `${creatorId}/previews/${subjectId}/${jobId}.mp3`,
  opusPath: `${creatorId}/previews/${subjectId}/${jobId}.opus`,
});

export type EnqueueResult = { queued: true; jobId: string } | { queued: false; reason: "active" | "gave_up" | "dispatch_failed"; jobId?: string };

export async function enqueue(deps: ProcessingDeps, subject: Subject): Promise<EnqueueResult> {
  const { store, storage, dispatcher } = deps;
  if (await store.activeJob(subject.type, subject.id)) return { queued: false, reason: "active" };
  const attempts = await store.failedAttempts(subject.type, subject.id);
  if (attempts >= MAX_ATTEMPTS) return { queued: false, reason: "gave_up" };

  const id = randomUUID();
  const kind: JobKind = subject.type === "audio_media" ? "preview" : "analyze";
  const outputs: JobOutputs | null = kind === "preview" ? { storage: storage.previewStorage(), bucket: PREVIEW_BUCKET, ...previewPaths(subject.creatorId, subject.id, id) } : null;
  if (!(await store.insertJob({ id, subjectType: subject.type, subjectId: subject.id, creatorId: subject.creatorId, kind, attempts: attempts + 1, outputs }))) {
    return { queued: false, reason: "active" };
  }

  try {
    const target = LOUDNESS_TARGETS[subject.profile];
    const req: WorkerRequest = {
      jobId: id,
      kind,
      profile: subject.profile,
      target: { integratedLufs: target.integratedLufs, truePeakDb: target.truePeakDb },
      input: { url: await storage.inputUrl(subject.input) },
      outputs: outputs
        ? {
            mp3: { url: await storage.uploadUrl(outputs.storage, outputs.bucket, outputs.mp3Path), contentType: "audio/mpeg" },
            opus: { url: await storage.uploadUrl(outputs.storage, outputs.bucket, outputs.opusPath), contentType: "audio/ogg" },
          }
        : {},
      callbackUrl: deps.callbackUrl,
    };
    const sent = await dispatcher.send(req);
    if (!sent.ok) throw new Error(sent.error);
    await store.updateJob(id, { status: "processing", started: true });
    return { queued: true, jobId: id };
  } catch (e) {
    await store.updateJob(id, { status: "failed", error: `Dispatch failed: ${(e as Error).message}`.slice(0, 1000), finished: true });
    return { queued: false, reason: "dispatch_failed", jobId: id };
  }
}

const finite = z.number().finite();
export const callbackSchema = z.object({
  jobId: z.string().uuid(),
  status: z.enum(["done", "failed"]),
  error: z.string().max(4000).optional(),
  result: z
    .object({
      probe: z
        .object({
          formatName: z.string().max(100).optional(),
          codec: z.string().max(100).optional(),
          sampleRate: z.number().int().optional(),
          channels: z.number().int().optional(),
          bitDepth: z.number().int().nullable().optional(),
          durationSeconds: finite.optional(),
        })
        .optional(),
      loudness: z
        .object({
          inputI: finite.min(-99).max(10),
          inputTP: finite.min(-99).max(20).nullable().optional(),
          inputLRA: finite.nullable().optional(),
          outputI: finite.min(-99).max(10).nullable().optional(),
          outputTP: finite.min(-99).max(20).nullable().optional(),
        })
        .optional(),
      peaks: z.array(z.number()).max(2000).optional(),
      outputs: z.record(z.string(), z.object({ bytes: z.number().int().nonnegative() })).optional(),
      warnings: z.array(z.string().max(300)).max(20).optional(),
    })
    .optional(),
});
export type WorkerCallback = z.infer<typeof callbackSchema>;

export type CallbackResult = { ok: true; applied: boolean } | { ok: false; status: 400 | 404; error: string };

const round1 = (n: number) => Math.round(n * 10) / 10;

export async function handleCallback(deps: Pick<ProcessingDeps, "store" | "storage">, raw: unknown): Promise<CallbackResult> {
  const parsed = callbackSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, status: 400, error: "Bad payload" };
  const cb = parsed.data;
  const { store, storage } = deps;
  const job = await store.getJob(cb.jobId);
  if (!job) return { ok: false, status: 404, error: "Unknown job" };
  if (job.status === "done") return { ok: true, applied: false };

  const { peaks: rawPeaks, ...summary } = cb.result ?? {};
  const dropOutputs = async () => {
    if (job.outputs) await storage.remove(job.outputs.storage, job.outputs.bucket, [job.outputs.mp3Path, job.outputs.opusPath]).catch(() => {});
  };
  const fail = async (error: string) => {
    await dropOutputs();
    await store.updateJob(job.id, { status: "failed", error: error.slice(0, 1000), result: summary, finished: true });
    return { ok: true as const, applied: false };
  };

  if (cb.status === "failed") return fail(cb.error || "Processing failed");
  const loud = cb.result?.loudness;
  if (!loud) return fail("Worker returned no loudness measurement");

  if (job.kind === "preview") {
    if (!job.outputs || !cb.result?.outputs?.mp3?.bytes) return fail("Worker returned no MP3 preview");
    const hasOpus = (cb.result.outputs.opus?.bytes ?? 0) > 0;
    const peaks = rawPeaks?.map((p) => Math.round(p));
    const applied = await store.applyPreview(job.subjectId, {
      storage: job.outputs.storage,
      mp3Path: job.outputs.mp3Path,
      opusPath: hasOpus ? job.outputs.opusPath : null,
      lufs: round1(loud.inputI),
      truePeak: loud.inputTP == null ? null : round1(loud.inputTP),
      peaks: isValidPeaks(peaks) ? peaks : null,
    });
    if (!applied) return fail("The audio was removed before processing finished");
    if (!hasOpus) await storage.remove(job.outputs.storage, job.outputs.bucket, [job.outputs.opusPath]).catch(() => {});
    if (applied.previous?.paths.length) await storage.remove(applied.previous.storage, PREVIEW_BUCKET, applied.previous.paths).catch(() => {});
  } else {
    const ok = await store.applyAnalysis(job.subjectId, { lufs: round1(loud.inputI), truePeak: loud.inputTP == null ? null : round1(loud.inputTP) });
    if (!ok) return fail("The file was removed before processing finished");
  }
  await store.updateJob(job.id, { status: "done", error: null, result: summary, finished: true });
  return { ok: true, applied: true };
}

export interface BackfillReport {
  timedOut: number;
  queued: number;
  skipped: number;
  failed: number;
}

/** Fails stuck jobs, then queues up to `limit` unprocessed subjects. */
export async function backfill(deps: ProcessingDeps, limit = 25, now = new Date()): Promise<BackfillReport> {
  const report: BackfillReport = { timedOut: 0, queued: 0, skipped: 0, failed: 0 };
  for (const job of await deps.store.stale(new Date(now.getTime() - STALE_AFTER_MS))) {
    await deps.store.updateJob(job.id, { status: "failed", error: "Timed out waiting for the worker", finished: true });
    report.timedOut++;
  }
  for (const subject of await deps.store.unprocessed(Math.max(1, Math.min(100, limit)))) {
    const r = await enqueue(deps, subject);
    if (r.queued) report.queued++;
    else if (r.reason === "dispatch_failed") report.failed++;
    else report.skipped++;
  }
  return report;
}
