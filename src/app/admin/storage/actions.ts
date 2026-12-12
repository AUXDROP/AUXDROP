"use server";

import { revalidatePath } from "next/cache";
import { getAdminContext } from "@/lib/moderation/backend-for-user";
import { getBackendMode } from "@/lib/backend";
import { migrateNextBatch } from "@/lib/storage/migrate-supabase";
import { runBackfill } from "@/lib/processing/runtime";

export type StorageActionResult = { ok: boolean; message: string };

/** Copies the next batch of Supabase files to R2 (admins only; never deletes the originals). */
export async function migrateBatchAction(): Promise<StorageActionResult> {
  if (!(await getAdminContext())) return { ok: false, message: "Admins only." };
  if (getBackendMode() !== "supabase") return { ok: false, message: "Storage migration needs Supabase." };
  try {
    const r = await migrateNextBatch(10);
    if ("error" in r) return { ok: false, message: r.error };
    revalidatePath("/admin/storage");
    if (r.moved === 0 && r.failed === 0) return { ok: true, message: "Nothing left to copy." };
    return { ok: r.failed === 0, message: `Copied ${r.moved} to R2${r.failed ? `, ${r.failed} failed: ${r.errors.join("; ")}` : ""}.` };
  } catch (e) {
    console.error("[admin] storage migration failed:", (e as Error).message);
    return { ok: false, message: "The copy failed. Nothing was changed; try again." };
  }
}

/** Times out stuck jobs and queues unprocessed audio for the FFmpeg worker. */
export async function backfillAction(): Promise<StorageActionResult> {
  if (!(await getAdminContext())) return { ok: false, message: "Admins only." };
  try {
    const r = await runBackfill(25);
    if (!r) return { ok: false, message: "The worker isn't configured (PROCESSING_WORKER_URL, PROCESSING_SECRET)." };
    revalidatePath("/admin/storage");
    return { ok: r.failed === 0, message: `Queued ${r.queued}, skipped ${r.skipped}, dispatch failed ${r.failed}, timed out ${r.timedOut}.` };
  } catch (e) {
    console.error("[admin] processing backfill failed:", (e as Error).message);
    return { ok: false, message: "Couldn't queue jobs. Is the storage migration applied?" };
  }
}
