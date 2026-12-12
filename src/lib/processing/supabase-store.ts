import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isStorageBackend } from "../storage/config";
import { MAX_ATTEMPTS, profileForCategory, type JobRow, type ProcessingStore, type Subject, type SubjectType } from "./service";

interface Row {
  id: string;
  subject_type: SubjectType;
  subject_id: string;
  creator_id: string;
  kind: JobRow["kind"];
  status: JobRow["status"];
  attempts: number;
  outputs: JobRow["outputs"];
  updated_at: string;
}
const toJob = (r: Row): JobRow => ({
  id: r.id,
  subjectType: r.subject_type,
  subjectId: r.subject_id,
  creatorId: r.creator_id,
  kind: r.kind,
  status: r.status,
  attempts: r.attempts,
  outputs: r.outputs,
  updatedAt: r.updated_at,
});
const JOB_COLUMNS = "id, subject_type, subject_id, creator_id, kind, status, attempts, outputs, updated_at";

async function audioSubjects(admin: SupabaseClient, ids: string[] | null, limit: number): Promise<Subject[]> {
  let q = admin
    .from("audio_media")
    .select("id, bucket, storage_path, variant, project:projects!inner ( creator_id, category )")
    .in("variant", ["primary", "comparison_a", "comparison_b"]);
  q = ids ? q.in("id", ids) : q.is("preview_mp3_path", null).order("created_at", { ascending: false }).limit(limit);
  const { data, error } = await q;
  if (error) throw new Error(`audio_media read failed: ${error.message}`);
  return (data ?? []).map((r) => {
    const p = r.project as unknown as { creator_id: string; category: string };
    return {
      type: "audio_media" as const,
      id: r.id as string,
      creatorId: p.creator_id,
      profile: profileForCategory(p.category),
      input: { storage: "supabase" as const, bucket: (r.bucket as string | null) ?? "project-audio", path: r.storage_path as string },
    };
  });
}

async function packSubjects(admin: SupabaseClient, ids: string[] | null, limit: number): Promise<Subject[]> {
  let q = admin.from("pack_files").select("id, creator_id, storage_path, storage_backend, loopable");
  q = ids ? q.in("id", ids) : q.is("integrated_lufs", null).order("created_at", { ascending: false }).limit(limit);
  const { data, error } = await q;
  if (error) throw new Error(`pack_files read failed: ${error.message}`);
  return (data ?? []).map((r) => ({
    type: "pack_file" as const,
    id: r.id as string,
    creatorId: r.creator_id as string,
    profile: r.loopable ? ("bed" as const) : ("sfx" as const),
    input: { storage: isStorageBackend(r.storage_backend) ? r.storage_backend : "supabase", bucket: "pack-files", path: r.storage_path as string },
  }));
}


/** processing_jobs + subject rows through the secret-key client (no client can write these). */
export function createSupabaseProcessingStore(admin: SupabaseClient): ProcessingStore {
  const jobs = () => admin.from("processing_jobs");

  /** Drops subjects with an active job or that already failed MAX_ATTEMPTS times. */
  async function eligible(subjects: Subject[]): Promise<Subject[]> {
    if (!subjects.length) return [];
    const { data, error } = await jobs().select("subject_id, status").in("subject_id", subjects.map((s) => s.id));
    if (error) throw new Error(`processing_jobs read failed: ${error.message}`);
    const active = new Set<string>();
    const failed = new Map<string, number>();
    for (const j of data ?? []) {
      if (j.status === "queued" || j.status === "processing") active.add(j.subject_id as string);
      if (j.status === "failed") failed.set(j.subject_id as string, (failed.get(j.subject_id as string) ?? 0) + 1);
    }
    return subjects.filter((s) => !active.has(s.id) && (failed.get(s.id) ?? 0) < MAX_ATTEMPTS);
  }

  return {
    async activeJob(type, id) {
      const { data } = await jobs().select(JOB_COLUMNS).eq("subject_type", type).eq("subject_id", id).in("status", ["queued", "processing"]).maybeSingle();
      return data ? toJob(data as Row) : null;
    },
    async failedAttempts(type, id) {
      const { count } = await jobs().select("id", { count: "exact", head: true }).eq("subject_type", type).eq("subject_id", id).eq("status", "failed");
      return count ?? 0;
    },
    async insertJob(j) {
      const { error } = await jobs().insert({
        id: j.id,
        subject_type: j.subjectType,
        subject_id: j.subjectId,
        creator_id: j.creatorId,
        kind: j.kind,
        attempts: Math.min(10, j.attempts),
        outputs: j.outputs,
      });
      if (error) {
        if (error.code === "23505") return false;
        throw new Error(`processing_jobs insert failed: ${error.message}`);
      }
      return true;
    },
    async updateJob(id, patch) {
      const now = new Date().toISOString();
      const row: Record<string, unknown> = { status: patch.status };
      if (patch.error !== undefined) row.error = patch.error;
      if (patch.result !== undefined) row.result = patch.result;
      if (patch.started) row.started_at = now;
      if (patch.finished) row.finished_at = now;
      const { error } = await jobs().update(row).eq("id", id);
      if (error) throw new Error(`processing_jobs update failed: ${error.message}`);
    },
    async getJob(id) {
      const { data } = await jobs().select(JOB_COLUMNS).eq("id", id).maybeSingle();
      return data ? toJob(data as Row) : null;
    },
    async applyPreview(subjectId, v) {
      const { data: before } = await admin.from("audio_media").select("preview_mp3_path, preview_opus_path, preview_storage").eq("id", subjectId).maybeSingle();
      if (!before) return null;
      const patch: Record<string, unknown> = {
        preview_mp3_path: v.mp3Path,
        preview_opus_path: v.opusPath,
        preview_storage: v.storage,
        integrated_lufs: v.lufs,
        true_peak_db: v.truePeak,
        processed_at: new Date().toISOString(),
      };
      if (v.peaks) patch.waveform_peaks = v.peaks;
      const { data, error } = await admin.from("audio_media").update(patch).eq("id", subjectId).select("id").maybeSingle();
      if (error) throw new Error(`audio_media update failed: ${error.message}`);
      if (!data) return null;
      const prevPaths = [before.preview_mp3_path, before.preview_opus_path].filter((p): p is string => !!p && p !== v.mp3Path && p !== v.opusPath);
      return { previous: prevPaths.length && isStorageBackend(before.preview_storage) ? { storage: before.preview_storage, paths: prevPaths } : null };
    },
    async applyAnalysis(subjectId, v) {
      const { data, error } = await admin
        .from("pack_files")
        .update({ integrated_lufs: v.lufs, true_peak_db: v.truePeak })
        .eq("id", subjectId)
        .select("id")
        .maybeSingle();
      if (error) throw new Error(`pack_files update failed: ${error.message}`);
      return !!data;
    },
    async unprocessed(limit) {
      // Over-fetch, then drop subjects that are busy or gave up.
      const audio = await eligible(await audioSubjects(admin, null, limit * 3));
      const packs = audio.length >= limit ? [] : await eligible(await packSubjects(admin, null, limit * 3));
      return [...audio, ...packs].slice(0, limit);
    },
    async stale(before) {
      const { data } = await jobs().select(JOB_COLUMNS).in("status", ["queued", "processing"]).lt("updated_at", before.toISOString()).limit(200);
      return ((data ?? []) as Row[]).map(toJob);
    },
  };
}

/** Subjects by id (right after publish / upload). */
export async function subjectsFor(admin: SupabaseClient, type: SubjectType, ids: string[]): Promise<Subject[]> {
  if (!ids.length) return [];
  return type === "audio_media" ? audioSubjects(admin, ids, ids.length) : packSubjects(admin, ids, ids.length);
}
