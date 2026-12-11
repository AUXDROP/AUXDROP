import type { PackFile } from "../types";

export const PACK_FILE_COLUMNS =
  "id, pack_id, storage_path, original_name, display_name, folder, ucs_cat_id, file_size_bytes, duration_seconds, sample_rate_hz, bit_depth, channels, loopable, loop_start_sample, loop_end_sample, sort_order";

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
}

const num = (v: number | string | null) => (v === null ? null : Number(v));

export function rowToPackFile(r: PackFileRow): PackFile & { storagePath: string } {
  return {
    id: r.id,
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
  };
}
