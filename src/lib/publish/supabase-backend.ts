import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "../supabase/admin";
import { limiter } from "../rate-limit";
import { publicStorageUrl } from "../storage-url";
import type { RangeReader } from "../validation/audio-metadata";
import { friendlyDbError, type PublishBackend } from "./service";
import { friendlyEntryError } from "../challenges/service";

/**
 * Supabase PublishBackend.
 * - Row writes use the signed-in user's client, so RLS + triggers apply.
 * - Signed upload URLs, object stats, and cleanup use the secret-key client
 *   (direct client inserts into the buckets are disabled by the migration).
 */
export function createSupabasePublishBackend(userClient: SupabaseClient, userId: string): PublishBackend {
  const admin = createSupabaseAdminClient();

  const reader =
    (bucket: string, path: string): RangeReader =>
    async (start, end) => {
      if (end <= start) return new Uint8Array();
      const res = await fetch(publicStorageUrl(bucket, path), {
        headers: { Range: `bytes=${start}-${end - 1}` },
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`Storage read failed: ${res.status}`);
      const buf = new Uint8Array(await res.arrayBuffer());
      // Servers that ignore Range return the whole object.
      return res.status === 206 ? buf : buf.subarray(start, end);
    };

  return {
    userId,
    checkRateLimit: () => limiter("upload").check(`upload:${userId}`).allowed,
    async logUploads(entries) {
      const { error } = await userClient
        .from("upload_log")
        .insert(entries.map((e) => ({ user_id: userId, bucket: e.bucket, path: e.path })));
      if (error) {
        return {
          ok: false,
          error: /Rate limit/i.test(error.message)
            ? "You've hit the hourly upload limit. Try again later."
            : "Couldn't start the upload. Please try again.",
        };
      }
      return { ok: true };
    },
    async createUploadTargets(entries) {
      return Promise.all(
        entries.map(async (e) => {
          const { data, error } = await admin.storage.from(e.bucket).createSignedUploadUrl(e.path, { upsert: true });
          if (error || !data) throw new Error(`Could not create upload URL: ${error?.message}`);
          return { ...e, token: data.token };
        }),
      );
    },
    async stat(bucket, path) {
      const { data, error } = await admin.storage.from(bucket).info(path);
      if (error || !data) return null;
      const info = data as { size?: number; contentType?: string };
      return { size: Number(info.size ?? 0), contentType: info.contentType ?? null };
    },
    reader,
    async remove(bucket, paths) {
      if (paths.length) await admin.storage.from(bucket).remove(paths);
    },
    async slugTaken(slug) {
      const { count } = await admin.from("projects").select("id", { count: "exact", head: true }).eq("slug", slug);
      return (count ?? 0) > 0;
    },
    async insertProject(row) {
      const { data, error } = await userClient.rpc("publish_project", { p: row });
      if (error) {
        console.error("[publish] publish_project failed:", error.message);
        return { ok: false, error: friendlyDbError(error.message, error.code) };
      }
      return { ok: true, slug: (data as { slug: string }).slug };
    },

    // ---- Slice 3: challenge entries, promotion, profile (all as the user, so RLS + triggers apply)
    checkSubmissionRateLimit: () => limiter("submission").check(`submission:${userId}`).allowed,
    async getChallenge(challengeId) {
      const { data } = await userClient
        .from("challenges")
        .select("id, starts_at, ends_at, allow_portfolio_promotion")
        .eq("id", challengeId)
        .maybeSingle();
      return data
        ? { id: data.id, startsAt: data.starts_at, endsAt: data.ends_at, allowPortfolioPromotion: data.allow_portfolio_promotion }
        : null;
    },
    async findOwnSubmission(by) {
      let q = userClient
        .from("challenge_submissions")
        .select("id, challenge_id, audio_storage_path, promoted_project_id")
        .eq("creator_id", userId);
      q = "id" in by ? q.eq("id", by.id) : q.eq("challenge_id", by.challengeId);
      const { data } = await q.maybeSingle();
      return data
        ? { id: data.id, challengeId: data.challenge_id, audioStoragePath: data.audio_storage_path, promotedProjectId: data.promoted_project_id }
        : null;
    },
    async insertSubmission(row) {
      const { data, error } = await userClient
        .from("challenge_submissions")
        .insert({ ...row, creator_id: userId })
        .select("id")
        .single();
      if (error || !data) {
        console.error("[challenge] entry insert failed:", error?.message);
        return { ok: false, error: friendlyEntryError(error?.message, error?.code) };
      }
      return { ok: true, id: data.id };
    },
    async withdrawSubmission(id) {
      const { data, error } = await userClient
        .from("challenge_submissions")
        .delete()
        .eq("id", id)
        .eq("creator_id", userId)
        .select("audio_storage_path");
      if (error || !data?.length) return { ok: false, error: "This entry can't be withdrawn." };
      return { ok: true, path: data[0]!.audio_storage_path as string };
    },
    async promoteSubmission(row) {
      const { data, error } = await userClient.rpc("promote_challenge_entry", { p: row });
      if (error) {
        console.error("[challenge] promote_challenge_entry failed:", error.message);
        return { ok: false, error: friendlyEntryError(error.message, error.code) };
      }
      return { ok: true, slug: (data as { slug: string }).slug };
    },
    async updateProfile(row) {
      const { data: before } = await userClient.from("profiles").select("avatar_url, banner_url").eq("id", userId).maybeSingle();
      let { error } = await userClient.from("profiles").update(row).eq("id", userId);
      // Before migration 20261217000000 is applied the column doesn't exist: save the rest.
      if (error && /hourly_rate_usd/.test(error.message) && row.hourly_rate_usd === null) {
        const { hourly_rate_usd: _skip, ...rest } = row;
        void _skip;
        ({ error } = await userClient.from("profiles").update(rest).eq("id", userId));
      }
      if (error) {
        console.error("[profile] update failed:", error.message);
        return {
          ok: false,
          error: /hourly_rate_usd/.test(error.message)
            ? "Hourly rates aren't available yet. Clear the rate and save again."
            : /check constraint/i.test(error.message)
            ? "Some profile details are out of range. Check the form and try again."
            : "Couldn't save your profile. Please try again.",
        };
      }
      return { ok: true, previous: { avatar: before?.avatar_url ?? null, banner: before?.banner_url ?? null } };
    },
  };
}
