import "server-only";
import { createSupabaseAdminClient } from "../supabase/admin";
import { storageEnv } from "./config";
import { migrateBatch, type MigrationItem, type MigrationReport } from "./migrate";
import { createSupabaseStore, objectStore } from "./objects";

export interface StorageOverview {
  active: "supabase" | "r2";
  r2Configured: boolean;
  r2PublicUrl: boolean;
  packFiles: { supabase: number; r2: number } | null;
  previews: { supabase: number; r2: number } | null;
  jobs: Record<string, number> | null;
}

async function count(table: string, column: string, value: string): Promise<number | null> {
  const { count: n, error } = await createSupabaseAdminClient().from(table).select("id", { count: "exact", head: true }).eq(column, value);
  return error ? null : (n ?? 0);
}

/** Counts for /admin/storage (nulls before the migration is applied). */
export async function storageOverview(): Promise<StorageOverview> {
  const env = storageEnv();
  const [ps, pr, vs, vr] = await Promise.all([
    count("pack_files", "storage_backend", "supabase"),
    count("pack_files", "storage_backend", "r2"),
    count("audio_media", "preview_storage", "supabase"),
    count("audio_media", "preview_storage", "r2"),
  ]);
  let jobs: Record<string, number> | null = {};
  for (const status of ["queued", "processing", "done", "failed"]) {
    const n = await count("processing_jobs", "status", status);
    if (n === null) {
      jobs = null;
      break;
    }
    jobs[status] = n;
  }
  return {
    active: env.active,
    r2Configured: !!env.r2,
    r2PublicUrl: !!env.r2PublicUrl,
    packFiles: ps === null || pr === null ? null : { supabase: ps, r2: pr },
    previews: vs === null || vr === null ? null : { supabase: vs, r2: vr },
    jobs,
  };
}

/** Copies the next `limit` Supabase-stored pack files (then previews) to R2. */
export async function migrateNextBatch(limit = 10): Promise<MigrationReport | { error: string }> {
  const env = storageEnv();
  if (!env.r2) return { error: "R2 isn't configured." };
  const admin = createSupabaseAdminClient();
  const items: MigrationItem[] = [];

  const { data: files, error } = await admin.from("pack_files").select("id, storage_path, file_size_bytes").eq("storage_backend", "supabase").order("created_at").limit(limit);
  if (error) return { error: "Apply the storage migration first." };
  for (const f of files ?? []) {
    items.push({ table: "pack_files", id: f.id as string, bucket: "pack-files", objects: [{ path: f.storage_path as string, contentType: "audio/wav", expectedSize: Number(f.file_size_bytes) }] });
  }
  // Previews only when R2 serves them publicly; otherwise they'd stop playing from R2.
  if (env.r2PublicUrl && items.length < limit) {
    const { data: previews } = await admin
      .from("audio_media")
      .select("id, preview_mp3_path, preview_opus_path")
      .eq("preview_storage", "supabase")
      .order("created_at")
      .limit(limit - items.length);
    for (const p of previews ?? []) {
      const objects = [{ path: p.preview_mp3_path as string, contentType: "audio/mpeg" }];
      if (p.preview_opus_path) objects.push({ path: p.preview_opus_path as string, contentType: "audio/ogg" });
      items.push({ table: "audio_media", id: p.id as string, bucket: "project-audio", objects });
    }
  }

  return migrateBatch(items, createSupabaseStore(), objectStore("r2", env), async (item) => {
    const q =
      item.table === "pack_files"
        ? admin.from("pack_files").update({ storage_backend: "r2" }).eq("id", item.id).eq("storage_backend", "supabase")
        : admin.from("audio_media").update({ preview_storage: "r2" }).eq("id", item.id).eq("preview_storage", "supabase");
    const { data, error: e } = await q.select("id").maybeSingle();
    return !e && !!data;
  });
}
