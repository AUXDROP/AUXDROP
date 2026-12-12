/**
 * Copies files from Supabase Storage to R2 without losing any: each object is
 * read, written to R2, read back (HEAD) and size-checked, and only then is the
 * row flipped to 'r2'. The Supabase copy is never deleted, so a failed or
 * partial run changes nothing that was working. Re-running skips moved rows.
 */
import type { ObjectStore } from "./objects";

export interface MigrationItem {
  table: "pack_files" | "audio_media";
  id: string;
  bucket: string;
  /** Every object the row points at (a pack WAV, or a preview MP3 + Opus). */
  objects: { path: string; contentType: string; expectedSize?: number }[];
}

export interface MigrationReport {
  moved: number;
  failed: number;
  errors: string[];
}

export async function migrateBatch(
  items: MigrationItem[],
  from: ObjectStore,
  to: ObjectStore,
  markMoved: (item: MigrationItem) => Promise<boolean>,
): Promise<MigrationReport> {
  const report: MigrationReport = { moved: 0, failed: 0, errors: [] };
  for (const item of items) {
    try {
      for (const o of item.objects) {
        const bytes = await from.read(item.bucket, o.path);
        if (o.expectedSize !== undefined && bytes.length !== o.expectedSize) {
          throw new Error(`size ${bytes.length} differs from the recorded ${o.expectedSize}`);
        }
        await to.put(item.bucket, o.path, bytes, o.contentType);
        const st = await to.stat(item.bucket, o.path);
        if (!st || st.size !== bytes.length) throw new Error("R2 copy did not verify");
      }
      if (!(await markMoved(item))) throw new Error("row changed or was removed");
      report.moved++;
    } catch (e) {
      report.failed++;
      if (report.errors.length < 10) report.errors.push(`${item.table} ${item.id}: ${(e as Error).message}`);
    }
  }
  return report;
}
