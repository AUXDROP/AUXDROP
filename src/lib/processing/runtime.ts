import "server-only";
import { getBackendMode, hasSupabaseSecretKey } from "../backend";
import { getSiteUrl } from "../env";
import { createSupabaseAdminClient } from "../supabase/admin";
import { objectStore } from "../storage/objects";
import { previewBackend, storageEnv } from "../storage/config";
import { processingEnv, type ProcessingEnv } from "./config";
import { SIGNATURE_HEADER, signBody } from "./signature";
import { backfill, enqueue, type Dispatcher, type ProcessingDeps, type StorageAccess, type SubjectType } from "./service";
import { createSupabaseProcessingStore, subjectsFor } from "./supabase-store";

/** HTTP dispatcher: POST <worker>/jobs, signed. The worker answers 202 and calls back later. */
export function createHttpDispatcher(cfg: ProcessingEnv, fetchImpl: typeof fetch = fetch): Dispatcher {
  return {
    async send(req) {
      const body = JSON.stringify(req);
      try {
        const res = await fetchImpl(`${cfg.workerUrl}/jobs`, {
          method: "POST",
          headers: { "content-type": "application/json", [SIGNATURE_HEADER]: signBody(body, cfg.secret) },
          body,
          signal: AbortSignal.timeout(10_000),
          cache: "no-store",
        });
        if (res.status === 202 || res.ok) return { ok: true };
        return { ok: false, error: `Worker answered ${res.status}` };
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
    },
  };
}

export function createStorageAccess(): StorageAccess {
  const env = storageEnv();
  return {
    previewStorage: () => previewBackend(env),
    // Long enough for a queued job to start (Supabase signed upload URLs last 2 hours regardless).
    inputUrl: async (input) => {
      const url = await objectStore(input.storage, env).signedUrl(input.bucket, input.path, 6 * 3600);
      if (!url) throw new Error("Could not sign the input file");
      return url;
    },
    uploadUrl: async (storage, bucket, path) => (await objectStore(storage, env).uploadTarget(bucket, path, 6 * 3600)).uploadUrl,
    remove: (storage, bucket, paths) => objectStore(storage, env).remove(bucket, paths),
  };
}

/** Everything the processing rules need, or null when the worker isn't configured (the default). */
export function processingDeps(): ProcessingDeps | null {
  const cfg = processingEnv();
  if (!cfg || getBackendMode() !== "supabase" || !hasSupabaseSecretKey()) return null;
  return {
    store: createSupabaseProcessingStore(createSupabaseAdminClient()),
    storage: createStorageAccess(),
    dispatcher: createHttpDispatcher(cfg),
    callbackUrl: `${getSiteUrl()}/api/processing/callback`,
  };
}

export const processingEnabled = () => processingDeps() !== null;

/**
 * Queues processing for new rows. Never throws: a failure here must not fail
 * a publish or upload (the backfill picks up anything missed).
 */
export async function queueProcessing(type: SubjectType, ids: string[]): Promise<void> {
  const deps = processingDeps();
  if (!deps || !ids.length) return;
  try {
    for (const s of await subjectsFor(createSupabaseAdminClient(), type, ids)) await enqueue(deps, s);
  } catch (e) {
    console.error("[processing] queue failed:", (e as Error).message);
  }
}

/** Queues the playable audio of a project the user just published (by slug). */
export async function queueProjectProcessing(slug: string): Promise<void> {
  if (!processingDeps()) return;
  try {
    const admin = createSupabaseAdminClient();
    const { data } = await admin.from("projects").select("id, audio:audio_media ( id )").eq("slug", slug).maybeSingle();
    const ids = ((data?.audio ?? []) as { id: string }[]).map((a) => a.id);
    await queueProcessing("audio_media", ids);
  } catch (e) {
    console.error("[processing] project queue failed:", (e as Error).message);
  }
}

export async function runBackfill(limit?: number) {
  const deps = processingDeps();
  if (!deps) return null;
  return backfill(deps, limit);
}

/** Queues loudness analysis for a pack's files that don't have it yet. */
export async function queuePackProcessing(packId: string): Promise<void> {
  if (!processingDeps()) return;
  try {
    const admin = createSupabaseAdminClient();
    const { data } = await admin.from("pack_files").select("id").eq("pack_id", packId).is("integrated_lufs", null).limit(200);
    await queueProcessing("pack_file", ((data ?? []) as { id: string }[]).map((r) => r.id));
  } catch (e) {
    console.error("[processing] pack queue failed:", (e as Error).message);
  }
}
