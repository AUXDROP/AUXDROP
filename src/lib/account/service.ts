import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBackendMode, hasSupabaseSecretKey } from "../backend";
import { createSupabaseAdminClient } from "../supabase/admin";
import { createSupabaseServerClient } from "../supabase/server";
import { storageEnv } from "../storage/config";
import { listR2, objectStore } from "../storage/objects";
import { deleteLocalAccount, exportLocalData } from "./local";

/** Everything AUXDROP stores about the user, as JSON (GDPR/CCPA-style export). */
export async function exportMyData(userId: string): Promise<unknown | null> {
  const mode = getBackendMode();
  if (mode === "local") return exportLocalData(userId);
  if (mode !== "supabase") return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = (await supabase?.rpc("export_my_data")) ?? { data: null, error: null };
  if (error) throw new Error(error.message);
  // AUXDROP Studio rows (migration 20261219400000); skipped before that migration is applied.
  const studio = await supabase?.rpc("export_my_studio_data");
  if (studio && !studio.error && data && typeof data === "object") return { ...(data as object), studio: studio.data };
  return data;
}

/** Lists every object under a folder, recursing into sub-folders. */
async function listAll(admin: SupabaseClient, bucket: string, prefix: string): Promise<string[]> {
  const out: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: 1000, offset });
    if (error || !data?.length) break;
    for (const item of data) {
      const full = `${prefix}/${item.name}`;
      if (item.id === null) out.push(...(await listAll(admin, bucket, full)));
      else out.push(full);
    }
    if (data.length < 1000) break;
  }
  return out;
}

/**
 * Deletes the account: Storage objects first (secret-key client), then
 * delete_my_account() as the user, which cascades all rows. Signs out.
 */
export async function deleteMyAccount(userId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const mode = getBackendMode();
  if (mode === "local") return deleteLocalAccount(userId) ? { ok: true } : { ok: false, error: "Account not found." };
  if (mode !== "supabase") return { ok: false, error: "Accounts aren't connected on this deployment." };
  if (!hasSupabaseSecretKey()) return { ok: false, error: "Account deletion needs SUPABASE_SECRET_KEY on the server." };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, error: "Supabase is not configured." };
  const admin = createSupabaseAdminClient();

  const { data: subs } = await supabase.from("challenge_submissions").select("audio_storage_path").eq("creator_id", userId);
  const buckets: [string, string[]][] = [
    ["project-artwork", await listAll(admin, "project-artwork", userId)],
    ["project-audio", await listAll(admin, "project-audio", userId)],
    ["challenge-audio", (subs ?? []).map((s) => s.audio_storage_path as string)],
    ["pack-files", await listAll(admin, "pack-files", userId)],
  ];
  for (const [bucket, paths] of buckets) {
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await admin.storage.from(bucket).remove(paths.slice(i, i + 100));
      if (error) return { ok: false, error: "Couldn't remove your files. Nothing was deleted; please try again." };
    }
  }
  // Files on Cloudflare R2 (pack files, audition previews), when R2 is configured.
  const env = storageEnv();
  if (env.r2) {
    try {
      const r2 = objectStore("r2", env);
      for (const bucket of ["pack-files", "project-audio"]) await r2.remove(bucket, await listR2(bucket, `${userId}/`, env));
    } catch (e) {
      console.error("[account] R2 cleanup failed:", (e as Error).message);
      return { ok: false, error: "Couldn't remove your files. Nothing was deleted; please try again." };
    }
  }

  const { error } = await supabase.rpc("delete_my_account");
  if (error) {
    console.error("[account] delete_my_account failed:", error.message);
    return { ok: false, error: "Couldn't delete your account. Please try again." };
  }
  await supabase.auth.signOut();
  return { ok: true };
}
