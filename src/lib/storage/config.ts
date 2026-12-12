/**
 * Object storage selection (env-gated, off by default).
 *
 *   STORAGE_BACKEND=r2   new pack files (and worker previews, when R2_PUBLIC_URL
 *                        is set) go to Cloudflare R2. Anything else, or unset:
 *                        Supabase Storage, exactly as before.
 *   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET
 *                        R2 credentials. With these set, files already on R2
 *                        stay readable and /admin/storage can copy Supabase
 *                        files over, even while STORAGE_BACKEND is unset.
 *   R2_PUBLIC_URL        optional public origin of the bucket (custom domain or
 *                        r2.dev) for audition previews; pack files stay private.
 *   R2_ENDPOINT          optional S3 endpoint override (tests, other S3 hosts).
 *
 * Every row records where its file lives (pack_files.storage_backend,
 * audio_media.preview_storage), so switching never strands existing files.
 */
import type { S3Config } from "./s3";

export type StorageBackendName = "supabase" | "r2";
export const STORAGE_BACKENDS: readonly StorageBackendName[] = ["supabase", "r2"];

export interface StorageEnv {
  /** Where new files go. */
  active: StorageBackendName;
  /** R2 credentials, when complete. */
  r2: S3Config | null;
  /** Public base URL for previews on R2 (no trailing slash). */
  r2PublicUrl: string | null;
}

const val = (v: string | undefined) => (v?.trim() ? v.trim() : undefined);

export function storageEnv(env: NodeJS.ProcessEnv = process.env): StorageEnv {
  const account = val(env.R2_ACCOUNT_ID);
  const accessKeyId = val(env.R2_ACCESS_KEY_ID);
  const secretAccessKey = val(env.R2_SECRET_ACCESS_KEY);
  const bucket = val(env.R2_BUCKET);
  const endpoint = val(env.R2_ENDPOINT) ?? (account ? `https://${account}.r2.cloudflarestorage.com` : undefined);
  const r2 = accessKeyId && secretAccessKey && bucket && endpoint ? { accessKeyId, secretAccessKey, bucket, endpoint, region: "auto" } : null;
  let r2PublicUrl: string | null = null;
  const pub = val(env.R2_PUBLIC_URL);
  if (pub) {
    try {
      const u = new URL(/^https?:\/\//i.test(pub) ? pub : `https://${pub}`);
      r2PublicUrl = `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
    } catch {
      console.warn("[storage] Ignoring invalid R2_PUBLIC_URL");
    }
  }
  const wantsR2 = val(env.STORAGE_BACKEND)?.toLowerCase() === "r2";
  if (wantsR2 && !r2) console.warn("[storage] STORAGE_BACKEND=r2 but R2 credentials are incomplete; using Supabase Storage");
  return { active: wantsR2 && r2 ? "r2" : "supabase", r2, r2PublicUrl };
}

/** Where worker previews go: R2 only when it is active and publicly served. */
export function previewBackend(env: StorageEnv = storageEnv()): StorageBackendName {
  return env.active === "r2" && env.r2PublicUrl ? "r2" : "supabase";
}

/** R2 object key for a Supabase-style bucket + path (one R2 bucket holds them all). */
export const r2Key = (bucket: string, path: string) => `${bucket}/${path}`;

export const isStorageBackend = (v: unknown): v is StorageBackendName => v === "supabase" || v === "r2";
