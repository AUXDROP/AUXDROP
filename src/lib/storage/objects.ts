import "server-only";
import { createSupabaseAdminClient } from "../supabase/admin";
import type { RangeReader } from "../validation/audio-metadata";
import { r2Key, storageEnv, type StorageBackendName, type StorageEnv } from "./config";
import { createS3Client, type S3Client } from "./s3";
import { uriEncode } from "./sigv4";

/**
 * One interface over Supabase Storage and Cloudflare R2. Callers pass the
 * Supabase-style bucket + path everywhere; on R2 the key is `<bucket>/<path>`
 * in the single R2_BUCKET.
 */
export interface ObjectStore {
  name: StorageBackendName;
  /** Signed upload target. `token` is set for Supabase (supabase-js uploadToSignedUrl); `uploadUrl` takes a plain PUT. */
  uploadTarget(bucket: string, path: string, expiresIn?: number): Promise<{ uploadUrl: string; token?: string }>;
  stat(bucket: string, path: string): Promise<{ size: number; contentType: string | null } | null>;
  reader(bucket: string, path: string): RangeReader;
  read(bucket: string, path: string): Promise<Uint8Array>;
  put(bucket: string, path: string, body: Uint8Array, contentType: string): Promise<void>;
  signedUrl(bucket: string, path: string, expiresIn: number, downloadName?: string): Promise<string | null>;
  /** Public URL for files in public buckets (null where there is none). */
  publicUrl(bucket: string, path: string): string | null;
  remove(bucket: string, paths: string[]): Promise<void>;
}

export function createR2Store(client: S3Client, publicBase: string | null): ObjectStore {
  return {
    name: "r2",
    async uploadTarget(bucket, path, expiresIn = 2 * 3600) {
      return { uploadUrl: client.presignPut(r2Key(bucket, path), expiresIn) };
    },
    stat: (bucket, path) => client.head(r2Key(bucket, path)),
    reader: (bucket, path) => (start, end) => client.getRange(r2Key(bucket, path), start, end),
    read: (bucket, path) => client.get(r2Key(bucket, path)),
    put: (bucket, path, body, type) => client.put(r2Key(bucket, path), body, type),
    async signedUrl(bucket, path, expiresIn, downloadName) {
      return client.presignGet(r2Key(bucket, path), expiresIn, downloadName);
    },
    publicUrl: (bucket, path) => (publicBase ? `${publicBase}/${uriEncode(r2Key(bucket, path), true)}` : null),
    async remove(bucket, paths) {
      for (const p of paths) await client.delete(r2Key(bucket, p));
    },
  };
}

export function createSupabaseStore(): ObjectStore {
  const admin = createSupabaseAdminClient();
  const from = (b: string) => admin.storage.from(b);
  return {
    name: "supabase",
    async uploadTarget(bucket, path) {
      const { data, error } = await from(bucket).createSignedUploadUrl(path, { upsert: true });
      if (error || !data) throw new Error(`Could not create upload URL: ${error?.message}`);
      return { uploadUrl: data.signedUrl, token: data.token };
    },
    async stat(bucket, path) {
      const { data, error } = await from(bucket).info(path);
      if (error || !data) return null;
      const info = data as { size?: number; contentType?: string };
      return { size: Number(info.size ?? 0), contentType: info.contentType ?? null };
    },
    reader: (bucket, path) => async (start, end) => {
      if (end <= start) return new Uint8Array();
      const { data, error } = await from(bucket).createSignedUrl(path, 120);
      if (error || !data) throw new Error(`Signed URL failed: ${error?.message}`);
      const res = await fetch(data.signedUrl, { headers: { Range: `bytes=${start}-${end - 1}` }, cache: "no-store" });
      if (!res.ok) throw new Error(`Storage read failed: ${res.status}`);
      const buf = new Uint8Array(await res.arrayBuffer());
      return res.status === 206 ? buf : buf.subarray(start, end);
    },
    async read(bucket, path) {
      const { data, error } = await from(bucket).download(path);
      if (error || !data) throw new Error(`Download failed: ${error?.message}`);
      return new Uint8Array(await data.arrayBuffer());
    },
    async put(bucket, path, body, contentType) {
      const { error } = await from(bucket).upload(path, body, { contentType, upsert: true });
      if (error) throw new Error(`Upload failed: ${error.message}`);
    },
    async signedUrl(bucket, path, expiresIn, downloadName) {
      const { data } = await from(bucket).createSignedUrl(path, expiresIn, downloadName ? { download: downloadName } : undefined);
      return data?.signedUrl ?? null;
    },
    publicUrl: (bucket, path) => from(bucket).getPublicUrl(path).data.publicUrl,
    async remove(bucket, paths) {
      for (let i = 0; i < paths.length; i += 100) {
        const { error } = await from(bucket).remove(paths.slice(i, i + 100));
        if (error) throw new Error(`Remove failed: ${error.message}`);
      }
    },
  };
}

/** The store for a backend name. R2 throws when its credentials are missing. */
export function objectStore(name: StorageBackendName, env: StorageEnv = storageEnv()): ObjectStore {
  if (name === "r2") {
    if (!env.r2) throw new Error("R2 is not configured (R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_ACCOUNT_ID)");
    return createR2Store(createS3Client(env.r2), env.r2PublicUrl);
  }
  return createSupabaseStore();
}

/** Where new files go. */
export const activeObjectStore = (env: StorageEnv = storageEnv()) => objectStore(env.active, env);

/** Every R2 key under `<bucket>/<prefix>` (account deletion). Empty when R2 isn't configured. */
export async function listR2(bucket: string, prefix: string, env: StorageEnv = storageEnv()): Promise<string[]> {
  if (!env.r2) return [];
  const client = createS3Client(env.r2);
  const keys = await client.list(r2Key(bucket, prefix));
  return keys.map((k) => k.slice(bucket.length + 1));
}
