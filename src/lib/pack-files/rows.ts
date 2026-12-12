import type { PackFile } from "../types";
import { isStorageBackend, type StorageBackendName } from "../storage/config";

/** `*` so reads keep working before and after migration 20261217000000 (bpm, musical_key, tags). */
export const PACK_FILE_COLUMNS = "*";

export interface PackFileRow {
  id: string;
  pack_id: string;
  storage_path: string;
  original_name: string;
  display_name: string;
  folder: string;
  ucs_cat_id: string | null;
  file_size_bytes: number | string;
  duration_seconds: number | string;
  sample_rate_hz: number;
  bit_depth: number;
  channels: number;
  loopable: boolean;
  loop_start_sample: number | string | null;
  loop_end_sample: number | string | null;
  sort_order: number;
  bpm?: number | null;
  musical_key?: string | null;
  tags?: string[] | null;
  /** Migration 20261218500000; absent before it (= supabase). */
  storage_backend?: string | null;
  integrated_lufs?: number | string | null;
}

const num = (v: number | string | null) => (v === null ? null : Number(v));

export function rowToPackFile(r: PackFileRow): PackFile & { storagePath: string; storageBackend: StorageBackendName } {
  return {
    id: r.id,
    storageBackend: isStorageBackend(r.storage_backend) ? r.storage_backend : "supabase",
    packId: r.pack_id,
    storagePath: r.storage_path,
    originalName: r.original_name,
    displayName: r.display_name,
    folder: r.folder,
    ucsCatId: r.ucs_cat_id,
    fileSizeBytes: Number(r.file_size_bytes),
    durationSeconds: Number(r.duration_seconds),
    sampleRateHz: r.sample_rate_hz,
    bitDepth: r.bit_depth,
    channels: r.channels,
    loopable: r.loopable,
    loopStartSample: num(r.loop_start_sample),
    loopEndSample: num(r.loop_end_sample),
    sortOrder: r.sort_order,
    bpm: r.bpm ?? null,
    musicalKey: r.musical_key ?? null,
    tags: r.tags ?? [],
  };
}
